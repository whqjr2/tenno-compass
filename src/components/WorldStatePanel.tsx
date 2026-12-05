import { getWorldState } from "@/lib/worldstate";
import WorldStateView, { type WorldView } from "./WorldStateView";

/** 메인 화면에 보여 줄 필드 상태. 서버에서 먼저 가져와 첫 화면에 바로 채운다. */
export default async function WorldStatePanel({ view }: { view: WorldView }) {
  try {
    return <WorldStateView initial={await getWorldState()} view={view} />;
  } catch {
    return (
      <section className="card">
        <h2>{view === "fissure" ? "보이드 균열" : "지금 필드 상태"}</h2>
        <p className="error">실시간 정보를 불러오지 못했습니다.</p>
      </section>
    );
  }
}
