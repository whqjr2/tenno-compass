/**
 * 성유물(보이드 균열) 보상 화면 글자 인식 결과를 마켓 아이템과 맞춰 본다.
 * 글자 인식(OCR)은 오타가 잦으므로 정확히 같은지가 아니라 "얼마나 비슷한지"로 찾는다.
 */

export interface CatalogItem {
  slug: string;
  nameKo: string;
  nameEn: string;
  ducats: number | null;
  thumb: string | null;
}

export interface RewardMatch {
  item: CatalogItem;
  /** 0~1, 높을수록 인식한 글자와 이름이 비슷함 */
  score: number;
  /** 화면에서 읽은 글자 */
  read: string;
  /** 칸의 가로 중심 위치 (읽은 이미지 폭에 대한 0~1 비율). 칸 단위로 읽었을 때만 있다. */
  x?: number;
}

interface IndexEntry {
  item: CatalogItem;
  koSize: number;
  enSize: number;
  koCore: string;
  enCore: string;
}

/** 글자 묶음(bigram) → 그 묶음이 들어 있는 아이템 번호. 후보와 겹치는 아이템만 계산하려고 쓴다. */
export interface CatalogIndex {
  entries: IndexEntry[];
  ko: Map<string, number[]>;
  en: Map<string, number[]>;
}

/** 소문자로 바꾸고 글자·숫자만 남긴다. (공백·기호·OCR 잡음 제거) */
export function normalizeName(s: string): string {
  // "블루프린트"와 "설계도"를 같은 말로 취급한다. (짧은 쪽으로 맞춰야 한 글자 오인식에도 점수가 덜 깎인다)
  return s
    .toLowerCase()
    .replace(/[^0-9a-z\u3131-\u318e\uac00-\ud7a3]/g, "")
    .replace(/블루프린트|blueprint/g, "설계도");
}

/** 이름에서 "프라임/prime" 앞부분(핵심 이름). 없으면 전체. */
function coreOf(normalized: string): string {
  const m = /^(.*?)(프라임|prime)/.exec(normalized);
  return m && m[1] ? m[1] : normalized;
}

/** 핵심 이름의 글자 중 후보에 들어 있는 비율 */
function coreCoverage(core: string, candidate: string): number {
  if (!core) return 1;
  let hit = 0;
  for (const ch of core) if (candidate.includes(ch)) hit += 1;
  return hit / core.length;
}

function bigrams(s: string): Set<string> {
  const set = new Set<string>();
  if (s.length === 1) set.add(s);
  for (let i = 0; i < s.length - 1; i += 1) set.add(s.slice(i, i + 2));
  return set;
}

export function dice(a: string, b: string): number {
  const na = normalizeName(a);
  const nb = normalizeName(b);
  if (na === nb) return na ? 1 : 0;
  const ga = bigrams(na);
  const gb = bigrams(nb);
  if (ga.size === 0 || gb.size === 0) return 0;
  let common = 0;
  for (const g of ga) if (gb.has(g)) common += 1;
  return (2 * common) / (ga.size + gb.size);
}

export function buildIndex(catalog: CatalogItem[]): CatalogIndex {
  const index: CatalogIndex = { entries: [], ko: new Map(), en: new Map() };
  const add = (map: Map<string, number[]>, grams: Set<string>, id: number) => {
    for (const g of grams) {
      const list = map.get(g);
      if (list) list.push(id);
      else map.set(g, [id]);
    }
  };
  catalog.forEach((item, id) => {
    const ko = bigrams(normalizeName(item.nameKo));
    const en = bigrams(normalizeName(item.nameEn));
    index.entries.push({
      item,
      koSize: ko.size,
      enSize: en.size,
      koCore: coreOf(normalizeName(item.nameKo)),
      enCore: coreOf(normalizeName(item.nameEn)),
    });
    add(index.ko, ko, id);
    add(index.en, en, id);
  });
  return index;
}

/** 후보 글자 묶음과 가장 비슷한 아이템 (한국어·영어 이름 중 높은 쪽 점수) */
function bestMatch(grams: Set<string>, joined: string, index: CatalogIndex, threshold: number) {
  const best = { id: -1, score: 0 };
  const scan = (
    map: Map<string, number[]>,
    sizeOf: (e: IndexEntry) => number,
    coreOf2: (e: IndexEntry) => string,
  ) => {
    const counts = new Map<number, number>();
    for (const g of grams) {
      for (const id of map.get(g) ?? []) counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    for (const [id, common] of counts) {
      const score = (2 * common) / (grams.size + sizeOf(index.entries[id]));
      // 이름 앞부분(예: "넬")이 잘려 나간 일부 묶음이 비슷한 다른 부품으로 잡히는 것을 막는다.
      if (score >= threshold && coreCoverage(coreOf2(index.entries[id]), joined) < 0.5) continue;
      if (score >= threshold && score > best.score) {
        best.id = id;
        best.score = score;
      }
    }
  };
  scan(index.ko, (e) => e.koSize, (e) => e.koCore);
  scan(index.en, (e) => e.enSize, (e) => e.enCore);
  return best.id >= 0 ? { item: index.entries[best.id].item, score: best.score } : null;
}

const MIN_CANDIDATE_LENGTH = 4;
const MAX_WINDOW_TOKENS = 7;

/**
 * 인식한 글자에서 마켓 아이템을 찾는다.
 * 한 줄에 이름이 여러 개 붙어 나오거나 이름이 두 줄로 꺾여도 찾도록, 단어를 읽은 순서대로 이어 붙인
 * 모든 "연속 단어 묶음"을 후보로 삼는다. 점수가 높은 묶음부터 확정하고, 이미 쓴 단어와 겹치는 묶음과
 * 같은 아이템은 건너뛴다. 결과는 화면에서 읽은 순서(왼쪽 → 오른쪽)로 돌려준다.
 */
export function matchRewards(
  text: string,
  index: CatalogIndex,
  { threshold = 0.62, max = 4 }: { threshold?: number; max?: number } = {},
): RewardMatch[] {
  const tokens = text.split(/\s+/).filter((t) => normalizeName(t).length > 0);

  interface Found extends RewardMatch {
    start: number;
    end: number; // 포함하지 않는 끝
  }
  const found: Found[] = [];

  for (let start = 0; start < tokens.length; start += 1) {
    let joined = "";
    for (let end = start + 1; end <= Math.min(tokens.length, start + MAX_WINDOW_TOKENS); end += 1) {
      joined += normalizeName(tokens[end - 1]);
      if (joined.length < MIN_CANDIDATE_LENGTH) continue;

      const top = bestMatch(bigrams(joined), joined, index, threshold);
      if (top) {
        found.push({ ...top, read: tokens.slice(start, end).join(" "), start, end });
      }
    }
  }

  // 점수가 높은 것부터, 같으면 더 긴 묶음부터 확정한다.
  found.sort((a, b) => b.score - a.score || b.end - b.start - (a.end - a.start));
  const used = new Set<number>();
  const slugs = new Set<string>();
  const accepted: Found[] = [];
  for (const f of found) {
    if (accepted.length >= max) break;
    if (slugs.has(f.item.slug)) continue;
    let overlap = false;
    for (let i = f.start; i < f.end; i += 1) if (used.has(i)) overlap = true;
    if (overlap) continue;
    for (let i = f.start; i < f.end; i += 1) used.add(i);
    slugs.add(f.item.slug);
    accepted.push(f);
  }

  return accepted
    .sort((a, b) => a.start - b.start)
    .map(({ item, score, read }) => ({ item, score, read }));
}

/** 글자 인식이 알려 주는 단어 하나와 화면 위치 */
export interface OcrWord {
  text: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/**
 * 단어를 가로 위치로 묶어 보상 칸(열)별 글자로 만든다.
 * 보상 이름은 칸마다 따로 있으므로, 칸 사이에 가로 빈틈이 있으면 다른 아이템으로 본다.
 * (이름이 두 줄로 꺾여도 같은 칸이라 한 덩어리로 묶인다.)
 */
export function groupColumns(words: OcrWord[]): string[] {
  return groupColumnsWithX(words).map((c) => c.text);
}

export function groupColumnsWithX(words: OcrWord[]): { text: string; xc: number }[] {
  const ws = words.filter((w) => normalizeName(w.text).length > 0 && w.x1 > w.x0 && w.y1 > w.y0);
  if (ws.length === 0) return [];
  const heights = ws.map((w) => w.y1 - w.y0).sort((a, b) => a - b);
  const medH = heights[Math.floor(heights.length / 2)];
  const gap = medH * 0.9;

  const sorted = [...ws].sort((a, b) => a.x0 - b.x0);
  const cols: OcrWord[][] = [];
  let end = -Infinity;
  for (const w of sorted) {
    if (cols.length === 0 || w.x0 > end + gap) {
      cols.push([w]);
      end = w.x1;
    } else {
      cols[cols.length - 1].push(w);
      end = Math.max(end, w.x1);
    }
  }
  return cols.map((col) => {
    const xc = (Math.min(...col.map((w) => w.x0)) + Math.max(...col.map((w) => w.x1))) / 2;
    const byY = [...col].sort((a, b) => a.y0 + a.y1 - (b.y0 + b.y1));
    const lines: OcrWord[][] = [];
    for (const w of byY) {
      const last = lines[lines.length - 1];
      const yc = (w.y0 + w.y1) / 2;
      if (last && Math.abs(yc - (last[0].y0 + last[0].y1) / 2) < medH * 0.6) last.push(w);
      else lines.push([w]);
    }
    return { text: lines.map((l) => l.sort((a, b) => a.x0 - b.x0).map((w) => w.text).join(" ")).join(" "), xc };
  });
}

/**
 * 칸(열)마다 따로 아이템을 찾는다. 같은 아이템이 두 칸에 나오면 둘 다 돌려준다. (최대 max개)
 */
export function matchColumns(
  words: OcrWord[],
  index: CatalogIndex,
  { threshold = 0.62, max = 4, width }: { threshold?: number; max?: number; width?: number } = {},
): RewardMatch[] {
  const out: RewardMatch[] = [];
  for (const { text, xc } of groupColumnsWithX(words)) {
    const before = out.length;
    // 한 칸은 보상 하나이므로 칸 전체 글자를 먼저 통째로 비교한다. (일부 단어만 비교하면 이름이 짧은 "세트"가 더 비슷하게 나온다)
    const joined = normalizeName(text);
    const whole = joined.length >= MIN_CANDIDATE_LENGTH ? bestMatch(bigrams(joined), joined, index, threshold) : null;
    if (whole) out.push({ ...whole, read: text });
    else out.push(...matchRewards(text, index, { threshold, max }));
    if (width) for (let i = before; i < out.length; i += 1) out[i] = { ...out[i], x: xc / width };
  }
  if (out.length <= max) return out;
  const keep = new Set([...out].sort((a, b) => b.score - a.score).slice(0, max));
  return out.filter((m) => keep.has(m));
}

/**
 * 같은 화면을 여러 번(보정 방식을 달리해) 읽은 결과를 합친다.
 * 가로 위치가 가까운 것은 같은 칸으로 보고 점수가 높은 쪽을 남긴다. 한 번이라도 읽힌 칸은 살린다.
 */
export function mergeReads(reads: RewardMatch[][], tolerance = 0.05, max = 4): RewardMatch[] {
  const all = reads.flat();
  if (all.some((m) => m.x === undefined)) return reads.reduce((a, b) => (b.length > a.length ? b : a), [] as RewardMatch[]);
  const sorted = [...all].sort((a, b) => (a.x as number) - (b.x as number));
  const groups: RewardMatch[][] = [];
  for (const m of sorted) {
    const g = groups[groups.length - 1];
    if (g && (m.x as number) - (g[g.length - 1].x as number) <= tolerance) g.push(m);
    else groups.push([m]);
  }
  let best = groups.map((g) => g.reduce((a, b) => (b.score > a.score ? b : a)));
  // 칸이 합쳐져 읽힌 쪽과 따로 읽힌 쪽의 가로 위치가 달라 같은 보상이 두 번 들어오는 일을 막는다.
  // 같은 아이템은 "한 번의 읽기에서 나온 최대 개수"까지만 인정한다. (진짜로 같은 보상이 두 칸이면 두 개)
  const cap = new Map<string, number>();
  for (const read of reads) {
    const c = new Map<string, number>();
    for (const m of read) c.set(m.item.slug, (c.get(m.item.slug) ?? 0) + 1);
    for (const [slug, n] of c) cap.set(slug, Math.max(cap.get(slug) ?? 0, n));
  }
  const used = new Map<string, number>();
  best = [...best]
    .sort((a, b) => b.score - a.score)
    .filter((m) => {
      const n = used.get(m.item.slug) ?? 0;
      if (n >= (cap.get(m.item.slug) ?? 1)) return false;
      used.set(m.item.slug, n + 1);
      return true;
    })
    .sort((a, b) => (a.x as number) - (b.x as number));
  if (best.length <= max) return best;
  const keep = new Set([...best].sort((a, b) => b.score - a.score).slice(0, max));
  return best.filter((m) => keep.has(m));
}

/** 진단용: 칸마다 읽은 글자와, 기준에 못 미쳐도 가장 비슷했던 아이템을 보여 준다. */
export function describeColumns(words: OcrWord[], index: CatalogIndex): string[] {
  return groupColumns(words).map((text, i) => {
    const joined = normalizeName(text);
    const best = joined.length >= MIN_CANDIDATE_LENGTH ? bestMatch(bigrams(joined), joined, index, 0.3) : null;
    return `칸 ${i + 1}: "${text}" → ${best ? `${best.item.nameKo} ${Math.round(best.score * 100)}%` : "비슷한 것 없음"}`;
  });
}

/** 보상 이름이 있는 가로띠(화면 비율). 해상도·UI 크기가 다르면 "전체 화면"을 쓴다. */
export const REWARD_BAND = { x0: 0.2, x1: 0.8, y0: 0.35, y1: 0.47 } as const;

/** 직접 고르기용: 입력한 글자로 카탈로그에서 아이템을 찾는다. (이름에 포함되면 우선, 없으면 비슷한 순) */
export function searchCatalog(catalog: CatalogItem[], query: string, limit = 8): CatalogItem[] {
  const q = normalizeName(query);
  if (q.length < 1) return [];
  const contains = catalog.filter((i) => normalizeName(i.nameKo).includes(q) || normalizeName(i.nameEn).includes(q));
  if (contains.length > 0) return contains.slice(0, limit);
  return catalog
    .map((i) => ({ i, s: Math.max(dice(q, i.nameKo), dice(q, i.nameEn)) }))
    .filter((x) => x.s > 0.3)
    .sort((a, b) => b.s - a.s)
    .slice(0, limit)
    .map((x) => x.i);
}
