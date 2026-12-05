import Link from "next/link";

export type SearchTab = "wiki" | "market";

export function parseTab(value: string | undefined): SearchTab {
  return value === "market" ? "market" : "wiki";
}

const TABS: { id: SearchTab; label: string; placeholder: string; hint: string }[] = [
  {
    id: "wiki",
    label: "워프레임·무기 (파밍 위치)",
    placeholder: "예: 라이노, 소마, Excalibur",
    hint: "프라임이 아닌 워프레임·무기·모드를 위키에서 찾아 파밍 위치를 한국어로 보여 줍니다.",
  },
  {
    id: "market",
    label: "거래 아이템 (시세)",
    placeholder: "예: 라이노 프라임 세트, 볼트, Primed Continuity",
    hint: "warframe.market에서 거래되는 아이템을 찾아 시세를 보여 줍니다.",
  },
];

/** 위키 / 마켓 탭이 있는 검색창 */
export default function SearchBox({
  tab,
  query = "",
  autoFocus = false,
}: {
  tab: SearchTab;
  query?: string;
  autoFocus?: boolean;
}) {
  const current = TABS.find((t) => t.id === tab) ?? TABS[0];
  return (
    <div className="search-box">
      <nav className="tabs" aria-label="검색 종류">
        {TABS.map((t) => (
          <Link
            key={t.id}
            href={query ? `/search?tab=${t.id}&q=${encodeURIComponent(query)}` : `/?tab=${t.id}`}
            className={t.id === tab ? "tab active" : "tab"}
            aria-current={t.id === tab ? "page" : undefined}
          >
            {t.label}
          </Link>
        ))}
      </nav>
      <form action="/search" method="get" className="search-form">
        <input type="hidden" name="tab" value={tab} />
        <input
          type="search"
          name="q"
          defaultValue={query}
          placeholder={current.placeholder}
          aria-label={current.label}
          maxLength={80}
          autoFocus={autoFocus}
        />
        <button type="submit" className="button primary">
          검색
        </button>
      </form>
      <p className="muted small">{current.hint}</p>
    </div>
  );
}
