import { getPriceSummary } from "@/lib/market";
import type { SellerStatus } from "@/lib/normalize";
import type { MarketOrder, PriceSummary } from "@/types";

const STATUS_LABEL: Record<string, string> = {
  ingame: "게임 중",
  online: "온라인",
  offline: "오프라인",
  invisible: "오프라인",
};

function OrderTable({ title, orders, ingameOnly }: { title: string; orders: MarketOrder[]; ingameOnly?: boolean }) {
  return (
    <div>
      <h3>{title}</h3>
      {orders.length === 0 ? (
        <p className="muted">{ingameOnly ? "게임 중인 유저의 주문이 없습니다." : "현재 온라인 주문이 없습니다."}</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>가격(플래티넘)</th>
              <th>수량</th>
              <th>유저</th>
              <th>상태</th>
            </tr>
          </thead>
          <tbody>
            {orders.map((o, i) => (
              <tr key={`${o.seller ?? "unknown"}-${i}`}>
                <td className="num">{o.platinum}</td>
                <td className="num">{o.quantity}</td>
                <td>{o.seller ?? "-"}</td>
                <td>{o.status ? (STATUS_LABEL[o.status] ?? o.status) : "-"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function Summary({ price }: { price: PriceSummary }) {
  return (
    <p className="summary">
      <span>
        최저 판매가 <strong>{price.lowestSell ?? "-"}</strong>
      </span>
      <span>
        최고 구매가 <strong>{price.highestBuy ?? "-"}</strong>
      </span>
    </p>
  );
}

function Tables({ price }: { price: PriceSummary }) {
  const ingameOnly = price.status === "ingame";
  return (
    <div className="grid-2">
      <OrderTable title="판매 (싼 순)" orders={price.sell} ingameOnly={ingameOnly} />
      <OrderTable title="구매 (비싼 순)" orders={price.buy} ingameOnly={ingameOnly} />
    </div>
  );
}

const FOOTER = "출처: warframe.market · 약 1분 간격으로 갱신됩니다. 거래는 게임 안에서 직접 하세요.";

/** 게임 중 필터는 API 가 주는 가장 싼(비싼) 5개 주문 안에서 거른다. 숨긴 게 있으면 알려 준다. */
function StatusNote({ price }: { price: PriceSummary }) {
  if (price.status !== "ingame") return null;
  return (
    <p className="muted small">
      게임 중인 유저의 주문만 보여 줍니다. (가장 싼 5개 주문 안에서 거릅니다{price.hidden > 0 ? ` — 온라인 유저 ${price.hidden}건은 숨김` : ""})
    </p>
  );
}

/**
 * 거래 시세. 모드(maxRank > 0)는 랭크마다 시세가 다르므로 고른 랭크(최소 0 / 최대 풀랭크)의 주문만 보여 준다.
 * (랭크를 가리지 않고 합치면 랭크 0 의 싼 판매가와 풀랭크의 비싼 구매가가 섞여 틀리게 보인다.)
 */
export default async function PriceBlock({
  slug,
  maxRank,
  rankMode = "min",
  status = "any",
}: {
  slug: string;
  maxRank?: number | null;
  rankMode?: "min" | "max";
  status?: SellerStatus;
}) {
  const ranked = !!maxRank && maxRank > 0;
  const rank = ranked ? (rankMode === "max" ? maxRank : 0) : null;
  try {
    const price = await getPriceSummary(slug, rank, status);
    return (
      <section className="card">
        <h2>거래 시세{rank !== null && <span className="muted small"> — {rank === 0 ? "랭크 0" : `풀랭크 (${rank})`}</span>}</h2>
        <Summary price={price} />
        <Tables price={price} />
        <StatusNote price={price} />
        <p className="muted small">{FOOTER}</p>
      </section>
    );
  } catch (e) {
    return (
      <section className="card">
        <h2>거래 시세</h2>
        <p className="error">{e instanceof Error ? e.message : "시세를 불러오지 못했습니다."}</p>
      </section>
    );
  }
}
