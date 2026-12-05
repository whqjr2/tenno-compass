import type { MarketItem } from "../types";
import { primeKey, type VaultStatus } from "./vault";

/** 지금 얻을 수 있는지로 프라임 세트를 가른다. (순수 함수 — 네트워크 없음) */
export type PrimeGroupId = "warframe" | "weapon" | "companion" | "other";

export const PRIME_GROUPS: { id: PrimeGroupId; label: string }[] = [
  { id: "warframe", label: "워프레임" },
  { id: "weapon", label: "무기" },
  { id: "companion", label: "동료" },
  { id: "other", label: "기타" },
];

const WEAPON_TAGS = ["primary", "secondary", "melee", "weapon", "archgun", "archmelee", "kitgun", "zaw"];
const COMPANION_TAGS = ["sentinel", "companion", "pet", "kubrow", "kavat", "moa", "helminth_charger"];

export function primeGroupOf(item: Pick<MarketItem, "tags">): PrimeGroupId {
  const has = (list: string[]) => list.some((t) => item.tags.includes(t));
  if (item.tags.includes("warframe")) return "warframe";
  if (has(COMPANION_TAGS)) return "companion";
  if (has(WEAPON_TAGS)) return "weapon";
  return "other";
}

/**
 * relic: 릴릭에서 지금 나옴(금고 밖), resurgence: 금고에 있지만 지금 프라임 리서전스로 살 수 있음,
 * railjack: 금고에서 영구히 빠진 프라임(닉스·발키르 등). 위키 기준 레일잭 임무 등에서 릴릭을 얻는다.
 */
export type PrimeVia = "relic" | "resurgence" | "railjack";

export interface PrimeEntry {
  item: MarketItem;
  via: PrimeVia;
}

export interface ObtainablePrimes {
  groups: { id: PrimeGroupId; label: string; entries: PrimeEntry[] }[];
  /** 지금 얻을 수 있는 세트 수 (릴릭 + 리서전스) */
  open: number;
  /** 금고에 있고 지금 못 얻는 세트 수 */
  vaulted: number;
  total: number;
}

const isPrimeSet = (i: MarketItem) => i.tags.includes("set") && i.tags.includes("prime") && i.tradable !== false;

/**
 * 세트가 지금 어떻게 얻어지는지. 금고 표에 없으면 릴릭에서 나오는 것으로 본다.
 * 금고 표 정보는 위키에서 오고, 이름(영어)으로 맞춘다.
 */
export function primeAvailability(item: MarketItem, vault: Map<string, VaultStatus>): PrimeVia | null {
  const v = vault.get(primeKey(item.nameEn));
  if (v === undefined) return "relic";
  if (v === "permanent") return "railjack";
  return v === "resurgence" ? "resurgence" : null;
}

/** 지금 얻을 수 있는 프라임 세트만 분류해 이름순으로 돌려준다. */
export function obtainablePrimes(all: MarketItem[], vault: Map<string, VaultStatus>): ObtainablePrimes {
  const sets = all.filter(isPrimeSet);
  const entries: PrimeEntry[] = [];
  for (const item of sets) {
    const via = primeAvailability(item, vault);
    if (via) entries.push({ item, via });
  }
  const groups = PRIME_GROUPS.map((g) => ({
    ...g,
    entries: entries
      .filter((e) => primeGroupOf(e.item) === g.id)
      .sort((a, b) => a.item.nameKo.localeCompare(b.item.nameKo, "ko")),
  })).filter((g) => g.entries.length > 0);
  return { groups, open: entries.length, vaulted: sets.length - entries.length, total: sets.length };
}

/** 판매 추천에서 "지금 얻을 수 있는 것만" 보기 위한 slug 집합 */
export function obtainableSlugs(all: MarketItem[], vault: Map<string, VaultStatus>): Set<string> {
  return new Set(all.filter((i) => isPrimeSet(i) && primeAvailability(i, vault)).map((i) => i.slug));
}
