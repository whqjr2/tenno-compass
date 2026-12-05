import { getItems } from "./market";
import { USER_AGENT } from "./constants";
import { normalizeDays, normalizeDaysByRank, scoreDays, scoreMod, type Pick } from "./picks";
import type { MarketItem } from "../types";

/**
 * 판매 추천 계산 작업. warframe.market 은 초당 약 3회까지만 허용하므로 서버 메모리에서 백그라운드로 돌리고,
 * 화면은 진행률과 "지금까지의 결과"를 보며 기다린다. 결과는 3시간 보관한다.
 * 동시에 한 종류만 계산한다. (요청 제한을 같이 쓰기 때문) 지금 보고 있는 종류가 우선이고, 다른 종류는 멈췄다가
 * 그 자리부터 이어서 계산한다. (탭을 바꿨는데 다른 쪽이 끝나기를 기다리는 일이 없도록)
 * (서버리스 배포에서는 인스턴스가 바뀌면 처음부터 다시 계산한다 — 이럴 땐 DB 에 저장하는 게 맞다.)
 */
export type PickKind = "prime" | "mod";

export interface PicksState {
  kind: PickKind;
  /** queued: 다른 종류가 계산 중이라 차례를 기다리는 중 */
  status: "idle" | "queued" | "running" | "ready" | "error";
  done: number;
  total: number;
  /** 계산이 끝난 시각 */
  at: number | null;
  skipped: number;
  picks: Pick[];
  error: string | null;
}

const TTL = 3 * 60 * 60 * 1000;
const TOP = 20;
const BATCH = 3; // 한 번에 보낼 요청 수
const BATCH_GAP_MS = 1100; // 배치 시작 간격 (초당 3회 제한)

const MOD_EXCLUDE = new Set(["pvp", "riven_mod", "veiled_riven", "k_drive"]);
// 거래가 활발한 분류부터 계산해서 중간 결과가 빨리 쓸 만해지게 한다.
const MOD_FIRST = ["warframe", "primary", "secondary", "melee", "augment", "stance"];

function candidates(kind: PickKind, all: MarketItem[]): MarketItem[] {
  if (kind === "prime") {
    return all.filter((i) => i.tags.includes("set") && i.tags.includes("prime") && i.tradable !== false);
  }
  const mods = all.filter(
    (i) =>
      i.tags.includes("mod") &&
      (i.tags.includes("rare") || i.tags.includes("legendary")) && // 흔한 모드는 싸서 남는 게 없다
      !i.tags.some((t) => MOD_EXCLUDE.has(t)) &&
      i.tradable !== false,
  );
  const prio = (i: MarketItem) => {
    const k = MOD_FIRST.findIndex((t) => i.tags.includes(t));
    return k === -1 ? MOD_FIRST.length : k;
  };
  return mods.sort((a, b) => prio(a) - prio(b));
}

interface Internal {
  items: MarketItem[] | null;
  /** 다음에 분석할 위치 (멈췄다가 이어서 할 때 쓴다) */
  cursor: number;
  picks: Pick[];
  /** 실패했을 때 이 시각 전에는 다시 시작하지 않는다 */
  retryAt: number;
}

const g = globalThis as {
  __tcPicks?: Partial<Record<PickKind, PicksState>>;
  __tcPicksInternal?: Partial<Record<PickKind, Internal>>;
  __tcPicksRunning?: PickKind | null;
  /** 점수를 낸 모든 아이템 (화면에는 상위만 보여 주지만, 필터를 바꾸면 여기서 다시 고른다) */
  __tcPicksPool?: Partial<Record<PickKind, Pick[]>>;
  /** 가장 최근에 화면이 요청한 종류. 다른 종류가 계산 중이면 양보한다. */
  __tcPicksWanted?: PickKind | null;
};
const state = (kind: PickKind): PicksState => {
  g.__tcPicks ??= {};
  return (g.__tcPicks[kind] ??= { kind, status: "idle", done: 0, total: 0, at: null, skipped: 0, picks: [], error: null });
};
const internal = (kind: PickKind): Internal => {
  g.__tcPicksInternal ??= {};
  return (g.__tcPicksInternal[kind] ??= { items: null, cursor: 0, picks: [], retryAt: 0 });
};

const pool = (kind: PickKind): Pick[] => {
  g.__tcPicksPool ??= {};
  return (g.__tcPicksPool[kind] ??= []);
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const top = (picks: Pick[]) => [...picks].sort((a, b) => b.score - a.score).slice(0, TOP);

async function fetchStats(slug: string): Promise<unknown> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await fetch(`https://api.warframe.market/v1/items/${encodeURIComponent(slug)}/statistics`, {
      headers: { Accept: "application/json", Platform: "pc", "User-Agent": USER_AGENT },
      cache: "no-store", // 응답이 커서(약 100KB × 수백) Next 캐시에 넣지 않는다
      signal: AbortSignal.timeout(15_000),
    });
    if (res.status === 429 && attempt === 0) {
      await sleep(2000);
      continue;
    }
    if (!res.ok) throw new Error(`통계 응답 오류 (${res.status})`);
    return res.json();
  }
  throw new Error("통계 요청 제한");
}

/** 끝까지 계산하거나, 다른 종류가 요청되면 현재 위치를 남기고 멈춘다. */
async function work(kind: PickKind): Promise<void> {
  const s = state(kind);
  const st = internal(kind);

  if (!st.items) {
    const items = candidates(kind, await getItems());
    if (items.length === 0) throw new Error("분석할 아이템 목록을 찾지 못했습니다.");
    st.items = items;
    st.cursor = 0;
    st.picks = [];
    s.total = items.length;
    s.done = 0;
    s.skipped = 0;
  }
  const items = st.items;
  const base = (item: MarketItem) => ({ slug: item.slug, nameKo: item.nameKo, nameEn: item.nameEn, thumb: item.thumb });

  while (st.cursor < items.length) {
    if (g.__tcPicksWanted && g.__tcPicksWanted !== kind) {
      if (s.at === null) s.status = "queued"; // 지금까지 한 것은 남겨 두고, 다음에 이어서 한다.
      return;
    }
    const started = Date.now();
    const batch = items.slice(st.cursor, st.cursor + BATCH);
    st.cursor += batch.length;
    await Promise.all(
      batch.map(async (item) => {
        try {
          const raw = await fetchStats(item.slug);
          if (kind === "mod") {
            const sc = scoreMod(normalizeDaysByRank(raw), item.maxRank);
            if (sc) st.picks.push({ ...base(item), ...sc, maxRank: item.maxRank });
            else s.skipped++;
          } else {
            const sc = scoreDays(normalizeDays(raw));
            if (sc) st.picks.push({ ...base(item), ...sc, rank: null, maxRank: null });
            else s.skipped++;
          }
        } catch {
          s.skipped++;
        } finally {
          s.done++;
        }
      }),
    );
    // 처음 계산하는 동안에는 지금까지의 상위 목록을 보여 준다. (갱신 중에는 이전 결과를 그대로 둔다)
    if (s.at === null) {
      s.picks = top(st.picks);
      (g.__tcPicksPool ??= {})[kind] = st.picks; // 계산 중에는 지금까지의 전체를 그대로 본다
    }
    const wait = BATCH_GAP_MS - (Date.now() - started);
    if (wait > 0 && st.cursor < items.length) await sleep(wait);
  }

  const picks = st.picks;
  st.items = null; // 다음 갱신 때 처음부터 다시
  if (picks.length === 0) throw new Error("통계를 하나도 받지 못했습니다. 잠시 뒤 다시 시도해 주세요.");
  s.picks = top(picks);
  (g.__tcPicksPool ??= {})[kind] = picks;
  s.at = Date.now();
  s.status = "ready";
  s.error = null;
}

/** 현재 상태를 돌려주고, 결과가 없거나 오래됐으면 계산을 시작한다. 오래된 결과는 새 결과가 나올 때까지 계속 보여 준다. */
export function getPicksState(kind: PickKind, keep?: (p: Pick) => boolean): PicksState {
  const s = state(kind);
  const st = internal(kind);
  const stale = s.at === null || Date.now() - s.at > TTL;
  if (stale) {
    g.__tcPicksWanted = kind; // 지금 보는 종류가 우선
    if (g.__tcPicksRunning == null) {
      if (Date.now() >= st.retryAt) {
        g.__tcPicksRunning = kind;
        if (s.status !== "ready") s.status = "running";
        work(kind)
          .catch((e) => {
            s.error = e instanceof Error ? e.message : "계산에 실패했습니다.";
            st.items = null;
            st.retryAt = Date.now() + 30_000; // 계속 실패해도 요청을 퍼붓지 않는다
            if (s.picks.length === 0 || s.at === null) s.status = "error";
          })
          .finally(() => {
            g.__tcPicksRunning = null;
          });
      }
    } else if (g.__tcPicksRunning !== kind && s.status !== "ready") {
      s.status = "queued";
    }
  }
  // 필터가 있으면 전체에서 조건에 맞는 것만 다시 골라 상위를 낸다.
  const picks = keep ? top(pool(kind).filter(keep)) : [...s.picks];
  return { ...s, picks };
}
