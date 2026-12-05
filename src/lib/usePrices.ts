"use client";

import { useEffect, useRef, useState } from "react";
import type { PriceSummary } from "../types";
import type { SellerStatus } from "./normalize";

/** 숫자: 최저 판매가, null: 판매 주문 없음, "error": 조회 실패, 키 없음: 조회 전 */
export type PriceState = number | null | "error";

const REQUEST_GAP_MS = 400; // warframe.market 호출 제한을 넘지 않도록 간격을 둔다.
const sleep = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));

/** 요청 단위 키: "slug|랭크|상태". 모드는 랭크마다, 판매자 상태에 따라 가격이 다르다. (slug 에는 | 가 없다) */
function reqKey(slug: string, rank: number | null | undefined, status: SellerStatus): string {
  return `${slug}|${rank ?? ""}|${status}`;
}

/**
 * 아이템별 최저 판매가를 차례로 조회한다. 같은 slug(+랭크+상태)는 한 번만 요청한다.
 * ranks 로 모드의 랭크를 정하면 그 랭크의 최저 판매가를 가져온다. (없으면 랭크를 가리지 않음)
 * status 가 ingame 이면 게임 중인 판매자의 최저가만 본다. (기본 any: 온라인 전체)
 */
export function usePrices(
  slugs: string[],
  enabled = true,
  ranks?: Record<string, number | null>,
  status: SellerStatus = "any",
): Record<string, PriceState> {
  const [prices, setPrices] = useState<Record<string, PriceState>>({});
  const requested = useRef(new Set<string>());
  const key = slugs.map((s) => reqKey(s, ranks?.[s], status)).join(",");

  useEffect(() => {
    if (!enabled || !key) return;
    const missing = key.split(",").filter((k) => !requested.current.has(k));
    if (missing.length === 0) return;
    missing.forEach((k) => requested.current.add(k));

    (async () => {
      for (const k of missing) {
        const [slug, rank, st] = k.split("|");
        try {
          const query = `slug=${encodeURIComponent(slug)}${rank ? `&rank=${rank}` : ""}&status=${st}`;
          const res = await fetch(`/api/price?${query}`);
          if (!res.ok) throw new Error(String(res.status));
          const data = (await res.json()) as PriceSummary;
          setPrices((p) => ({ ...p, [k]: data.lowestSell }));
        } catch {
          setPrices((p) => ({ ...p, [k]: "error" }));
        }
        await sleep(REQUEST_GAP_MS);
      }
    })();
  }, [key, enabled]);

  // 지금 선택된 랭크·상태의 값만 slug 별로 돌려준다.
  const out: Record<string, PriceState> = {};
  for (const s of slugs) {
    const v = prices[reqKey(s, ranks?.[s], status)];
    if (v !== undefined) out[s] = v;
  }
  return out;
}

export function formatPrice(price: PriceState | undefined, status: SellerStatus = "any"): string {
  if (price === undefined) return "조회 중…";
  if (price === "error") return "조회 실패";
  if (price === null) return status === "ingame" ? "게임 중 판매자 없음" : "판매 주문 없음";
  return `${price} 플래티넘`;
}
