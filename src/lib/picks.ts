/**
 * 시세 히스토리로 "지금 팔기 좋은" 정도를 점수로 매긴다. (순수 함수 — 네트워크 없음)
 * 입력은 warframe.market v1 통계의 statistics_closed["90days"] (하루 한 줄).
 */
export interface Day {
  /** 하루의 시작 (UTC, ms) */
  t: number;
  volume: number;
  avg: number;
}

export interface Pick {
  slug: string;
  nameKo: string;
  nameEn: string;
  thumb: string | null;
  /** 0~100 */
  score: number;
  /** 최근 7일 거래량 가중 평균가 */
  recentAvg: number;
  /** 그 앞 30일 거래량 가중 평균가 */
  baseAvg: number;
  /** recentAvg 가 baseAvg 보다 몇 % 높은지 */
  premiumPct: number;
  volumePerDay: number;
  /** 최근 30일 일별 평균가의 변동 정도(%) */
  volatilityPct: number;
  /** 최근 7일 vs 그 전 7일 (%) */
  trendPct: number;
  reasons: string[];
  /** 모드일 때 어느 랭크의 시세인지 (0 또는 풀랭크). 세트 등은 null */
  rank: number | null;
  /** 이 아이템의 풀랭크 (모드가 아니면 null) */
  maxRank: number | null;
}

const DAY = 86_400_000;
export const MIN_VOLUME_PER_DAY = 5;
/** 이보다 싼 아이템은 1~2p 차이가 큰 % 로 보여서 제외한다 */
export const MIN_PRICE = 10;

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const finite = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/** v1 통계 응답에서 90일 일별 기록만 뽑는다. 이상한 값은 건너뛴다. */
export function normalizeDays(raw: unknown): Day[] {
  return [...normalizeDaysByRank(raw).values()].flat().sort((a, b) => a.t - b.t);
}

/**
 * 모드는 랭크마다 시세가 완전히 다르므로(랭크 0 은 20p, 풀랭크는 70p 같은 식) 랭크별로 나눈다.
 * 랭크 정보가 없는 기록(세트 등)은 키 -1 에 모은다.
 */
export function normalizeDaysByRank(raw: unknown): Map<number, Day[]> {
  const out = new Map<number, Day[]>();
  const payload = isObj(raw) ? raw.payload : null;
  const closed = isObj(payload) ? payload.statistics_closed : null;
  const list = isObj(closed) ? closed["90days"] : null;
  if (!Array.isArray(list)) return out;
  for (const e of list) {
    if (!isObj(e) || typeof e.datetime !== "string") continue;
    const t = Date.parse(e.datetime);
    const volume = finite(e.volume);
    const avg = finite(e.avg_price) ?? finite(e.wa_price);
    if (Number.isNaN(t) || volume === null || volume < 0 || avg === null || avg <= 0) continue;
    const rank = finite(e.mod_rank) ?? -1;
    const arr = out.get(rank) ?? [];
    arr.push({ t, volume, avg });
    out.set(rank, arr);
  }
  for (const arr of out.values()) arr.sort((a, b) => a.t - b.t);
  return out;
}

function weighted(days: Day[]): { avg: number; volume: number } | null {
  const volume = days.reduce((s, d) => s + d.volume, 0);
  if (volume <= 0) return null;
  return { avg: days.reduce((s, d) => s + d.avg * d.volume, 0) / volume, volume };
}

export type Scored = Omit<Pick, "slug" | "nameKo" | "nameEn" | "thumb" | "rank" | "maxRank">;

export function scoreDays(days: Day[]): Scored | null {
  if (days.length < 10) return null;
  const latest = days[days.length - 1].t;
  const inRange = (from: number, to: number) => days.filter((d) => d.t > latest - to * DAY && d.t <= latest - from * DAY);

  const recent = weighted(inRange(-1, 7)); // 가장 최근 7일 (latest 포함)
  const base = weighted(inRange(7, 37));
  if (!recent || !base) return null;

  const volumePerDay = recent.volume / 7;
  if (volumePerDay < MIN_VOLUME_PER_DAY) return null; // 거래가 뜸한 아이템은 가격이 튀어서 제외

  if (recent.avg < MIN_PRICE) return null;

  const prev = weighted(inRange(7, 14));
  const premium = recent.avg / base.avg - 1;
  const trend = prev ? recent.avg / prev.avg - 1 : 0;

  const month = inRange(-1, 30).map((d) => d.avg);
  const mean = month.reduce((s, v) => s + v, 0) / month.length;
  const cv = Math.sqrt(month.reduce((s, v) => s + (v - mean) ** 2, 0) / month.length) / mean;

  // 가격이 평균보다 높을수록 / 잘 팔릴수록 / 안정적일수록 / 오르는 중일수록 높은 점수
  const premiumPart = 40 * ((clamp(premium / 0.25, -1, 1) + 1) / 2);
  const liquidityPart = 25 * clamp(Math.log10(volumePerDay / MIN_VOLUME_PER_DAY) / Math.log10(20), 0, 1);
  const stabilityPart = 20 * (1 - clamp(cv / 0.25, 0, 1));
  const trendPart = 15 * ((clamp(trend / 0.1, -1, 1) + 1) / 2);
  const score = Math.round(premiumPart + liquidityPart + stabilityPart + trendPart);

  const pct = (x: number) => `${x >= 0 ? "+" : ""}${(x * 100).toFixed(1)}%`;
  const reasons = [
    `최근 7일 평균 ${Math.round(recent.avg)}p — 그 전 30일 평균(${Math.round(base.avg)}p)보다 ${pct(premium)}`,
    `하루 평균 ${Math.round(volumePerDay)}건 거래`,
    `가격 변동 ${(cv * 100).toFixed(1)}% (${cv < 0.08 ? "안정적" : cv < 0.15 ? "보통" : "들쭉날쭉"})`,
  ];
  if (prev) reasons.push(`전주 대비 ${pct(trend)}`);

  return {
    score,
    recentAvg: Math.round(recent.avg * 10) / 10,
    baseAvg: Math.round(base.avg * 10) / 10,
    premiumPct: Math.round(premium * 1000) / 10,
    volumePerDay: Math.round(volumePerDay * 10) / 10,
    volatilityPct: Math.round(cv * 1000) / 10,
    trendPct: Math.round(trend * 1000) / 10,
    reasons,
  };
}

/**
 * 모드: 랭크 0 과 풀랭크 시세를 따로 점수 내서 더 좋은 쪽을 고른다.
 * 랭크 정보가 없으면(세트 등) 전체 기록으로 한 번만 계산한다.
 */
export function scoreMod(
  byRank: Map<number, Day[]>,
  maxRank: number | null,
): (Scored & { rank: number | null }) | null {
  const wanted = maxRank && maxRank > 0 ? [0, maxRank] : [];
  let best: (Scored & { rank: number | null }) | null = null;
  for (const r of wanted) {
    const sc = scoreDays(byRank.get(r) ?? []);
    if (sc && (!best || sc.score > best.score)) best = { ...sc, rank: r };
  }
  if (wanted.length === 0) {
    const all = scoreDays([...byRank.values()].flat().sort((a, b) => a.t - b.t));
    if (all) best = { ...all, rank: null };
  }
  return best;
}
