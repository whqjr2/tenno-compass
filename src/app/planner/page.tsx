import PlannerClient from "./PlannerClient";

export const metadata = { title: "파밍 플래너 — Tenno Compass" };

export default function PlannerPage() {
  return (
    <>
      <h1>파밍 플래너</h1>
      <p className="muted">
        아이템 상세 화면에서 “플래너에 담기”를 누르면 여기에 모입니다. 담은 목록은 이
        브라우저에만 저장됩니다.
      </p>
      <PlannerClient />
    </>
  );
}
