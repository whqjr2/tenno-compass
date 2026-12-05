import { USER_AGENT } from "./constants";

// browse.wf 가 호스팅하는 게임 정적 데이터 (warframe-public-export-plus). 노드 ID·번역 사전을 푸는 데 쓴다.
// 사전 파일이 4MB 라서 Next 의 fetch 캐시(2MB 제한)를 못 쓰고, 메모리에 6시간 들고 있는다.
export const STATIC_BASE = "https://browse.wf/warframe-public-export-plus";
const TTL = 6 * 60 * 60 * 1000;

export interface StaticData {
  regions: unknown;
  challenges: unknown;
  factions: unknown;
  dict: Record<string, string>;
}

let cache: { at: number; data: StaticData } | null = null;
let inflight: Promise<StaticData> | null = null;

export async function fetchJson(url: string, opts?: { revalidate?: number; text?: boolean }): Promise<unknown> {
  const res = await fetch(url, {
    headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
    ...(opts?.revalidate ? { next: { revalidate: opts.revalidate } } : { cache: "no-store" as const }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`${new URL(url).host} 응답 오류 (${res.status})`);
  return opts?.text ? res.text() : res.json();
}

async function load(): Promise<StaticData> {
  const [regions, challenges, factions, dictAll] = await Promise.all([
    fetchJson(`${STATIC_BASE}/ExportRegions.json`),
    fetchJson(`${STATIC_BASE}/ExportChallenges.json`),
    fetchJson(`${STATIC_BASE}/ExportFactions.json`),
    fetchJson(`${STATIC_BASE}/dict.ko.json`),
  ]);
  const dict: Record<string, string> = {};
  if (dictAll && typeof dictAll === "object") {
    for (const [k, v] of Object.entries(dictAll as Record<string, unknown>)) if (typeof v === "string") dict[k] = v;
  }
  return { regions, challenges, factions, dict };
}

export async function getStaticData(): Promise<StaticData> {
  if (cache && Date.now() - cache.at < TTL) return cache.data;
  inflight ??= load()
    .then((data) => {
      cache = { at: Date.now(), data };
      return data;
    })
    .finally(() => {
      inflight = null;
    });
  try {
    return await inflight;
  } catch (e) {
    if (cache) return cache.data; // 갱신에 실패하면 오래된 값이라도 쓴다.
    throw e;
  }
}

// ---- 영어 → 한국어 이름 사전 (게임의 공식 번역) ----
// 같은 키의 영어/한국어 문구를 짝지어 영어 이름으로 한국어 공식 이름을 찾는다. 번역 키가 없어도 쓸 수 있다.

export function normText(t: string): string {
  return t.toLowerCase().replace(/\s+/g, " ").trim();
}

export function buildEnKoMap(en: Record<string, unknown>, ko: Record<string, string>): Map<string, string> {
  const map = new Map<string, string>();
  for (const [key, e] of Object.entries(en)) {
    const k = ko[key];
    if (typeof e !== "string" || !k) continue;
    // 서식 표시가 섞인 긴 문장은 이름이 아니므로 뺀다.
    if (e.length > 60 || /[|<>]/.test(e) || /[|<>]/.test(k)) continue;
    const n = normText(e);
    if (n && !map.has(n)) map.set(n, k.trim());
  }
  return map;
}

let enKoCache: { at: number; map: Map<string, string> } | null = null;
let enKoInflight: Promise<Map<string, string>> | null = null;

/** 영어 이름 → 한국어 공식 이름 표. 못 받으면 오류를 던진다(부르는 쪽에서 무시). */
export async function getEnKoMap(): Promise<Map<string, string>> {
  if (enKoCache && Date.now() - enKoCache.at < TTL) return enKoCache.map;
  enKoInflight ??= (async () => {
    const [en, st] = await Promise.all([fetchJson(`${STATIC_BASE}/dict.en.json`), getStaticData()]);
    const map = buildEnKoMap((en ?? {}) as Record<string, unknown>, st.dict);
    enKoCache = { at: Date.now(), map };
    return map;
  })().finally(() => {
    enKoInflight = null;
  });
  try {
    return await enKoInflight;
  } catch (e) {
    if (enKoCache) return enKoCache.map;
    throw e;
  }
}
