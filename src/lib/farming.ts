import { createHash } from "node:crypto";
import { unstable_cache } from "next/cache";
import type { FarmingResult, FarmingSection, FarmingTable } from "../types";
import { pickFarmingSections, splitSections, type TextSection } from "./text";
import { TranslateUnavailable, translateCellsToKorean, translateToKorean } from "./translate";
import { fetchWikiPage, wikiPageUrl } from "./wiki";

const DAY = 60 * 60 * 24;

/** 위키에서 파밍 관련 섹션만 뽑아 3일간 캐시한다. (문서가 없으면 오류를 던져 캐시하지 않는다) */
const getWikiSections = unstable_cache(
  async (title: string): Promise<{ title: string; sections: TextSection[] }> => {
    const page = await fetchWikiPage(title);
    return { title: page.title, sections: pickFarmingSections(splitSections(page.html)) };
  },
  ["wiki-sections-v2"],
  { revalidate: DAY * 3 },
);

/** 번역 성공분만 30일 캐시한다. (실패는 던져서 캐시되지 않게 한다) */
async function translateCached(texts: string[]): Promise<string[]> {
  const hash = createHash("sha1").update(texts.join("\u0000")).digest("hex");
  const model = process.env.TRANSLATE_MODEL ?? "";
  return unstable_cache(() => translateToKorean(texts), ["wiki-ko-v1", model, hash], {
    revalidate: DAY * 30,
  })();
}

/** 표 머리글은 번역 모델 없이 고정 사전으로 옮긴다. (키가 없어도 한국어로 보인다) */
const HEADER_KO: Record<string, string> = {
  item: "아이템",
  source: "획득처",
  chance: "확률",
  expected: "예상 횟수",
  "nearly guaranteed": "거의 확정",
  rotation: "로테이션",
  enemy: "적",
  mission: "미션",
  location: "위치",
  planet: "행성",
  node: "노드",
  type: "종류",
  rarity: "희귀도",
  "drop rate": "드롭률",
  component: "부품",
  resource: "자원",
  amount: "수량",
  quantity: "수량",
  cost: "비용",
  time: "시간",
  name: "이름",
};

/** 번역할 필요가 없는 칸(숫자·기호만 있는 칸) */
const NEEDS_TRANSLATION = /[A-Za-z]{2,}/;

/** 표 칸 번역은 성공분만 30일 캐시한다. 실패하면 영어 그대로 보여 준다. */
export async function translateCells(cells: string[]): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  if (cells.length === 0) return map;
  const hash = createHash("sha1").update(cells.join("\u0000")).digest("hex");
  const model = process.env.TRANSLATE_MODEL ?? "";
  try {
    const ko = await unstable_cache(() => translateCellsToKorean(cells), ["cells-ko-v1", model, hash], {
      revalidate: DAY * 30,
    })();
    cells.forEach((c, i) => map.set(c, ko[i]));
  } catch {
    // 번역 실패: 영어 원문을 그대로 쓴다.
  }
  return map;
}

async function buildTables(sections: TextSection[]): Promise<FarmingTable[][]> {
  const unique = new Set<string>();
  for (const s of sections) {
    for (const t of s.tables) {
      for (const row of t.rows) {
        for (const c of row) if (NEEDS_TRANSLATION.test(c)) unique.add(c);
      }
      for (const h of t.header) if (NEEDS_TRANSLATION.test(h) && !HEADER_KO[h.toLowerCase()]) unique.add(h);
    }
  }
  const ko = await translateCells([...unique].slice(0, 80));
  const tr = (c: string): string | null => {
    const t = ko.get(c);
    return t && t.toLowerCase() !== c.toLowerCase() ? t : null;
  };
  return sections.map((s) =>
    s.tables.map((t) => ({
      header: t.header,
      headerKo: t.header.map((h) => HEADER_KO[h.toLowerCase()] ?? tr(h)),
      rows: t.rows,
      rowsKo: t.rows.map((r) => r.map(tr)),
    })),
  );
}

function splitHeadingLine(text: string): { heading: string; body: string } {
  const [first, ...rest] = text.split("\n");
  return { heading: first.replace(/^#+\s*/, "").trim(), body: rest.join("\n").trim() };
}

async function buildResult(title: string, sections: TextSection[]): Promise<FarmingResult> {
  const payload = sections.map((s) => `# ${s.heading}\n${s.text}`);
  const tables = await buildTables(sections);

  let translations: string[] | null = null;
  let note: string | null = null;
  try {
    translations = await translateCached(payload);
  } catch (e) {
    note =
      e instanceof TranslateUnavailable ? e.message : "자동 번역에 실패해 원문을 표시합니다.";
  }

  const result: FarmingSection[] = sections.map((s, i) => {
    const t = translations?.[i];
    if (!t) {
      return { heading: s.heading, headingKo: null, original: s.text, translated: null, tables: tables[i] };
    }
    const { heading, body } = splitHeadingLine(t);
    return {
      heading: s.heading,
      headingKo: heading || null,
      original: s.text,
      translated: body,
      tables: tables[i],
    };
  });

  return {
    title,
    url: wikiPageUrl(title),
    sections: result,
    translated: translations !== null,
    note,
  };
}

/**
 * 위키 문서 제목으로 파밍 정보를 가져와 한국어로 번역해 돌려준다.
 * 문서가 없거나 위키에 연결하지 못하면 WikiError 를 던진다.
 */
export async function getFarmingInfo(wikiTitle: string): Promise<FarmingResult> {
  const page = await getWikiSections(wikiTitle);
  return buildResult(page.title, page.sections);
}
