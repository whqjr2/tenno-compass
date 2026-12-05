"use client";

import { useState } from "react";
import { MARKET_ASSET_BASE } from "@/lib/constants";

/** 이미지 주소가 맞지 않거나 로딩에 실패하면 조용히 숨긴다. */
export default function ItemThumb({ thumb, size = 48 }: { thumb: string | null; size?: number }) {
  const [failed, setFailed] = useState(false);
  if (!thumb || failed) return <span className="thumb placeholder" style={{ width: size, height: size }} />;

  const src = /^https?:\/\//.test(thumb) ? thumb : `${MARKET_ASSET_BASE}${thumb.replace(/^\/+/, "")}`;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      className="thumb"
      src={src}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      onError={() => setFailed(true)}
    />
  );
}
