import type { BountyBoard } from "../types";
import { fetchJson, getStaticData } from "./static-data";
import { normalizeBrowsewfBounties } from "./worldstate-normalize";

// 커뮤니티(browse.wf)가 운영하는 비공식 데이터. 게임이 목록을 주지 않는 지역의 현상금을 시드로 계산해 준다.
const ORACLE = "https://oracle.browse.wf/bounty-cycle";

/** 자리만·해부의 성역·홀바니아의 현상금. 실패하면 던진다(호출하는 쪽에서 무시). */
export async function getBrowsewfBoards(): Promise<BountyBoard[]> {
  const [cycle, st] = await Promise.all([fetchJson(ORACLE, { revalidate: 20 }), getStaticData()]);
  return normalizeBrowsewfBounties(cycle, st.regions, st.challenges, st.dict);
}
