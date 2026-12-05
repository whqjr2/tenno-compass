import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import Link from "next/link";
import AddToCartButton from "@/components/AddToCartButton";
import ItemThumb from "@/components/ItemThumb";
import PriceBlock from "@/components/PriceBlock";
import { getItemBySlug } from "@/lib/market";
import { wikiTitleForItem } from "@/lib/match";
import { isValidSlug, parseStatus } from "@/lib/normalize";

type Params = Promise<{ slug: string }>;
type Search = Promise<{ rank?: string; status?: string }>;

/** 필터 링크. 기본값(최소 랭크, 게임 중)은 주소에서 생략한다 */
function itemHref(slug: string, rank: "min" | "max", status: "ingame" | "any"): string {
  const q = new URLSearchParams();
  if (rank === "max") q.set("rank", "max");
  if (status === "any") q.set("status", "any");
  const qs = q.toString();
  return `/item/${slug}${qs ? `?${qs}` : ""}`;
}

async function loadItem(slug: string) {
  if (!isValidSlug(slug)) return null;
  try {
    return await getItemBySlug(slug);
  } catch {
    return null;
  }
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const item = await loadItem((await params).slug);
  return { title: item ? `${item.nameKo} — Tenno Compass` : "Tenno Compass" };
}

export default async function ItemPage({ params, searchParams }: { params: Params; searchParams: Search }) {
  const { slug } = await params;
  const sp = await searchParams;
  const rankMode = sp.rank === "max" ? "max" : "min";
  const status = parseStatus(sp.status ?? null, "ingame"); // 기본: 게임 중인 판매자
  const item = await loadItem(slug);
  if (!item) notFound();

  return (
    <>
      <section className="item-head">
        <ItemThumb thumb={item.thumb} size={72} />
        <div>
          <h1>{item.nameKo}</h1>
          {item.nameKo !== item.nameEn && <p className="muted">{item.nameEn}</p>}
          <p className="tags">
            {item.reqMasteryRank !== null && <span className="tag">MR {item.reqMasteryRank}</span>}
            {item.ducats !== null && <span className="tag">두캇 {item.ducats}</span>}
            {item.vaulted && <span className="tag">볼트됨</span>}
            {item.maxRank !== null && item.maxRank > 0 && <span className="tag">최대 랭크 {item.maxRank}</span>}
          </p>
        </div>
        <AddToCartButton slug={item.slug} name={item.nameKo} />
      </section>

      <div className="tabs" role="tablist" aria-label="판매자 상태">
        <Link
          role="tab"
          aria-selected={status === "ingame"}
          className={status === "ingame" ? "tab active" : "tab"}
          href={itemHref(item.slug, rankMode, "ingame")}
          scroll={false}
        >
          게임 중
        </Link>
        <Link
          role="tab"
          aria-selected={status === "any"}
          className={status === "any" ? "tab active" : "tab"}
          href={itemHref(item.slug, rankMode, "any")}
          scroll={false}
        >
          온라인 전체
        </Link>
      </div>

      {item.maxRank !== null && item.maxRank > 0 && (
        <div className="tabs" role="tablist" aria-label="랭크 선택">
          <Link
            role="tab"
            aria-selected={rankMode === "min"}
            className={rankMode === "min" ? "tab active" : "tab"}
            href={itemHref(item.slug, "min", status)}
            scroll={false}
          >
            최소 (랭크 0)
          </Link>
          <Link
            role="tab"
            aria-selected={rankMode === "max"}
            className={rankMode === "max" ? "tab active" : "tab"}
            href={itemHref(item.slug, "max", status)}
            scroll={false}
          >
            최대 (랭크 {item.maxRank})
          </Link>
        </div>
      )}

      <Suspense key={`${rankMode}-${status}`} fallback={<p className="card muted">시세를 불러오는 중…</p>}>
        <PriceBlock slug={item.slug} maxRank={item.maxRank} rankMode={rankMode} status={status} />
      </Suspense>

      <section className="card">
        <h2>파밍 위치</h2>
        <p>
          <Link className="button primary" href={`/wiki/${encodeURIComponent(wikiTitleForItem(item))}`}>
            위키에서 파밍 정보 보기 (한국어 번역)
          </Link>
        </p>
      </section>
    </>
  );
}
