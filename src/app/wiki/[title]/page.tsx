import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import FarmingBlock from "@/components/FarmingBlock";
import MarketSection from "@/components/MarketSection";
import { isValidWikiTitle } from "@/lib/wiki";

type Params = Promise<{ title: string }>;

function parseTitle(raw: string): string {
  let title = raw;
  try {
    title = decodeURIComponent(raw);
  } catch {
    // 이미 디코딩된 값이면 그대로 쓴다.
  }
  return title.replace(/_/g, " ").trim();
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const title = parseTitle((await params).title);
  return { title: `${title} — Tenno Compass` };
}

/** 1) 위키에서 파밍 위치(한국어 번역) → 2) 마켓에서 같은 아이템의 시세 */
export default async function WikiPage({ params }: { params: Params }) {
  const title = parseTitle((await params).title);
  if (!isValidWikiTitle(title)) notFound();

  return (
    <>
      <h1>{title}</h1>

      <Suspense
        fallback={
          <p className="card muted">
            위키에서 파밍 정보를 가져와 번역하는 중… (처음엔 몇 초 걸립니다)
          </p>
        }
      >
        <FarmingBlock title={title} />
      </Suspense>

      <section className="card">
        <h2>거래 시세</h2>
        <MarketSection title={title} />
      </section>
    </>
  );
}
