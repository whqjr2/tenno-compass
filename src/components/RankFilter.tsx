"use client";

export type RankMode = "min" | "max";

/** 모드의 랭크 필터. 최소(랭크 0) / 최대(풀랭크) 중 하나를 고른다. */
export default function RankFilter({
  value,
  onChange,
  maxRank,
}: {
  value: RankMode;
  onChange: (mode: RankMode) => void;
  /** 알고 있으면 버튼에 풀랭크 숫자를 보여 준다 */
  maxRank?: number | null;
}) {
  const opts: { id: RankMode; label: string }[] = [
    { id: "min", label: "최소 (랭크 0)" },
    { id: "max", label: maxRank ? `최대 (랭크 ${maxRank})` : "최대 (풀랭크)" },
  ];
  return (
    <div className="tabs" role="tablist" aria-label="랭크 선택">
      {opts.map((o) => (
        <button
          key={o.id}
          type="button"
          role="tab"
          aria-selected={value === o.id}
          className={value === o.id ? "tab active" : "tab"}
          onClick={() => onChange(o.id)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
