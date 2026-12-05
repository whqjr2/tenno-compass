import { unstable_cache } from "next/cache";
import type { LookupResponse, LookupResult, MarketItem } from "../types";
import { getItems } from "./market";
import { baseWikiTitle, isBaseWikiTitle, matchMarketItems, wikiTitleForItem } from "./match";
import { hasHangul, searchItems } from "./search";
import { createHash } from "node:crypto";
import {
  TranslateUnavailable,
  translateQueryToEnglish,
  translateTitlesToKorean,
} from "./translate";
import { searchWiki, type WikiSearchHit } from "./wiki";

const DAY = 60 * 60 * 24;
const MAX_TERMS = 3;
const MAX_RESULTS = 15;

const searchWikiCached = unstable_cache(
  (term: string) => searchWiki(term, 10),
  ["wiki-search-v1"],
  { revalidate: 60 * 60 },
);

/** 성공한 번역만 캐시한다. (실패는 던져서 캐시되지 않게 한다) */
const toEnglishCached = (query: string) =>
  unstable_cache(() => translateQueryToEnglish(query), ["query-en-v1", query], {
    revalidate: DAY * 30,
  })();

/** 한국어 이름 번역 (성공분만 캐시) */
const titlesKoCached = (titles: string[]) =>
  unstable_cache(() => translateTitlesToKorean(titles), [
    "title-ko-v1",
    createHash("sha1").update(titles.join("\u0000")).digest("hex"),
  ], { revalidate: DAY * 30 })();

/**
 * 한글 검색어를 위키 검색어(영어)로 바꾼다.
 * - 마켓의 한글 이름에서 대응하는 위키 문서를 찾고, 그 일반 버전(Rhino Prime → Rhino)으로 검색한다.
 * - 번역 키가 있으면 번역 결과도 검색어에 넣어, 마켓에 없는 일반 워프레임·무기도 찾는다.
 */
async function toWikiTerms(
  query: string,
  items: MarketItem[],
): Promise<{ terms: string[]; note: string | null }> {
  if (!hasHangul(query)) return { terms: [query], note: null };

  const terms: string[] = [];
  const add = (t: string) => {
    if (t && !terms.some((x) => x.toLowerCase() === t.toLowerCase())) terms.push(t);
  };

  const fromMarket = [...new Set(searchItems(items, query, 5).map(wikiTitleForItem))];
  // 위키 탭은 프라임이 아닌 일반 버전만 다룬다. (Rhino Prime → Rhino)
  for (const t of fromMarket) add(baseWikiTitle(t));

  let note: string | null = null;
  try {
    const en = await toEnglishCached(query);
    add(baseWikiTitle(en) || en);
  } catch (e) {
    if (terms.length === 0) {
      note =
        e instanceof TranslateUnavailable && !process.env.ANTHROPIC_API_KEY
          ? "위키는 영어 문서라서 영어 이름으로 검색해야 합니다. (번역 키를 설정하면 한글 검색어도 자동으로 바꿔 줍니다.)"
          : "한글 검색어를 영어로 바꾸지 못했습니다. 영어 이름으로 검색해 보세요.";
    }
  }
  return { terms, note };
}

/** 마켓의 한글 이름을 먼저 쓰고, 없는 것만 자동 번역한다. 번역이 안 되면 null. */
async function koreanTitles(titles: string[], items: MarketItem[]): Promise<(string | null)[]> {
  const result: (string | null)[] = titles.map((t) => {
    const hit = matchMarketItems(items, t, 1)[0];
    return hit && hit.nameKo !== hit.nameEn ? hit.nameKo.replace(/\s*세트$/, "") : null;
  });

  const need = titles.map((t, i) => (result[i] === null ? t : null));
  const missing = need.filter((t): t is string => t !== null);
  if (missing.length === 0) return result;

  try {
    const ko = await titlesKoCached(missing);
    let k = 0;
    return result.map((r, i) => {
      if (r !== null || need[i] === null) return r;
      const t = ko[k++];
      return t.toLowerCase() === titles[i].toLowerCase() ? null : t;
    });
  } catch {
    return result; // 번역 실패 시 영어 제목 그대로 보여 준다.
  }
}

/**
 * 위키를 먼저 검색하고, 결과마다 마켓에서 거래되는지 표시한다.
 * 위키 서버에 연결하지 못하면 오류를 던진다.
 */
export async function lookup(rawQuery: string): Promise<LookupResponse> {
  const query = rawQuery.trim().slice(0, 80);
  if (!query) return { results: [], searchedAs: [], note: null };

  let items: MarketItem[] = [];
  try {
    items = await getItems();
  } catch {
    // 마켓 목록을 못 불러와도 위키 검색은 계속한다. (거래 가능 표시만 빠진다)
  }

  const { terms, note } = await toWikiTerms(query, items);
  if (terms.length === 0) return { results: [], searchedAs: [], note };

  const searched = terms.slice(0, MAX_TERMS);
  const settled = await Promise.allSettled(searched.map((t) => searchWikiCached(t)));
  const fulfilled = settled.filter(
    (s): s is PromiseFulfilledResult<WikiSearchHit[]> => s.status === "fulfilled",
  );
  if (fulfilled.length === 0) {
    throw (settled[0] as PromiseRejectedResult).reason;
  }

  const seen = new Set<string>();
  const hits: WikiSearchHit[] = [];
  for (const hit of fulfilled.flatMap((s) => s.value)) {
    const key = hit.title.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    if (!isBaseWikiTitle(hit.title)) continue; // 프라임·하위 문서(Rhino/Prime, Void Relic/…)는 제외
    hits.push(hit);
    if (hits.length >= MAX_RESULTS) break;
  }

  const titlesKo = await koreanTitles(
    hits.map((h) => h.title),
    items,
  );
  const results: LookupResult[] = hits.map((hit, i) => ({
    title: hit.title,
    titleKo: titlesKo[i],
    description: hit.description,
    tradable: items.length === 0 ? null : matchMarketItems(items, hit.title, 1).length > 0,
  }));

  const changed = searched.length !== 1 || searched[0] !== query;
  return { results, searchedAs: changed ? searched : [], note };
}
