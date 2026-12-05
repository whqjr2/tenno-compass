"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

export interface CartEntry {
  slug: string;
  name: string;
  qty: number;
}

interface CartApi {
  entries: CartEntry[];
  /** localStorage 에서 불러오기를 마쳤는지 (서버·클라이언트 첫 렌더 불일치 방지용) */
  ready: boolean;
  add: (item: { slug: string; name: string }) => void;
  setQty: (slug: string, qty: number) => void;
  remove: (slug: string) => void;
  clear: () => void;
}

const STORAGE_KEY = "tenno-compass-cart-v1";
const MAX_QTY = 99;

const CartContext = createContext<CartApi | null>(null);

function parseStored(raw: string | null): CartEntry[] {
  if (!raw) return [];
  try {
    const data: unknown = JSON.parse(raw);
    if (!Array.isArray(data)) return [];
    return data.flatMap((e): CartEntry[] => {
      if (typeof e !== "object" || e === null) return [];
      const { slug, name, qty } = e as Partial<CartEntry>;
      if (typeof slug !== "string" || typeof name !== "string") return [];
      const n = typeof qty === "number" && qty >= 1 ? Math.min(Math.floor(qty), MAX_QTY) : 1;
      return [{ slug, name, qty: n }];
    });
  } catch {
    return [];
  }
}

export function CartProvider({ children }: { children: React.ReactNode }) {
  const [entries, setEntries] = useState<CartEntry[]>([]);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    try {
      setEntries(parseStored(window.localStorage.getItem(STORAGE_KEY)));
    } catch {
      // 저장소 접근이 막힌 환경에서는 빈 장바구니로 시작한다.
    }
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
    } catch {
      // 저장 실패는 무시한다. (화면 상태는 유지됨)
    }
  }, [entries, ready]);

  const add = useCallback((item: { slug: string; name: string }) => {
    setEntries((prev) => {
      const found = prev.find((e) => e.slug === item.slug);
      if (found) {
        return prev.map((e) =>
          e.slug === item.slug ? { ...e, qty: Math.min(e.qty + 1, MAX_QTY) } : e,
        );
      }
      return [...prev, { slug: item.slug, name: item.name, qty: 1 }];
    });
  }, []);

  const setQty = useCallback((slug: string, qty: number) => {
    const n = Math.min(Math.max(Math.floor(qty) || 1, 1), MAX_QTY);
    setEntries((prev) => prev.map((e) => (e.slug === slug ? { ...e, qty: n } : e)));
  }, []);

  const remove = useCallback((slug: string) => {
    setEntries((prev) => prev.filter((e) => e.slug !== slug));
  }, []);

  const clear = useCallback(() => setEntries([]), []);

  const value = useMemo(
    () => ({ entries, ready, add, setQty, remove, clear }),
    [entries, ready, add, setQty, remove, clear],
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart(): CartApi {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error("useCart 는 CartProvider 안에서만 사용할 수 있습니다.");
  return ctx;
}
