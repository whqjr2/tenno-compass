import { Suspense } from "react";
import WorldStatePanel from "@/components/WorldStatePanel";

export const metadata = { title: "필드 상태 — Tenno Compass" };

export default function FieldPage() {
  return (
    <Suspense fallback={<p className="muted">필드 상태를 불러오는 중…</p>}>
      <WorldStatePanel view="field" />
    </Suspense>
  );
}
