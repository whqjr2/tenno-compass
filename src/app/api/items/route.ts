import { NextResponse } from "next/server";
import { getItems } from "@/lib/market";
import { matchMarketItems } from "@/lib/match";
import { isValidWikiTitle } from "@/lib/wiki";

/** 위키 문서 제목에 해당하는 마켓 거래 아이템 목록 */
export async function GET(request: Request) {
  const title = new URL(request.url).searchParams.get("title") ?? "";
  if (!isValidWikiTitle(title)) {
    return NextResponse.json({ error: "잘못된 문서 제목입니다." }, { status: 400 });
  }

  try {
    return NextResponse.json({ items: matchMarketItems(await getItems(), title) });
  } catch (e) {
    const message = e instanceof Error ? e.message : "아이템 목록을 불러오지 못했습니다.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
