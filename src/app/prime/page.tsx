import PrimeList from "@/components/PrimeList";
import { getItems } from "@/lib/market";
import { obtainablePrimes } from "@/lib/prime";
import { getVault } from "@/lib/vault-data";

export const metadata = { title: "프라임 현황 — Tenno Compass" };
export const dynamic = "force-dynamic";

export default async function PrimePage() {
  let data: ReturnType<typeof obtainablePrimes> | null = null;
  let error: string | null = null;
  try {
    const [items, vault] = await Promise.all([getItems(), getVault()]);
    data = obtainablePrimes(items, vault);
  } catch (e) {
    error = e instanceof Error ? e.message : "프라임 목록을 불러오지 못했습니다.";
  }

  return (
    <>
      <h1>지금 얻을 수 있는 프라임</h1>
      <p className="muted">
        금고(vaulted)에 들어가지 않아 지금 릴릭으로 파밍할 수 있는 프라임 세트와, 금고에 있지만 지금 프라임 리서전스로 살 수 있는 세트(리서전스 표시), 금고에서 영구히 빠졌지만 레일잭 등에서만 릴릭을 얻는 세트(레일잭 표시)를 모았습니다. 이름을 누르면 주문 상세를 볼 수 있습니다.
      </p>
      {error && <p className="error">{error}</p>}
      {data && (
        <>
          <p className="muted small">
            전체 프라임 세트 {data.total}개 중 {data.open}개를 지금 얻을 수 있고, {data.vaulted}개는 금고에 있어 못 얻습니다.
          </p>
          <PrimeList data={data} />
          <p className="muted small">
            출처: 금고 목록은 Warframe Wiki 의 Prime Vault 표, 세트 시세는 warframe.market. 금고가 바뀌면 위키 반영까지 시간이 걸릴 수 있고, 리서전스는 기간이 지나면 다시 닫힙니다.
          </p>
        </>
      )}
    </>
  );
}
