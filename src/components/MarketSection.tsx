"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { formatPrice, usePrices } from "@/lib/usePrices";
import type { MarketItem } from "@/types";
import AddToCartButton from "./AddToCartButton";
import ItemThumb from "./ItemThumb";
import type { SellerStatus } from "@/lib/normalize";
import RankFilter, { type RankMode } from "./RankFilter";
import StatusFilter from "./StatusFilter";

type State =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "done"; items: MarketItem[] };

/** 위키 문서와 이름이 맞는 warframe.market 거래 아이템을 찾아 시세를 보여 준다. */
export default function MarketSection({ title }: { title: string }) {
  const [state, setState] = useState<State>({ status: "loading" });
  const [rankMode, setRankMode] = useState<RankMode>("min");
  const [status, setStatus] = useState<SellerStatus>("ingame"); // 기본: 게임 중인 판매자

  useEffect(() => {
    let alive = true;
    setState({ status: "loading" });

    (async () => {
      try {
        const res = await fetch(`/api/items?title=${encodeURIComponent(title)}`);
        const data = (await res.json()) as { items?: MarketItem[]; error?: string };
        if (!res.ok || !data.items) throw new Error(data.error ?? "마켓 정보를 불러오지 못했습니다.");
        if (alive) setState({ status: "done", items: data.items });
      } catch (e) {
        if (alive) {
          setState({
            status: "error",
            message: e instanceof Error ? e.message : "마켓 정보를 불러오지 못했습니다.",
          });
        }
      }
    })();

    return () => {
      alive = false;
    };
  }, [title]);

  const items = state.status === "done" ? state.items : [];
  // 모드는 랭크마다 시세가 다르므로, 고른 랭크(최소 0 / 최대 풀랭크)의 가격을 가져온다.
  const ranked = items.filter((i) => i.maxRank !== null && i.maxRank > 0);
  const ranks = Object.fromEntries(ranked.map((i) => [i.slug, rankMode === "max" ? i.maxRank : 0]));
  const prices = usePrices(
    items.map((i) => i.slug),
    state.status === "done",
    ranks,
    status,
  );

  if (state.status === "loading") return <p className="muted">warframe.market에서 찾는 중…</p>;
  if (state.status === "error") return <p className="error">{state.message}</p>;
  if (items.length === 0) {
    return (
      <div>
        <p>
          <span className="tag untradable">거래 불가</span> 거래가 불가능한 아이템입니다.
        </p>
        <p className="muted small">
          warframe.market에 등록되지 않은 아이템이라 시세가 없습니다. (마켓 이름이 위키와 달라서
          못 찾은 경우일 수도 있습니다.)
        </p>
      </div>
    );
  }

  return (
    <>
      <StatusFilter value={status} onChange={setStatus} />
      {ranked.length > 0 && <RankFilter value={rankMode} onChange={setRankMode} />}
      <ul className="result-list">
        {items.map((item) => (
          <li key={item.slug} className="market-row">
            <ItemThumb thumb={item.thumb} />
            <span className="result-name">
              <Link href={`/item/${item.slug}`}>
                <strong>{item.nameKo}</strong>
              </Link>
              {item.nameKo !== item.nameEn && <span className="muted small">{item.nameEn}</span>}
            </span>
            <span className="market-price">
              {item.maxRank !== null && item.maxRank > 0 && (
                <span className="muted small">{rankMode === "max" ? `랭크 ${item.maxRank} ` : "랭크 0 "}</span>
              )}
              {formatPrice(prices[item.slug], status)}
            </span>
            <AddToCartButton slug={item.slug} name={item.nameKo} />
          </li>
        ))}
      </ul>
      <p className="muted small">
        출처: warframe.market · 최저 판매가는 {status === "ingame" ? "게임 중인" : "온라인"} 유저 기준이며 약 1분 간격으로 갱신됩니다. (게임 중 필터는 가장 싼 주문 5개 안에서 거릅니다.)
        이름을 누르면 주문 상세를 볼 수 있습니다.
      </p>
    </>
  );
}
