import { NextResponse } from "next/server";
import { getPriceSummary } from "@/lib/market";
import { isValidSlug, parseRank, parseStatus } from "@/lib/normalize";

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const slug = params.get("slug") ?? "";
  const rank = parseRank(params.get("rank"));
  const status = parseStatus(params.get("status")); // 없으면 any (이전과 같은 동작)
  if (!isValidSlug(slug)) {
    return NextResponse.json({ error: "잘못된 slug 입니다." }, { status: 400 });
  }

  try {
    return NextResponse.json(await getPriceSummary(slug, rank, status));
  } catch (e) {
    const message = e instanceof Error ? e.message : "시세를 불러오지 못했습니다.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
