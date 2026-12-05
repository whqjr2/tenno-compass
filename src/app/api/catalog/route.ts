import { NextResponse } from "next/server";
import { getItems } from "@/lib/market";
import type { CatalogItem } from "@/lib/relic";

/** 성유물 보상으로 나오는 프라임 부품·세트 목록 (화면 인식 결과를 맞춰 보는 데 쓴다) */
export async function GET() {
  try {
    const items: CatalogItem[] = (await getItems())
      .filter((i) => /\bPrime\b/i.test(i.nameEn) || /^Forma\b/i.test(i.nameEn))
      .map((i) => ({
        slug: i.slug,
        nameKo: i.nameKo,
        nameEn: i.nameEn,
        ducats: i.ducats,
        thumb: i.thumb,
      }));
    return NextResponse.json(
      { items },
      { headers: { "Cache-Control": "public, max-age=3600" } },
    );
  } catch (e) {
    const message = e instanceof Error ? e.message : "아이템 목록을 불러오지 못했습니다.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
