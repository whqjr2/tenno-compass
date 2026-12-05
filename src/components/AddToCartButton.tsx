"use client";

import { useState } from "react";
import { useCart } from "./CartProvider";

export default function AddToCartButton({ slug, name }: { slug: string; name: string }) {
  const { add, entries } = useCart();
  const [justAdded, setJustAdded] = useState(false);
  const inCart = entries.find((e) => e.slug === slug)?.qty ?? 0;

  return (
    <button
      type="button"
      className="button primary"
      onClick={() => {
        add({ slug, name });
        setJustAdded(true);
        window.setTimeout(() => setJustAdded(false), 1500);
      }}
    >
      {justAdded ? "담았습니다" : inCart > 0 ? `플래너에 추가 (현재 ${inCart}개)` : "플래너에 담기"}
    </button>
  );
}
