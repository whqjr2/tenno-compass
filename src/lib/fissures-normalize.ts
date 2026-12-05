import type { Fissure, SteelIncursion } from "../types";

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** 공식 월드스테이트의 { $date: { $numberLong: "ms" } } 를 밀리초로 */
export function dateMs(v: unknown): number | null {
  if (!isObj(v) || !isObj(v.$date)) return null;
  const n = Number(v.$date.$numberLong);
  return Number.isFinite(n) ? n : null;
}

const TIERS: Record<string, [string, number]> = {
  VoidT1: ["리스", 1],
  VoidT2: ["메소", 2],
  VoidT3: ["네오", 3],
  VoidT4: ["엑시", 4],
  VoidT5: ["레퀴엠", 5],
  VoidT6: ["옴니아", 6],
};

function titleCase(s: string): string {
  return s.toLowerCase().replace(/(^|\s)(\S)/g, (_, a: string, b: string) => a + b.toUpperCase());
}

function placeOf(regions: unknown, nodeId: string, dict: Record<string, string>) {
  const node = isObj(regions) ? regions[nodeId] : null;
  if (!isObj(node)) return null;
  return {
    node,
    name: dict[str(node.name) ?? ""] ?? nodeId,
    system: dict[str(node.systemName) ?? ""] ?? "",
    mission: dict[str(node.missionName) ?? ""],
  };
}

/** 균열 목록. 일반 균열(ActiveMissions)과 레일잭 보이드 스톰(VoidStorms)을 합친다. */
export function normalizeFissures(
  world: unknown,
  regions: unknown,
  dict: Record<string, string>,
  now: number,
): Fissure[] {
  if (!isObj(world)) return [];
  const out: Fissure[] = [];
  const push = (raw: unknown, tierKey: unknown, railjack: boolean) => {
    if (!isObj(raw)) return;
    const tier = TIERS[str(tierKey) ?? ""];
    const nodeId = str(raw.Node);
    if (!tier || !nodeId) return;
    const expiry = dateMs(raw.Expiry);
    if (expiry !== null && expiry <= now) return;
    const place = placeOf(regions, nodeId, dict);
    const mission = place?.mission ?? ""; // 노드의 임무 종류 (레일잭 노드도 이쪽이 정확함)
    out.push({
      node: place?.name ?? nodeId,
      system: place?.system ?? "",
      mission: mission ? titleCase(mission) : "",
      tier: tier[0],
      tierRank: tier[1],
      steelPath: raw.Hard === true,
      railjack,
      expiry,
    });
  };
  if (Array.isArray(world.ActiveMissions)) for (const m of world.ActiveMissions) isObj(m) && push(m, m.Modifier, false);
  if (Array.isArray(world.VoidStorms)) for (const m of world.VoidStorms) isObj(m) && push(m, m.ActiveMissionTier, true);
  return out.sort(
    (a, b) =>
      Number(a.railjack) - Number(b.railjack) ||
      Number(a.steelPath) - Number(b.steelPath) ||
      a.tierRank - b.tierRank ||
      (a.expiry ?? 0) - (b.expiry ?? 0),
  );
}

/**
 * 오늘의 강철의 길 급습. 입력은 browse.wf 의 sp-incursions.txt:
 *   "유닉스초(UTC 자정);노드,노드,..." 가 하루에 한 줄.
 */
export function normalizeIncursions(
  text: unknown,
  regions: unknown,
  factions: unknown,
  dict: Record<string, string>,
  now: number,
): { expiry: number; items: SteelIncursion[] } | null {
  if (typeof text !== "string") return null;
  const day = Math.trunc(now / 86_400_000) * 86_400;
  let nodes: string[] | null = null;
  for (const line of text.split("\n")) {
    const [ts, list] = line.trim().split(";");
    if (Number(ts) === day && list) {
      nodes = list.split(",").filter(Boolean);
      break;
    }
  }
  if (!nodes) return null;
  const items: SteelIncursion[] = [];
  for (const id of nodes) {
    const p = placeOf(regions, id, dict);
    if (!p || !p.mission) continue;
    const lo = num(p.node.minEnemyLevel);
    const hi = num(p.node.maxEnemyLevel);
    const fac = isObj(factions) && isObj(factions[str(p.node.faction) ?? ""]) ? (factions[str(p.node.faction) as string] as Record<string, unknown>) : null;
    // 자리만(systemIndex 21)은 진영 표시를 하지 않는다. (browse.wf 와 동일)
    const faction = p.node.systemIndex === 21 ? null : (dict[str(fac?.name) ?? ""] ?? null);
    items.push({
      mission: titleCase(p.mission),
      faction,
      levels: lo !== null && hi !== null ? [100 + lo, 100 + hi] : null,
      node: p.name,
      system: p.system,
    });
  }
  return items.length > 0 ? { expiry: (day + 86_400) * 1000, items } : null;
}
