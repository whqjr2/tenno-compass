import { NextResponse } from "next/server";
import { getWorldState } from "@/lib/worldstate";

export async function GET() {
  try {
    return NextResponse.json(await getWorldState());
  } catch (e) {
    const message = e instanceof Error ? e.message : "월드스테이트를 불러오지 못했습니다.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
