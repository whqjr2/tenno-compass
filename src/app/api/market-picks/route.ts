import { NextResponse } from "next/server";
import { getItems } from "@/lib/market";
import { getPicksState, type PickKind } from "@/lib/market-picks";
import { obtainableSlugs } from "@/lib/prime";
import { getVault } from "@/lib/vault-data";

export const dynamic = "force-dynamic";

/**
 * 판매 추천 결과(또는 계산 진행률). ?kind=prime(기본) | mod. 화면이 몇 초마다 다시 부른다.
 * ?obtainable=1 이면 지금 릴릭으로 얻을 수 있는(금고 밖) 프라임 세트만 고른다. (프라임 세트에만 적용)
 */
export async function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  const kind: PickKind = params.get("kind") === "mod" ? "mod" : "prime";
  let keep: ((p: { slug: string }) => boolean) | undefined;
  let filterFailed = false;
  if (kind === "prime" && params.get("obtainable") === "1") {
    try {
      const [items, vault] = await Promise.all([getItems(), getVault()]);
      const open = obtainableSlugs(items, vault);
      keep = (p) => open.has(p.slug);
    } catch {
      filterFailed = true; // 금고 목록을 못 받으면 필터 없이 보여 주고, 화면에 알린다.
    }
  }
  return NextResponse.json({ ...getPicksState(kind, keep), filterFailed }, { headers: { "Cache-Control": "no-store" } });
}
