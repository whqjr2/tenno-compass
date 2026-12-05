import type { MarketItem } from "../types";

const normalize = (s: string) =>
  s
    .toLowerCase()
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

export function hasHangul(text: string): boolean {
  return /[ㄱ-ㆎ가-힣]/.test(text);
}

/**
 * 한글 이름·영문 이름·slug 어디에든 검색어가 들어 있으면 결과에 넣고,
 * 정확히 일치 > 앞부분 일치 > 포함 순으로 정렬한다. 공백으로 나눈 단어는 모두 포함돼야 한다.
 */
export function searchItems(items: MarketItem[], query: string, limit = 30): MarketItem[] {
  const q = normalize(query);
  if (!q) return [];
  const tokens = q.split(" ");

  const scored: { item: MarketItem; score: number }[] = [];
  for (const item of items) {
    const fields = [normalize(item.nameKo), normalize(item.nameEn), normalize(item.slug)];
    if (!tokens.every((t) => fields.some((f) => f.includes(t)))) continue;

    let score = 3;
    if (fields.some((f) => f === q)) score = 0;
    else if (fields.some((f) => f.startsWith(q))) score = 1;
    else if (fields.some((f) => f.includes(q))) score = 2;
    scored.push({ item, score });
  }

  scored.sort(
    (a, b) =>
      a.score - b.score ||
      a.item.nameKo.length - b.item.nameKo.length ||
      a.item.nameKo.localeCompare(b.item.nameKo, "ko"),
  );
  return scored.slice(0, limit).map((s) => s.item);
}
