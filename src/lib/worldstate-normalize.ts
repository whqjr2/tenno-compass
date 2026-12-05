import type { BountyBoard, BountyJob, Cycle, FieldArea } from "../types";

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

function time(v: unknown): number | null {
  if (typeof v !== "string") return null;
  const t = Date.parse(v);
  return Number.isNaN(t) ? null : t;
}

const LABEL_KO: Record<string, string> = {
  day: "낮",
  night: "밤",
  warm: "따뜻함",
  cold: "추움",
  fass: "파스",
  vome: "봄",
  corpus: "코퍼스",
  grineer: "그리니어",
};
const NEXT: Record<string, string> = {
  day: "night",
  night: "day",
  warm: "cold",
  cold: "warm",
  fass: "vome",
  vome: "fass",
  corpus: "grineer",
  grineer: "corpus",
};

export type CycleKind = "cetus" | "vallis" | "cambion" | "zariman";

/** warframestat.us 의 cetusCycle / vallisCycle / cambionCycle / zarimanCycle 응답을 정리한다. */
export function normalizeCycle(raw: unknown, kind: CycleKind): Cycle | null {
  if (!isObj(raw)) return null;

  let key = str(raw.state)?.toLowerCase() ?? null;
  if (kind === "cetus" && typeof raw.isDay === "boolean") key = raw.isDay ? "day" : "night";
  if (kind === "vallis" && typeof raw.isWarm === "boolean") key = raw.isWarm ? "warm" : "cold";
  if (kind === "zariman" && typeof raw.isCorpus === "boolean") key = raw.isCorpus ? "corpus" : "grineer";
  if (kind === "cambion" && !key) key = str(raw.active)?.toLowerCase() ?? null;
  if (!key) return null;

  const next = NEXT[key];
  return {
    key,
    label: LABEL_KO[key] ?? key,
    nextLabel: next ? (LABEL_KO[next] ?? next) : null,
    expiry: time(raw.expiry),
  };
}

/** 주기마다 각 상태가 얼마나 이어지는지 (ms). 고정된 값이라 시간이 지나면 직접 계산할 수 있다. */
const PHASE_MS: Record<string, Record<string, number>> = {
  cetus: { day: 100 * 60_000, night: 50 * 60_000 },
  vallis: { warm: 400_000, cold: 1_200_000 },
  cambion: { fass: 100 * 60_000, vome: 50 * 60_000 },
};

/**
 * 받아 온 주기의 끝 시각이 이미 지났으면(서버 응답이 오래됐거나 막 바뀐 순간) 지금 상태로 앞당겨 계산한다.
 * 주기 길이가 고정이라 다시 받아 오지 않아도 화면이 제때 바뀐다. 길이를 모르는 주기(자리만 등)는 그대로 둔다.
 */
export function advanceCycle(cycle: Cycle, kind: string, now: number): Cycle {
  const phases = PHASE_MS[kind];
  if (!phases || cycle.expiry === null || cycle.expiry > now) return cycle;
  let key = cycle.key;
  let expiry = cycle.expiry;
  for (let i = 0; i < 10_000 && expiry <= now; i += 1) {
    const next = NEXT[key];
    const len = next ? phases[next] : undefined;
    if (!next || !len) return cycle;
    key = next;
    expiry += len;
  }
  if (expiry <= now) return cycle;
  const after = NEXT[key];
  return { key, label: LABEL_KO[key] ?? key, nextLabel: after ? (LABEL_KO[after] ?? after) : null, expiry };
}

/** 받침에 맞춰 "으로"/"로"를 붙인다. (봄 → 봄으로, 파스 → 파스로, 낮/밤/추움 → ...으로, ㄹ 받침은 "로") */
export function withEuro(word: string): string {
  const last = word.trim().slice(-1);
  const code = last.charCodeAt(0) - 0xac00;
  if (code < 0 || code > 11171) return `${word}(으)로`;
  const jong = code % 28;
  return jong === 0 || jong === 8 ? `${word}로` : `${word}으로`;
}

/** 조합 이름(영어·한국어)으로 어느 필드의 현상금인지 알아낸다. */
export function areaOf(syndicate: string): FieldArea | null {
  const s = syndicate.toLowerCase().trim();
  if (s.includes("ostron") || s.includes("오스트론")) return "cetus";
  if (s.includes("solaris") || s.includes("솔라리스")) return "vallis";
  if (s.includes("entrati") || s.includes("엔트라티")) return "cambion";
  if (s.includes("zariman") || s.includes("holdfast") || s.includes("자리만") || s.includes("홀드패스트")) return "zariman";
  if (s.includes("cavia") || s.includes("sanctum") || s.includes("카비아") || s.includes("성역")) return "sanctum";
  // "Arbiters of Hexis" 같은 다른 조합과 헷갈리지 않게 정확히 비교한다.
  if (s === "the hex" || s === "hex" || s.includes("hollvania") || s.includes("홀바니아") || s === "헥스" || s === "더 헥스") return "hollvania";
  return null;
}

export const AREA_ORDER: FieldArea[] = ["cetus", "vallis", "cambion", "zariman", "sanctum", "hollvania"];

const MAX_JOBS = 15;
const MAX_REWARDS = 15;

function normalizeJob(raw: unknown): BountyJob | null {
  if (!isObj(raw)) return null;
  const type = str(raw.type) ?? str(raw.title) ?? str(raw.name);
  if (!type) return null;

  const lv = Array.isArray(raw.enemyLevels) ? raw.enemyLevels.map(num) : [];
  const levels: [number, number] | null =
    lv.length >= 2 && lv[0] !== null && lv[1] !== null ? [lv[0], lv[1]] : null;

  const pool = Array.isArray(raw.rewardPool)
    ? raw.rewardPool.map(str).filter((r): r is string => r !== null)
    : [];

  const stages = Array.isArray(raw.standingStages) ? raw.standingStages.map(num) : [];
  const standing = stages.length > 0 && stages.every((n) => n !== null)
    ? (stages as number[]).reduce((a, b) => a + b, 0)
    : null;

  return {
    type,
    levels,
    minMr: num(raw.minMR),
    rewards: [...new Set(pool)].slice(0, MAX_REWARDS), // 등급별로 같은 보상이 여러 번 나와서 중복을 줄인다
    standing,
  };
}

/** syndicateMissions 응답에서 시터스·포르투나·데이모스 현상금 목록을 뽑는다. */
export function normalizeBounties(raw: unknown): BountyBoard[] {
  if (!Array.isArray(raw)) return [];
  const boards: BountyBoard[] = [];
  for (const entry of raw) {
    if (!isObj(entry)) continue;
    const name = str(entry.syndicate);
    const area = name ? areaOf(name) : null;
    if (!area || boards.some((b) => b.area === area)) continue;
    const jobs = (Array.isArray(entry.jobs) ? entry.jobs : [])
      .map(normalizeJob)
      .filter((j): j is BountyJob => j !== null)
      .slice(0, MAX_JOBS);
    boards.push({ area, expiry: time(entry.expiry), jobs });
  }
  const order = AREA_ORDER;
  return boards.sort((a, b) => order.indexOf(a.area) - order.indexOf(b.area));
}

/** 현상금이 있지만 어느 필드인지 알 수 없었던 조합 이름들 */
export function unmatchedSyndicates(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const names = new Set<string>();
  for (const entry of raw) {
    if (!isObj(entry)) continue;
    const name = str(entry.syndicate);
    if (name && !areaOf(name) && Array.isArray(entry.jobs) && entry.jobs.length > 0) names.add(name);
  }
  return [...names];
}

/** 받아 온 모든 조합과 현상금 개수, 연결된 필드 (화면에서 빠진 항목을 찾는 점검용) */
export function syndicateSummary(raw: unknown): { name: string; jobs: number; area: FieldArea | null }[] {
  if (!Array.isArray(raw)) return [];
  const out: { name: string; jobs: number; area: FieldArea | null }[] = [];
  for (const entry of raw) {
    if (!isObj(entry)) continue;
    const name = str(entry.syndicate);
    if (!name) continue;
    out.push({ name, jobs: Array.isArray(entry.jobs) ? entry.jobs.length : 0, area: areaOf(name) });
  }
  return out;
}

// ---- browse.wf (oracle.browse.wf + warframe-public-export-plus) 에서 온 자리만/성역/홀바니아 현상금 ----
// 게임 서버가 목록을 내려주지 않는 곳이라, 커뮤니티가 시드로 계산해 공개하는 데이터를 쓴다. 공식 데이터가 아니다.

const BROWSEWF_AREA: Record<string, FieldArea> = {
  ZarimanSyndicate: "zariman",
  EntratiLabSyndicate: "sanctum",
  HexSyndicate: "hollvania",
};

// 1999 (홀바니아) 노드는 임무 종류를 이름 옆에 붙이지 않는다. (browse.wf 와 동일)
const NO_MISSION_SUFFIX = new Set(["SolNode850", "SolNode853", "SolNode854", "SolNode856"]);

const ALLY_KO: Record<string, string> = {
  AmirAllyAgent: "아미르",
  AoiAllyAgent: "아오이",
  ArthurAllyAgent: "아서",
  EleanorAllyAgent: "엘리너",
  LettieAllyAgent: "레티",
  QuincyAllyAgent: "퀸시",
};

function titleCase(s: string): string {
  return s.toLowerCase().replace(/(^|\s)(\S)/g, (_, a: string, b: string) => a + b.toUpperCase());
}

export function normalizeBrowsewfBounties(
  cycle: unknown,
  regions: unknown,
  challenges: unknown,
  dict: Record<string, string>,
): BountyBoard[] {
  if (!isObj(cycle) || !isObj(cycle.bounties) || !isObj(regions) || !isObj(challenges)) return [];
  const expiry = num(cycle.expiry);
  const boards: BountyBoard[] = [];
  for (const [tag, area] of Object.entries(BROWSEWF_AREA)) {
    const list = cycle.bounties[tag];
    if (!Array.isArray(list)) continue;
    const jobs: BountyJob[] = [];
    for (const b of list.slice(0, MAX_JOBS)) {
      if (!isObj(b)) continue;
      const nodeId = str(b.node) ?? "";
      const node = regions[nodeId];
      if (!isObj(node)) continue;
      const nodeName = dict[str(node.name) ?? ""] ?? nodeId;
      const mission = dict[str(node.missionName) ?? ""];
      const type = mission && !NO_MISSION_SUFFIX.has(nodeId) ? `${nodeName} (${titleCase(mission)})` : nodeName;
      const lo = num(node.minEnemyLevel);
      const hi = num(node.maxEnemyLevel);
      const ch = isObj(challenges[str(b.challenge) ?? ""]) ? (challenges[str(b.challenge) as string] as Record<string, unknown>) : null;
      let objective: string | undefined;
      if (ch) {
        const desc = dict[str(ch.description) ?? ""];
        if (desc) {
          const last = desc.split("\r\n").pop() ?? desc;
          objective = last.split("|COUNT|").join(String(num(ch.requiredCount) ?? 1));
        }
      }
      const allyKey = (str(b.ally) ?? "").split("/").pop() ?? "";
      const ally = ALLY_KO[allyKey];
      jobs.push({
        type,
        levels: lo !== null && hi !== null ? [lo, hi] : null,
        minMr: null,
        rewards: [],
        standing: null,
        objective: objective?.replace(/\|[A-Z_]+\|/g, "").trim(),
        ally,
      });
    }
    if (jobs.length > 0) boards.push({ area, expiry, jobs, source: "browsewf" });
  }
  return boards;
}

/** 번역이 필요한 영어 문구(임무 이름·보상 이름)를 모은다. browse.wf 에서 온 판은 이미 한국어라 건너뛴다. */
export function collectBountyTexts(boards: BountyBoard[]): string[] {
  const out = new Set<string>();
  for (const b of boards) {
    if (b.source === "browsewf") continue;
    for (const j of b.jobs) {
      for (const t of [j.type, ...j.rewards]) if (/[A-Za-z]{2,}/.test(t)) out.add(t);
    }
  }
  return [...out];
}

/** 번역표로 임무·보상 이름을 바꾼다. 표에 없는 문구는 영어 그대로 둔다. */
export function applyBountyTranslations(boards: BountyBoard[], ko: Map<string, string>): BountyBoard[] {
  if (ko.size === 0) return boards;
  const tr = (t: string) => ko.get(t) ?? t;
  return boards.map((b) =>
    b.source === "browsewf"
      ? b
      : { ...b, jobs: b.jobs.map((j) => ({ ...j, type: tr(j.type), rewards: j.rewards.map(tr) })) },
  );
}

/**
 * 영어 이름을 게임의 한국어 사전으로 바꾼다. "100X Cryotic", "50 Endo" 처럼 앞에 수량이 붙은 문구는
 * 수량은 그대로 두고 이름만 찾는다. 못 찾으면 null.
 */
export function translateByDict(text: string, enKo: Map<string, string>): string | null {
  const norm = (t: string) => t.toLowerCase().replace(/\s+/g, " ").trim();
  const find = (t: string): string | null => {
    const n = norm(t);
    return enKo.get(n) ?? (n.endsWith("s") ? (enKo.get(n.slice(0, -1)) ?? null) : null);
  };
  const whole = find(text);
  if (whole) return whole;
  const m = text.match(/^([\d,.]+\s*[xX]?)\s+(.+)$/);
  if (m) {
    const rest = find(m[2]);
    if (rest) return `${m[1].trim()} ${rest}`;
  }
  return null;
}
