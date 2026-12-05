import MarketPicks from "@/components/MarketPicks";

export const metadata = { title: "판매 추천 — Tenno Compass" };

export default function MarketPage() {
  return (
    <>
      <h1>지금 팔기 좋은 아이템</h1>
      <p className="muted">
        최근 90일 거래 기록을 보고, 평균보다 비싸게 팔리고 있으면서 거래도 활발하고 가격이 안정적인 프라임 세트와 모드를 골라 줍니다.
      </p>
      <MarketPicks />
    </>
  );
}
