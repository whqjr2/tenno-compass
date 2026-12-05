import Link from "next/link";
import SearchBox, { parseTab } from "@/components/SearchBox";

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const tab = parseTab((await searchParams).tab);
  return (
    <>
      <section className="grid-3">
        <div className="card">
          <h2>워프레임·무기 탭</h2>
          <p className="muted">프라임이 아닌 일반 버전의 획득처·드롭 정보를 한국어로 번역해 보여 줍니다.</p>
        </div>
        <div className="card">
          <h2>거래 아이템 탭</h2>
          <p className="muted">프라임 세트·부품·모드 등 거래되는 아이템의 시세를 보여 줍니다.</p>
        </div>
        <div className="card">
          <h2>파밍 플래너</h2>
          <p className="muted">
            갖고 싶은 아이템을 담으면 예상 플래티넘 합계를 계산합니다.{" "}
            <Link href="/planner">열어 보기</Link>
          </p>
        </div>
      </section>

      <section className="hero">
        <h1>뭘 파밍해야 하는지, 얼마에 살 수 있는지</h1>
        <p className="muted">
          워프레임·무기는 위키에서 파밍 위치를 한국어로, 거래 아이템은 마켓에서 시세를 확인합니다.
        </p>
        <SearchBox tab={tab} autoFocus />
      </section>
    </>
  );
}
