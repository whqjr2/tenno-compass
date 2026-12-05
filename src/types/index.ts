/** warframe.market 아이템 중 이 서비스에서 쓰는 필드만 추린 형태 */
export interface MarketItem {
  slug: string;
  nameKo: string;
  nameEn: string;
  tags: string[];
  thumb: string | null;
  wikiLink: string | null;
  ducats: number | null;
  tradable: boolean | null;
  vaulted: boolean | null;
  reqMasteryRank: number | null;
  /** 모드의 풀랭크 (모드가 아니면 null) */
  maxRank: number | null;
}

export interface MarketOrder {
  platinum: number;
  quantity: number;
  rank: number | null;
  seller: string | null;
  status: string | null;
}

export interface PriceSummary {
  slug: string;
  /** 모드일 때 조회한 랭크. 랭크를 가리지 않았으면 null */
  rank: number | null;
  /** 어떤 판매자만 보았는지. ingame 이면 게임 중인 유저의 주문만 */
  status: "ingame" | "any";
  /** 상태 필터 때문에 숨긴 주문 수 (판매·구매 합계) */
  hidden: number;
  lowestSell: number | null;
  highestBuy: number | null;
  sell: MarketOrder[];
  buy: MarketOrder[];
  fetchedAt: string;
}

/** 위키 검색 결과 한 건. tradable 은 같은 이름의 마켓 거래 아이템이 있는지 여부 */
export interface LookupResult {
  title: string;
  /** 한국어 이름 (마켓의 한글 이름 또는 자동 번역). 없으면 null */
  titleKo: string | null;
  description: string;
  /** null: 마켓 목록을 못 불러와 알 수 없음 */
  tradable: boolean | null;
}

export interface LookupResponse {
  results: LookupResult[];
  /** 입력과 다른 검색어로 위키를 검색했을 때(한글 → 영어) 실제로 쓴 검색어 */
  searchedAs: string[];
  note: string | null;
}

/** 위키의 드롭·획득 표. 열 구조를 그대로 유지하고, Ko 배열은 같은 위치의 한국어 (없으면 null) */
export interface FarmingTable {
  header: string[];
  headerKo: (string | null)[];
  rows: string[][];
  rowsKo: (string | null)[][];
}

export interface FarmingSection {
  /** 위키 원문 제목 */
  heading: string;
  /** 번역된 제목 (번역하지 못했으면 null) */
  headingKo: string | null;
  original: string;
  translated: string | null;
  tables: FarmingTable[];
}

export interface FarmingResult {
  title: string;
  url: string;
  sections: FarmingSection[];
  translated: boolean;
  /** 번역을 못 했을 때 사용자에게 보여 줄 안내 */
  note: string | null;
}

/** 필드(시터스·포르투나·데이모스)의 낮밤/온도 주기 */
export interface Cycle {
  /** 영어 상태값 (day, night, warm, cold, fass, vome 등) */
  key: string;
  /** 화면에 보일 한국어 */
  label: string;
  /** 다음 상태 (알 수 없으면 null) */
  nextLabel: string | null;
  /** 현재 상태가 끝나는 시각 (ms), 모르면 null */
  expiry: number | null;
}

export interface BountyJob {
  type: string;
  levels: [number, number] | null;
  minMr: number | null;
  rewards: string[];
  /** 완료 시 평판 합계 (모르면 null) */
  standing: number | null;
  /** 목표 설명 (browse.wf 계산 데이터에서 온 현상금에만 있음) */
  objective?: string;
  /** 1999 현상금의 동료 이름 */
  ally?: string;
}

export type FieldArea = "cetus" | "vallis" | "cambion" | "zariman" | "sanctum" | "hollvania";

export interface BountyBoard {
  area: FieldArea;
  expiry: number | null;
  jobs: BountyJob[];
  /** 데이터 출처 표시 (공식 월드스테이트가 아닌 경우) */
  source?: "browsewf";
}

export interface Fissure {
  /** 노드 이름 (예: 녹색 산책로) */
  node: string;
  system: string;
  mission: string;
  /** 리스·메소·네오·엑시·레퀴엠·옴니아 */
  tier: string;
  /** 1(리스)~6(옴니아). 정렬용 */
  tierRank: number;
  /** 강철의 길 균열 */
  steelPath: boolean;
  /** 레일잭 보이드 스톰 */
  railjack: boolean;
  expiry: number | null;
}

export interface SteelIncursion {
  mission: string;
  faction: string | null;
  levels: [number, number] | null;
  node: string;
  system: string;
}

export interface WorldState {
  fetchedAt: number;
  cetus: Cycle | null;
  vallis: Cycle | null;
  cambion: Cycle | null;
  zariman: Cycle | null;
  bounties: BountyBoard[];
  /** 보이드 균열 (공식 월드스테이트) */
  fissures: Fissure[];
  /** 오늘의 강철의 길 급습 (browse.wf 데이터). 못 구하면 null */
  incursions: { expiry: number; items: SteelIncursion[] } | null;
  /** 어느 필드에도 연결하지 못한 현상금 조합 이름 (이름이 달라 못 찾았을 때 확인용) */
  otherSyndicates: string[];
  /** API 가 내려 준 모든 조합과 현상금 개수 (점검용) */
  syndicates: { name: string; jobs: number; area: FieldArea | null }[];
  /** 불러오지 못한 항목 안내 */
  errors: string[];
}
