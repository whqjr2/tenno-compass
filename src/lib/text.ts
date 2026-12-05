/**
 * 위키 HTML 을 사람이 읽을 수 있는 텍스트로 바꾸고, 파밍과 관련된 섹션만 고른다.
 * 외부 라이브러리 없이 동작하도록 정규식으로 처리한다.
 */

const NAMED_ENTITIES: Record<string, string> = {
  nbsp: " ",
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  ndash: "–",
  mdash: "—",
  hellip: "…",
  times: "×",
};

/** 한 번만 훑으며 변환하므로 `&amp;lt;` 같은 문자열이 두 번 해석되지 않는다. */
export function decodeEntities(input: string): string {
  return input.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, g: string) => {
    if (g[0] === "#") {
      const code =
        g[1].toLowerCase() === "x" ? parseInt(g.slice(2), 16) : parseInt(g.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : match;
    }
    return NAMED_ENTITIES[g.toLowerCase()] ?? match;
  });
}

export function htmlToText(html: string): string {
  const stripped = html
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    // HTML 에서 태그 사이 줄바꿈은 의미가 없으므로 먼저 공백으로 합친다. (그래야 아래에서 만든 줄바꿈만 남는다)
    .replace(/\s+/g, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(td|th)>/gi, " | ")
    .replace(/<\/tr>/gi, "\n")
    .replace(/<\/(p|div|h[1-6]|ul|ol|table|caption)>/gi, "\n")
    .replace(/<li\b[^>]*>/gi, "- ")
    .replace(/<\/li>/gi, "\n")
    .replace(/<[^>]+>/g, "");

  return decodeEntities(stripped)
    .replace(/[ \t ]+/g, " ")
    .split("\n")
    .map((line) => line.trim().replace(/\s*\|$/, ""))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export interface TextTable {
  header: string[];
  rows: string[][];
}

export interface TextSection {
  heading: string;
  text: string;
  /** 본문에서 분리한 표. 번역 모델을 거치지 않고 열 구조를 그대로 유지한다. */
  tables: TextTable[];
}

const MAX_TABLE_ROWS = 25;
const MAX_TABLE_COLS = 8;
const MAX_CELL_LENGTH = 80;

const cellText = (html: string) =>
  htmlToText(html).replace(/\s*\n\s*/g, " ").replace(/\s*\|\s*$/, "").trim().slice(0, MAX_CELL_LENGTH);

/** HTML 조각에서 표(열이 2개 이상)를 뽑고, 표를 뺀 나머지 HTML 을 돌려준다. */
export function extractTables(html: string): { rest: string; tables: TextTable[] } {
  const tables: TextTable[] = [];
  const rest = html.replace(/<table\b[\s\S]*?<\/table>/gi, (tableHtml) => {
    const rows = [...tableHtml.matchAll(/<tr\b[\s\S]*?<\/tr>/gi)]
      .map((tr) =>
        [...tr[0].matchAll(/<t[hd]\b[^>]*>([\s\S]*?)<\/t[hd]>/gi)]
          .slice(0, MAX_TABLE_COLS)
          .map((c) => cellText(c[1])),
      )
      .filter((cells) => cells.some((c) => c));
    const width = Math.max(0, ...rows.map((r) => r.length));
    if (rows.length >= 1 && width >= 2) {
      const pad = (r: string[]) => [...r, ...Array<string>(width - r.length).fill("")];
      const padded = rows.map(pad);
      // 행이 하나뿐이면 머리글 없는 표로 본다.
      const [header, ...body] =
        padded.length === 1 ? [Array<string>(width).fill(""), padded[0]] : padded;
      tables.push({ header, rows: body.slice(0, MAX_TABLE_ROWS) });
    }
    return "\n";
  });
  return { rest, tables };
}

const LEAD_HEADING = "Overview";

export function splitSections(html: string): TextSection[] {
  const cleaned = html
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, "")
    .replace(/<span class="mw-editsection">[\s\S]*?<\/span><\/span>/gi, "")
    .replace(/<sup\b[^>]*class="[^"]*reference[^"]*"[\s\S]*?<\/sup>/gi, "");

  const sections: TextSection[] = [];
  const push = (heading: string, chunk: string) => {
    const { rest, tables } = extractTables(chunk);
    const text = htmlToText(rest);
    if (text || tables.length > 0) sections.push({ heading, text, tables });
  };

  const headingRe = /<h([2-4])\b[^>]*>([\s\S]*?)<\/h\1>/gi;
  let heading = LEAD_HEADING;
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = headingRe.exec(cleaned))) {
    push(heading, cleaned.slice(last, match.index));
    heading = htmlToText(match[2]) || "(제목 없음)";
    last = match.index + match[0].length;
  }
  push(heading, cleaned.slice(last));
  return sections;
}

const FARMING_HEADING =
  /acqui|drop|location|source|farm|obtain|where|manufactur|blueprint|component|reward|vendor/i;

export function truncateAtLine(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const lastBreak = cut.lastIndexOf("\n");
  return `${(lastBreak > max / 2 ? cut.slice(0, lastBreak) : cut).trimEnd()}\n…`;
}

/** 파밍 관련 제목을 가진 섹션만 고르고, 번역 비용을 위해 길이를 제한한다. */
export function pickFarmingSections(
  sections: TextSection[],
  perSection = 1800,
  total = 5500,
): TextSection[] {
  let picked = sections.filter((s) => FARMING_HEADING.test(s.heading));
  if (picked.length === 0) picked = sections.slice(0, 1);
  // 획득 방법(Acquisition) 섹션을 맨 앞에 두고, 드롭 표가 잘리지 않도록 더 넉넉하게 담는다.
  const isAcq = (s: TextSection) => /^acqui/i.test(s.heading);
  picked = [...picked.filter(isAcq), ...picked.filter((s) => !isAcq(s))];

  const result: TextSection[] = [];
  let used = 0;
  for (const s of picked) {
    if (used >= total) break;
    const limit = isAcq(s) ? perSection * 2 : perSection;
    const text = truncateAtLine(s.text, Math.min(limit, total - used));
    result.push({ heading: s.heading, text, tables: s.tables });
    used += text.length;
  }
  return result;
}
