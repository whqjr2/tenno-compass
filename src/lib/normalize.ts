/**
 * warframe.market v2 응답을 이 서비스의 타입으로 바꾼다.
 * 응답 형식이 바뀌어도 서비스가 죽지 않도록 모든 필드를 방어적으로 읽는다.
 */
import type { MarketItem, MarketOrder } from "../types";

type Json = Record<string, unknown>;

const isObj = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);
const num = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) ? v : null;
const bool = (v: unknown): boolean | null => (typeof v === "boolean" ? v : null);

export function isValidSlug(slug: string): boolean {
  return /^[a-z0-9_-]{1,100}$/i.test(slug);
}

/** `/orders/item/{slug}/top` 경로. 모드는 rank 로 랭크를 정해야 그 랭크의 주문만 나온다. */
export function topOrdersPath(slug: string, rank?: number | null): string {
  const base = `/orders/item/${encodeURIComponent(slug)}/top`;
  return rank === undefined || rank === null ? base : `${base}?rank=${rank}`;
}

/** 쿼리의 rank 값을 0 이상 정수로 읽는다. 없거나 잘못되면 null */
export function parseRank(value: string | null): number | null {
  if (value === null || !/^\d{1,2}$/.test(value)) return null;
  return Number(value);
}

/** 판매자 상태 필터: ingame = 게임 중인 유저만, any = 온라인(게임 중 + 온라인) 전체 */
export type SellerStatus = "ingame" | "any";

/** 쿼리의 status 값을 읽는다. 값이 없으면 fallback */
export function parseStatus(value: string | null, fallback: SellerStatus = "any"): SellerStatus {
  return value === "ingame" || value === "any" ? value : fallback;
}

/** 주문을 판매자 상태로 거른다. (게임 중 = status 가 "ingame") */
export function filterByStatus(orders: MarketOrder[], status: SellerStatus): MarketOrder[] {
  return status === "ingame" ? orders.filter((o) => o.status === "ingame") : orders;
}

export function slugToName(slug: string): string {
  return slug
    .split("_")
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join(" ");
}

function pickLang(i18n: Json, lang: string): Json | null {
  const v = i18n[lang];
  return isObj(v) ? v : null;
}

export function normalizeItems(raw: unknown): MarketItem[] {
  const data = isObj(raw) ? raw.data : null;
  if (!Array.isArray(data)) return [];

  const items: MarketItem[] = [];
  for (const entry of data) {
    if (!isObj(entry)) continue;
    const slug = str(entry.slug);
    if (!slug) continue;

    const i18n = isObj(entry.i18n) ? entry.i18n : {};
    const ko = pickLang(i18n, "ko");
    const en = pickLang(i18n, "en");
    const anyLang = ko ?? en ?? (Object.values(i18n).find(isObj) as Json | undefined) ?? {};

    const nameEn = str(en?.name) ?? slugToName(slug);
    const nameKo = str(ko?.name) ?? str(anyLang.name) ?? nameEn;

    items.push({
      slug,
      nameKo,
      nameEn,
      tags: Array.isArray(entry.tags) ? entry.tags.filter((t): t is string => typeof t === "string") : [],
      thumb: str(ko?.thumb) ?? str(en?.thumb) ?? str(anyLang.thumb) ?? str(anyLang.icon),
      wikiLink: str(en?.wikiLink) ?? str(ko?.wikiLink) ?? str(anyLang.wikiLink),
      ducats: num(entry.ducats),
      tradable: bool(entry.tradable),
      vaulted: bool(entry.vaulted),
      reqMasteryRank: num(entry.reqMasteryRank),
      maxRank: num(entry.maxRank),
    });
  }
  return items;
}

function normalizeOrder(raw: unknown): MarketOrder | null {
  if (!isObj(raw)) return null;
  const platinum = num(raw.platinum);
  if (platinum === null) return null;
  const user = isObj(raw.user) ? raw.user : {};
  return {
    platinum,
    quantity: num(raw.quantity) ?? 1,
    rank: num(raw.rank),
    seller: str(user.ingameName),
    status: str(user.status),
  };
}

function normalizeOrders(list: unknown): MarketOrder[] {
  if (!Array.isArray(list)) return [];
  return list.map(normalizeOrder).filter((o): o is MarketOrder => o !== null);
}

/** `/orders/item/{slug}/top` 응답: data.sell / data.buy (각각 상위 5개) */
export function normalizeTop(raw: unknown): { sell: MarketOrder[]; buy: MarketOrder[] } {
  const data = isObj(raw) ? raw.data : null;
  let sell: MarketOrder[] = [];
  let buy: MarketOrder[] = [];

  if (Array.isArray(data)) {
    // 방어: 주문 목록이 한 배열로 오는 경우 type 으로 나눈다.
    sell = normalizeOrders(data.filter((o) => isObj(o) && o.type === "sell"));
    buy = normalizeOrders(data.filter((o) => isObj(o) && o.type === "buy"));
  } else if (isObj(data)) {
    sell = normalizeOrders(data.sell);
    buy = normalizeOrders(data.buy);
  }

  sell.sort((a, b) => a.platinum - b.platinum);
  buy.sort((a, b) => b.platinum - a.platinum);
  return { sell, buy };
}
