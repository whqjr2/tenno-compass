import { NextResponse } from "next/server";
import { lookup } from "@/lib/lookup";

export async function GET(request: Request) {
  const q = new URL(request.url).searchParams.get("q") ?? "";
  if (q.length > 80) return NextResponse.json({ error: "검색어가 너무 깁니다." }, { status: 400 });

  try {
    return NextResponse.json(await lookup(q));
  } catch (e) {
    const message = e instanceof Error ? e.message : "위키 검색에 실패했습니다.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
