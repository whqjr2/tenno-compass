"use client";

import Link from "next/link";
import { useCart } from "@/components/CartProvider";
import { usePrices } from "@/lib/usePrices";

export default function PlannerClient() {
  const { entries, ready, setQty, remove, clear } = useCart();
  const prices = usePrices(
    entries.map((e) => e.slug),
    ready,
  );


  if (!ready) return <p className="muted">불러오는 중…</p>;

  if (entries.length === 0) {
    return (
      <p className="card muted">
        아직 담은 아이템이 없습니다. <Link href="/">아이템을 검색</Link>해 보세요.
      </p>
    );
  }

  let total = 0;
  let unknown = 0;
  for (const e of entries) {
    const price = prices[e.slug];
    if (typeof price === "number") total += price * e.qty;
    else unknown += 1;
  }

  return (
    <section className="card">
      <table>
        <thead>
          <tr>
            <th>아이템</th>
            <th>수량</th>
            <th>최저 판매가</th>
            <th>소계</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {entries.map((e) => {
            const price = prices[e.slug];
            return (
              <tr key={e.slug}>
                <td>
                  <Link href={`/item/${e.slug}`}>{e.name}</Link>
                </td>
                <td>
                  <input
                    type="number"
                    className="qty"
                    min={1}
                    max={99}
                    value={e.qty}
                    aria-label={`${e.name} 수량`}
                    onChange={(ev) => setQty(e.slug, Number(ev.target.value))}
                  />
                </td>
                <td className="num">
                  {price === undefined ? "조회 중…" : price === "error" ? "조회 실패" : (price ?? "주문 없음")}
                </td>
                <td className="num">{typeof price === "number" ? price * e.qty : "-"}</td>
                <td>
                  <button type="button" className="button" onClick={() => remove(e.slug)}>
                    삭제
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <p className="summary">
        <span>
          예상 합계 <strong>{total}</strong> 플래티넘
        </span>
        {unknown > 0 && <span className="muted">(가격을 모르는 {unknown}개는 제외)</span>}
      </p>
      <button type="button" className="button" onClick={clear}>
        전부 비우기
      </button>
    </section>
  );
}
