/**
 * 프라임 금고(Prime Vault) 목록. 위키의 Prime Vault 문서 첫 표(영구 해제 표 제외)를 읽는다.
 * warframe.market 은 프라임 세트의 금고 여부를 주지 않기 때문에 위키 표로 판단한다. (순수 함수 — 네트워크 없음)
 *
 * 표의 "Current Status" 칸: ☑ = 지금 프라임 리서전스(한정 판매)로 살 수 있음, 그 밖의 표시 = 지금 못 얻음.
 * 두 번째 표(Permanent Unvaulting)는 금고에서 영구히 빠진 프라임이라 지금도 릴릭으로 얻을 수 있다.
 */
/** permanent: 영구 해제(2021 업데이트 29.10) — 금고에서 완전히 빠져 지금도 릴릭을 얻을 수 있다. (위키: 레일잭 등에서 릴릭 획득) */
export type VaultStatus = "vaulted" | "resurgence" | "permanent";

const decode = (s: string) =>
  s
    .replace(/&amp;/g, "&")
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCharCode(Number(n)));

const text = (html: string) => decode(html.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();

/** 영어 아이템 이름을 비교용 키로 바꾼다. ("Frost Prime Set" → "frost prime") */
export function primeKey(name: string): string {
  return name
    .replace(/\s+set$/i, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function rows(table: string): string[][] {
  const out: string[][] = [];
  for (const row of table.match(/<tr[\s\S]*?<\/tr>/g) ?? []) {
    if (/<th/i.test(row)) continue;
    const cells = (row.match(/<td[\s\S]*?<\/td>/g) ?? []).map(text);
    if (cells.length >= 4 && /prime/i.test(cells[0])) out.push(cells);
  }
  return out;
}

/** 위키 HTML 에서 금고 목록을 읽는다. 표를 못 찾으면 빈 Map (호출하는 쪽이 실패로 다룬다). */
export function parseVault(html: string): Map<string, VaultStatus> {
  const out = new Map<string, VaultStatus>();
  const tables = html.match(/<table[\s\S]*?<\/table>/g) ?? [];
  const head = (t: string) => text(t.slice(0, 4000));
  const main = tables.find((t) => /Initial Vaulting/i.test(head(t)) && !/Permanent Unvaulting/i.test(head(t)));
  const permanent = tables.find((t) => /Permanent Unvaulting/i.test(head(t)));
  if (!main) return out;
  for (const cells of rows(main)) {
    out.set(primeKey(cells[0]), cells[cells.length - 1].includes("☑") ? "resurgence" : "vaulted");
  }
  if (permanent) {
    for (const cells of rows(permanent)) out.set(primeKey(cells[0]), "permanent");
  }
  return out;
}
