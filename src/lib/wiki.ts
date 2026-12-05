import { USER_AGENT, WIKI_BASE } from "./constants";

export type WikiErrorCode = "missing" | "http" | "parse";

export class WikiError extends Error {
  constructor(
    message: string,
    readonly code: WikiErrorCode,
  ) {
    super(message);
    this.name = "WikiError";
  }
}

export interface WikiSearchHit {
  title: string;
  description: string;
}

export function wikiPageUrl(title: string): string {
  return `${WIKI_BASE}/w/${encodeURIComponent(title.replace(/ /g, "_"))}`;
}

export function wikiSearchUrl(query: string): string {
  return `${WIKI_BASE}/w/Special:Search?search=${encodeURIComponent(query)}`;
}

/** 주소로 들어온 위키 문서 제목이 안전한지 검사한다. (제어 문자와 위키 문법 문자 거부) */
export function isValidWikiTitle(title: string): boolean {
  return (
    title.length >= 1 &&
    title.length <= 120 &&
    // eslint-disable-next-line no-control-regex
    !/[\u0000-\u001f<>[\]{}|#]/.test(title)
  );
}

/** warframe.market 의 wikiLink(전체 주소 또는 문서 이름)에서 위키 문서 제목을 뽑는다. */
export function wikiTitleFromLink(link: string | null | undefined): string | null {
  if (!link) return null;
  let s = link.trim();
  if (/^https?:\/\/[^/]+\/?$/.test(s)) return null;

  const hash = s.indexOf("#");
  if (hash >= 0) s = s.slice(0, hash);

  const marker = s.indexOf("/w/");
  s = marker >= 0 ? s.slice(marker + 3) : (s.split("/").filter(Boolean).pop() ?? "");
  try {
    s = decodeURIComponent(s);
  } catch {
    // 잘못된 인코딩이면 그대로 쓴다.
  }
  s = s.replace(/_/g, " ").trim();
  return s || null;
}

/** MediaWiki Action API 를 호출해 JSON 을 돌려준다. */
async function wikiGet(params: Record<string, string>): Promise<unknown> {
  const url = new URL(`${WIKI_BASE}/api.php`);
  url.search = new URLSearchParams({ ...params, format: "json", formatversion: "2" }).toString();

  const res = await fetch(url, {
    headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new WikiError(`위키 서버 응답 오류 (${res.status})`, "http");
  return res.json();
}

/** MediaWiki parse 로 문서 HTML 을 가져온다. 리다이렉트는 따라간다. */
export async function fetchWikiPage(title: string): Promise<{ title: string; html: string }> {
  const data = (await wikiGet({
    action: "parse",
    page: title,
    prop: "text",
    redirects: "1",
  })) as {
    parse?: { title?: string; text?: string };
    error?: { code?: string; info?: string };
  };

  if (data.error) {
    throw new WikiError(
      data.error.info ?? "위키 문서를 가져오지 못했습니다.",
      data.error.code === "missingtitle" ? "missing" : "parse",
    );
  }
  if (typeof data.parse?.text !== "string") {
    throw new WikiError("위키 응답 형식을 해석하지 못했습니다.", "parse");
  }
  return { title: data.parse.title ?? title, html: data.parse.text };
}

/** opensearch 응답: [검색어, [제목...], [설명...], [주소...]] */
export function parseOpenSearch(raw: unknown): WikiSearchHit[] {
  if (!Array.isArray(raw) || !Array.isArray(raw[1])) return [];
  const titles: unknown[] = raw[1];
  const descriptions: unknown[] = Array.isArray(raw[2]) ? raw[2] : [];
  return titles.flatMap((t, i): WikiSearchHit[] => {
    if (typeof t !== "string" || !t) return [];
    const d = descriptions[i];
    return [{ title: t, description: typeof d === "string" ? d : "" }];
  });
}

/** query=search 응답: { query: { search: [{ title }] } } */
export function parseQuerySearch(raw: unknown): WikiSearchHit[] {
  const list = (raw as { query?: { search?: unknown } } | null)?.query?.search;
  if (!Array.isArray(list)) return [];
  return list.flatMap((e): WikiSearchHit[] => {
    const title = (e as { title?: unknown } | null)?.title;
    return typeof title === "string" && title ? [{ title, description: "" }] : [];
  });
}

/**
 * 위키에서 문서를 찾는다. 앞부분 일치(opensearch)를 먼저 쓰고,
 * 결과가 없으면 본문 전체 검색(query=search)으로 한 번 더 찾는다.
 */
export async function searchWiki(query: string, limit = 10): Promise<WikiSearchHit[]> {
  const prefix = parseOpenSearch(
    await wikiGet({
      action: "opensearch",
      search: query,
      limit: String(limit),
      namespace: "0",
      redirects: "resolve",
    }),
  );
  if (prefix.length > 0) return prefix;

  return parseQuerySearch(
    await wikiGet({
      action: "query",
      list: "search",
      srsearch: query,
      srlimit: String(limit),
      srnamespace: "0",
    }),
  );
}
