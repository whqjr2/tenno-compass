import RelicScanner from "@/components/RelicScanner";

export const metadata = { title: "성유물 보상 스캔 — Tenno Compass" };

export default function RelicsPage() {
  return (
    <>
      <h1>성유물 보상 스캔</h1>
      <p className="muted">
        보이드 균열 보상 화면을 캡처하면 보상 이름을 읽어서 warframe.market 시세와 두캇을 보여
        줍니다. 글자 인식은 내 브라우저 안에서 처리되어 화면 이미지가 서버로 전송되지 않습니다.
      </p>
      <RelicScanner />
    </>
  );
}
