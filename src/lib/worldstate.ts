import type { WorldState } from "../types";
import { getBrowsewfBoards } from "./browsewf";
import { normalizeFissures, normalizeIncursions } from "./fissures-normalize";
import { fetchJson, getStaticData } from "./static-data";
import { USER_AGENT } from "./constants";
import { translateCells } from "./farming";
import { getEnKoMap } from "./static-data";
import { AREA_ORDER, applyBountyTranslations, collectBountyTexts, normalizeBounties, translateByDict, normalizeCycle, syndicateSummary, unmatchedSyndicates } from "./worldstate-normalize";

// 커뮤니티가 운영하는 월드스테이트 API (게임 서버 데이터를 읽기 쉬운 JSON 으로 바꿔 줌)
const BASE = "https://api.warframestat.us/pc";

async function getJson(path: string): Promise<unknown> {
  const res = await fetch(`${BASE}${path}`, {
    headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
    next: { revalidate: 20 },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`월드스테이트 API 응답 오류 (${res.status})`);
  return res.json();
}

/** 보상 이름을 한국어로 받아 보고, 안 되면 영어 응답을 쓴다. */
async function getBounties(): Promise<unknown> {
  try {
    return await getJson("/syndicateMissions?language=ko");
  } catch {
    return getJson("/syndicateMissions");
  }
}

const OFFICIAL = "https://api.warframe.com/cdn/worldState.php";
const INCURSIONS = "https://browse.wf/sp-incursions.txt";

/** 공식 월드스테이트의 균열 + browse.wf 의 오늘 급습. 서로 독립이라 하나가 실패해도 다른 하나는 보여 준다. */
async function getFissureData(now: number) {
  const [world, incText, st] = await Promise.allSettled([
    fetchJson(OFFICIAL, { revalidate: 20 }).catch(() => fetchJson(OFFICIAL)),
    fetchJson(INCURSIONS, { revalidate: 3600, text: true }),
    getStaticData(),
  ]);
  const errors: string[] = [];
  if (st.status !== "fulfilled") {
    return { fissures: [], incursions: null, errors: ["보이드 균열·급습의 이름 사전을 불러오지 못했습니다."] };
  }
  let fissures: ReturnType<typeof normalizeFissures> = [];
  if (world.status === "fulfilled") fissures = normalizeFissures(world.value, st.value.regions, st.value.dict, now);
  else errors.push("보이드 균열 정보를 불러오지 못했습니다.");
  const incursions =
    incText.status === "fulfilled"
      ? normalizeIncursions(incText.value, st.value.regions, st.value.factions, st.value.dict, now)
      : null;
  if (!incursions) errors.push("오늘의 강철의 길 급습 정보를 불러오지 못했습니다.");
  return { fissures, incursions, errors };
}

/** 시터스·포르투나·캠비온 드리프트의 주기와 현상금을 가져온다. 일부가 실패해도 나머지는 보여 준다. */
export async function getWorldState(): Promise<WorldState> {
  const [cetus, vallis, cambion, zariman, bounties, extra, fis] = await Promise.allSettled([
    getJson("/cetusCycle"),
    getJson("/vallisCycle"),
    getJson("/cambionCycle"),
    getJson("/zarimanCycle"),
    getBounties(),
    getBrowsewfBoards(),
    getFissureData(Date.now()),
  ]);

  const errors: string[] = [];
  const ok = (r: PromiseSettledResult<unknown>, label: string): unknown => {
    if (r.status === "fulfilled") return r.value;
    errors.push(`${label} 정보를 불러오지 못했습니다.`);
    return null;
  };

  const cetusRaw = ok(cetus, "시터스");
  const vallisRaw = ok(vallis, "포르투나");
  const cambionRaw = ok(cambion, "데이모스");
  const zarimanRaw = ok(zariman, "자리만");
  const bountyRaw = ok(bounties, "현상금");

  // 게임이 목록을 주지 않는 지역은 browse.wf 데이터로 채운다. 실패해도 오류로 띄우지 않고 기존 안내를 보여 준다.
  const boards = normalizeBounties(bountyRaw);
  if (extra.status === "fulfilled") {
    for (const b of extra.value) {
      const i = boards.findIndex((x) => x.area === b.area);
      if (i === -1) boards.push(b);
      else if (boards[i].jobs.length === 0) boards[i] = b;
    }
    boards.sort((a, b) => AREA_ORDER.indexOf(a.area) - AREA_ORDER.indexOf(b.area));
  }

  // 게임이 주는 시터스·포르투나·데이모스 현상금은 영어라서 한국어로 바꾼다.
  // 1) 게임의 공식 한국어 사전으로 먼저 찾고, 2) 못 찾은 것만 번역 키가 있으면 AI 번역한다. 둘 다 안 되면 영어 그대로 둔다.
  let translated = boards;
  try {
    const texts = collectBountyTexts(boards).slice(0, 200);
    const ko = new Map<string, string>();
    try {
      const enKo = await getEnKoMap();
      for (const t of texts) {
        const k = translateByDict(t, enKo);
        if (k) ko.set(t, k);
      }
    } catch {
      // 사전을 못 받으면 다음 단계로 넘어간다.
    }
    const rest = texts.filter((t) => !ko.has(t));
    for (let i = 0; i < rest.length; i += 60) {
      for (const [k, v] of await translateCells(rest.slice(i, i + 60))) ko.set(k, v);
    }
    translated = applyBountyTranslations(boards, ko);
  } catch {
    // 번역을 못 해도 현상금 목록은 보여 준다.
  }

  const fissureData = fis.status === "fulfilled" ? fis.value : { fissures: [], incursions: null, errors: ["균열 정보를 불러오지 못했습니다."] };
  errors.push(...fissureData.errors);

  return {
    fetchedAt: Date.now(),
    cetus: normalizeCycle(cetusRaw, "cetus"),
    vallis: normalizeCycle(vallisRaw, "vallis"),
    cambion: normalizeCycle(cambionRaw, "cambion"),
    zariman: normalizeCycle(zarimanRaw, "zariman"),
    bounties: translated,
    fissures: fissureData.fissures,
    incursions: fissureData.incursions,
    otherSyndicates: unmatchedSyndicates(bountyRaw),
    syndicates: syndicateSummary(bountyRaw),
    errors,
  };
}
