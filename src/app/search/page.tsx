import Link from "next/link";
import ItemThumb from "@/components/ItemThumb";
import SearchBox, { parseTab } from "@/components/SearchBox";
import { lookup } from "@/lib/lookup";
import { getItems } from "@/lib/market";
import { searchItems } from "@/lib/search";
import type { LookupResponse, MarketItem } from "@/types";

export const metadata = { title: "검색 — Tenno Compass" };

export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; tab?: string }>;
}) {
  const sp = await searchParams;
  const tab = parseTab(sp.tab);
  const query = (sp.q ?? "").trim().slice(0, 80);

  let wiki: LookupResponse | null = null;
  let market: MarketItem[] | null = null;
  let error: string | null = null;

  if (query) {
    try {
      if (tab === "wiki") wiki = await lookup(query);
      else market = searchItems(await getItems(), query, 30);
    } catch (e) {
      error = e instanceof Error ? e.message : "검색에 실패했습니다.";
    }
  }

  return (
    <>
      <SearchBox tab={tab} query={query} />

      {error && <p className="error">{error}</p>}
      {!query && <p className="muted">검색어를 입력해 주세요.</p>}

      {wiki && (
        <>
          {wiki.note && <p className="notice">{wiki.note}</p>}
          {wiki.searchedAs.length > 0 && (
            <p className="muted small">위키에서는 “{wiki.searchedAs.join(", ")}”(으)로 찾았습니다.</p>
          )}
          {!wiki.note && wiki.results.length === 0 && (
            <p className="muted">
              “{query}”에 해당하는 워프레임·무기 문서가 없습니다. 프라임 버전이나 거래 아이템은{" "}
              <Link href={`/search?tab=market&q=${encodeURIComponent(query)}`}>
                거래 아이템 탭
              </Link>
              에서 찾아 보세요.
            </p>
          )}
          <ul className="result-list">
            {wiki.results.map((r) => (
              <li key={r.title}>
                <Link href={`/wiki/${encodeURIComponent(r.title)}`} className="result-row">
                  <span className="result-name">
                    <strong>{r.titleKo ?? r.title}</strong>
                    {r.titleKo && <span className="muted small">{r.title}</span>}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}

      {market && (
        <>
          {market.length === 0 && (
            <p className="muted">
              “{query}”에 해당하는 거래 아이템이 없습니다. 거래가 안 되는 아이템이라면{" "}
              <Link href={`/search?tab=wiki&q=${encodeURIComponent(query)}`}>
                워프레임·무기 탭
              </Link>
              에서 파밍 위치를 찾아 보세요.
            </p>
          )}
          <ul className="result-list">
            {market.map((item) => (
              <li key={item.slug}>
                <Link href={`/item/${item.slug}`} className="result-row">
                  <ItemThumb thumb={item.thumb} />
                  <span className="result-name">
                    <strong>{item.nameKo}</strong>
                    {item.nameKo !== item.nameEn && (
                      <span className="muted small">{item.nameEn}</span>
                    )}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
