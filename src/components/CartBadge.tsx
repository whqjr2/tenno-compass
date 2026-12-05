"use client";

import Link from "next/link";
import { useCart } from "./CartProvider";

export default function CartBadge() {
  const { entries, ready } = useCart();
  const count = ready ? entries.reduce((sum, e) => sum + e.qty, 0) : 0;

  return (
    <Link href="/planner" className="nav-link">
      파밍 플래너
      {count > 0 && <span className="badge">{count}</span>}
    </Link>
  );
}
