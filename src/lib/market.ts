import { unstable_cache } from "next/cache";
import type { MarketItem, PriceSummary } from "../types";
import { MARKET_API_BASE, USER_AGENT } from "./constants";
import { filterByStatus, normalizeItems, normalizeTop, topOrdersPath, type SellerStatus } from "./normalize";

const HEADERS = {
  Accept: "application/json",
  Language: "ko",
  Platform: "pc",
  "User-Agent": USER_AGENT,
};

async function fetchItems(): Promise<MarketItem[]> {
  const res = await fetch(`${MARKET_API_BASE}/items`, {
    headers: HEADERS,
    cache: "no-store", // 원본이 커서 Next 데이터 캐시(2MB 제한) 대신 아래 unstable_cache 로 가공본만 캐싱
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`warframe.market 응답 오류 (${res.status})`);

  const items = normalizeItems(await res.json());
  if (items.length === 0) {
    throw new Error("아이템 목록을 해석하지 못했습니다. (응답 형식이 바뀌었을 수 있습니다)");
  }
  return items;
}

/** 거래 가능한 전체 아이템 목록. 6시간 캐시. 실패하면 캐시하지 않고 오류를 던진다. */
export const getItems = unstable_cache(fetchItems, ["market-items-v2"], {
  revalidate: 60 * 60 * 6,
});

export async function getItemBySlug(slug: string): Promise<MarketItem | null> {
  const items = await getItems();
  return items.find((i) => i.slug === slug) ?? null;
}

/**
 * 온라인 유저의 판매·구매 상위 5개 주문. 1분 캐시(서버 호출 횟수 제한 대비).
 * 모드는 랭크마다 시세가 다르므로 rank 를 주면 그 랭크의 주문만 가져온다.
 */
export async function getPriceSummary(
  slug: string,
  rank?: number | null,
  status: SellerStatus = "any",
): Promise<PriceSummary> {
  const res = await fetch(`${MARKET_API_BASE}${topOrdersPath(slug, rank)}`, {
    headers: HEADERS,
    next: { revalidate: 60 },
    signal: AbortSignal.timeout(15_000),
  });
  if (res.status === 404) throw new Error("시세를 조회할 수 없는 아이템입니다.");
  if (!res.ok) throw new Error(`warframe.market 응답 오류 (${res.status})`);

  // 상태 필터는 API 가 지원하지 않아(?status= 가 무시됨) 받아 온 상위 주문에서 거른다.
  // 그래서 "상위 5개 중 게임 중인 주문"이다: 상위에 게임 중 유저가 없으면 비어 보일 수 있다.
  const all = normalizeTop(await res.json());
  const sell = filterByStatus(all.sell, status);
  const buy = filterByStatus(all.buy, status);
  return {
    slug,
    rank: rank ?? null,
    status,
    hidden: all.sell.length + all.buy.length - sell.length - buy.length,
    lowestSell: sell[0]?.platinum ?? null,
    highestBuy: buy[0]?.platinum ?? null,
    sell,
    buy,
    fetchedAt: new Date().toISOString(),
  };
}
