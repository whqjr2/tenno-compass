"use client";

import type { SellerStatus } from "@/lib/normalize";

/** 판매자 상태 필터. 게임 중인 유저만 / 온라인(게임 중 + 온라인) 전체 */
export default function StatusFilter({
  value,
  onChange,
}: {
  value: SellerStatus;
  onChange: (status: SellerStatus) => void;
}) {
  const opts: { id: SellerStatus; label: string }[] = [
    { id: "ingame", label: "게임 중" },
    { id: "any", label: "온라인 전체" },
  ];
  return (
    <div className="tabs" role="tablist" aria-label="판매자 상태">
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
