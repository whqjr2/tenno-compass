import type { MarketItem } from "../types";
import { wikiTitleFromLink } from "./wiki";

/** "Rhino" 문서가 "Rhino Prime Set" 같은 프라임 버전 아이템과 연결되지 않게 한다. */
const VARIANT_WORD = /^(prime|prisma|umbra|wraith|vandal|dex)\b/;

const norm = (s: string) => s.toLowerCase().replace(/[/_\s]+/g, " ").trim();

/** 마켓 아이템에 대응하는 위키 문서 제목 (wikiLink 가 없으면 영문 이름에서 추측) */
export function wikiTitleForItem(item: MarketItem): string {
  return wikiTitleFromLink(item.wikiLink) ?? item.nameEn.replace(/ Set$/i, "");
}

/**
 * 위키 문서 제목에 해당하는 마켓 거래 아이템을 찾는다. (위키 → 마켓 연결)
 *  0점: wikiLink 가 이 문서를 가리킴
 *  1점: 영문 이름이 문서 제목과 같음 ("Rhino Prime" ↔ "Rhino Prime Set" 포함)
 *  2점: 영문 이름이 "문서 제목 + 공백"으로 시작함 (부품: "Rhino Prime Chassis Blueprint")
 */
export function matchMarketItems(items: MarketItem[], wikiTitle: string, limit = 10): MarketItem[] {
  const t = norm(wikiTitle);
  if (!t) return [];

  const scored: { item: MarketItem; score: number }[] = [];
  for (const item of items) {
    const linkTitle = wikiTitleFromLink(item.wikiLink);
    const name = norm(item.nameEn);

    let score: number | null = null;
    if (linkTitle && norm(linkTitle) === t) score = 0;
    else if (name === t || name === `${t} set`) score = 1;
    else if (name.startsWith(`${t} `) && !VARIANT_WORD.test(name.slice(t.length + 1))) score = 2;
    if (score !== null) scored.push({ item, score });
  }

  scored.sort(
    (a, b) =>
      a.score - b.score ||
      a.item.nameEn.length - b.item.nameEn.length ||
      a.item.nameEn.localeCompare(b.item.nameEn),
  );
  return scored.slice(0, limit).map((s) => s.item);
}

/** "Rhino Prime Neuroptics Blueprint" / "Rhino/Prime" → "Rhino" (일반 버전 문서명) */
export function baseWikiTitle(title: string): string {
  return title
    .replace(/\s*\/?\s*\b(Prime|Prisma|Umbra|Wraith|Vandal|Dex)\b.*$/i, "")
    .replace(/\s+(Set|Blueprint|Neuroptics|Chassis|Systems)$/i, "")
    .trim();
}

/** 프라임 등 변형 버전, 하위 문서("Rhino/Prime", "Void Relic/ByRarity"), 외형 아이템(Skin·Helmet 등)이 아닌 일반 문서인지 */
export function isBaseWikiTitle(title: string): boolean {
  return (
    !title.includes("/") &&
    baseWikiTitle(title) === title.trim() &&
    !/\b(Skin|Helmet|Collection|Syandana|Sigil|Glyph|Armor|Pack|Emblem)\b/i.test(title)
  );
}
