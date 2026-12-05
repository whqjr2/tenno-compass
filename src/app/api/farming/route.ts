import { NextResponse } from "next/server";
import { getFarmingInfo } from "@/lib/farming";
import { isValidWikiTitle } from "@/lib/wiki";

export async function GET(request: Request) {
  const title = new URL(request.url).searchParams.get("title") ?? "";
  if (!isValidWikiTitle(title)) {
    return NextResponse.json({ error: "잘못된 문서 제목입니다." }, { status: 400 });
  }

  try {
    return NextResponse.json(await getFarmingInfo(title));
  } catch (e) {
    const status = (e as { code?: string }).code === "missing" ? 404 : 502;
    const message = e instanceof Error ? e.message : "파밍 정보를 불러오지 못했습니다.";
    return NextResponse.json({ error: message }, { status });
  }
}
