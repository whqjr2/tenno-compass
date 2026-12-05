import { Suspense } from "react";
import WorldStatePanel from "@/components/WorldStatePanel";

export const metadata = { title: "균열 · 급습 — Tenno Compass" };

export default function FissuresPage() {
  return (
    <Suspense fallback={<p className="muted">균열 정보를 불러오는 중…</p>}>
      <WorldStatePanel view="fissure" />
    </Suspense>
  );
}
