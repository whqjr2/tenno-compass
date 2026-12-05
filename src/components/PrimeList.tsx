"use client";

import Link from "next/link";
import { useState } from "react";
import type { ObtainablePrimes } from "@/lib/prime";
import type { SellerStatus } from "@/lib/normalize";
import { formatPrice, usePrices } from "@/lib/usePrices";
import ItemThumb from "./ItemThumb";
import StatusFilter from "./StatusFilter";

/** 지금 릴릭으로 얻을 수 있는 프라임 세트 목록과 세트 시세. 시세는 화면에서 차례로 조회한다. */
export default function PrimeList({ data }: { data: ObtainablePrimes }) {
  const [status, setStatus] = useState<SellerStatus>("ingame");
  const [group, setGroup] = useState<string>("all");
  const shown = data.groups.filter((g) => group === "all" || g.id === group);
  const prices = usePrices(
    shown.flatMap((g) => g.entries.map((e) => e.item.slug)),
    true,
    undefined,
    status,
  );

  return (
    <>
      <div className="tabs" role="tablist" aria-label="분류">
        <button type="button" role="tab" aria-selected={group === "all"} className={group === "all" ? "tab active" : "tab"} onClick={() => setGroup("all")}>
          전체 {data.open}
        </button>
        {data.groups.map((g) => (
          <button key={g.id} type="button" role="tab" aria-selected={group === g.id} className={group === g.id ? "tab active" : "tab"} onClick={() => setGroup(g.id)}>
            {g.label} {g.entries.length}
          </button>
        ))}
      </div>
      <StatusFilter value={status} onChange={setStatus} />

      {shown.map((g) => (
        <section key={g.id} className="card">
          <h2>
            {g.label} <span className="muted small">({g.entries.length})</span>
          </h2>
          <ul className="result-list">
            {g.entries.map(({ item, via }) => (
              <li key={item.slug} className="market-row">
                <ItemThumb thumb={item.thumb} />
                <span className="result-name">
                  <span>
                    <Link href={`/item/${item.slug}`}>
                      <strong>{item.nameKo}</strong>
                    </Link>
                    {via === "resurgence" && (
                      <span className="tag tip" style={{ marginLeft: 8 }} tabIndex={0} data-tip="금고 아이템이지만 지금 프라임 리서전스에서 구매 가능">
                        리서전스
                      </span>
                    )}
                    {via === "railjack" && (
                      <span className="tag tip" style={{ marginLeft: 8 }} tabIndex={0} data-tip="레일잭 임무에서 릴릭을 얻는 영구 해제 프라임">
                        레일잭
                      </span>
                    )}
                  </span>
                  {item.nameKo !== item.nameEn && <span className="muted small">{item.nameEn}</span>}
                </span>
                <span className="market-price">{formatPrice(prices[item.slug], status)}</span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}
