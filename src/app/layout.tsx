import type { Metadata } from "next";
import Link from "next/link";
import NavLinks from "@/components/NavLinks";
import CartBadge from "@/components/CartBadge";
import { CartProvider } from "@/components/CartProvider";
import "./globals.css";

export const metadata: Metadata = {
  title: "Tenno Compass — 워프레임 파밍·시세 가이드",
  description: "워프레임 아이템의 파밍 위치(위키 자동 번역)와 거래 시세를 한 화면에서 확인합니다.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko">
      <body>
        <CartProvider>
          <header className="site-header">
            <div className="container header-inner">
              <Link href="/" className="brand">
                Tenno Compass
              </Link>
              <nav>
                <NavLinks />
                <CartBadge />
              </nav>
            </div>
          </header>
          <main className="container">{children}</main>
          <footer className="container site-footer">
            <p>
              비공식 팬 프로젝트입니다. 시세는 warframe.market, 파밍 정보는 Warframe Wiki에서
              가져옵니다. Warframe은 Digital Extremes의 상표입니다.
            </p>
          </footer>
        </CartProvider>
      </body>
    </html>
  );
}
