"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/", label: "검색" },
  { href: "/field", label: "필드 상태" },
  { href: "/fissures", label: "균열·급습" },
  { href: "/market", label: "판매 추천" },
  { href: "/prime", label: "프라임 현황" },
  { href: "/relics", label: "성유물 스캔" },
  { href: "/todo", label: "할 일" },
];

/** 현재 보고 있는 메뉴를 강조한다. (검색은 아이템·위키 상세 페이지에서도 켜 둔다) */
function isActive(href: string, path: string): boolean {
  if (href === "/") return path === "/" || path.startsWith("/search") || path.startsWith("/item") || path.startsWith("/wiki");
  return path === href || path.startsWith(`${href}/`);
}

export default function NavLinks() {
  const path = usePathname() ?? "/";
  return (
    <>
      {LINKS.map((l) => (
        <Link
          key={l.href}
          href={l.href}
          className={isActive(l.href, path) ? "nav-link active" : "nav-link"}
          aria-current={isActive(l.href, path) ? "page" : undefined}
        >
          {l.label}
        </Link>
      ))}
    </>
  );
}
