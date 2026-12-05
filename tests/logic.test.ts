/**
 * Next.js 없이 돌아가는 순수 로직 테스트. 실행: npm test
 * (위키 파싱, 시세·아이템 정규화, 검색, 제목 추출)
 */
import assert from "node:assert/strict";
import { isValidSlug, normalizeItems, normalizeTop, slugToName } from "../src/lib/normalize";
import { hasHangul, searchItems } from "../src/lib/search";
import {
  addMissingStanding,
  applyResets,
  dropRetiredStanding,
  isStanding,
  parseMr,
  parseTodos,
  periodKey,
  standingCap,
  STANDING_SYNDICATES,
  todoText,
  type Todo,
} from "../src/lib/todo";
import { obtainablePrimes, obtainableSlugs, primeGroupOf } from "../src/lib/prime";
import { parseVault, primeKey, type VaultStatus } from "../src/lib/vault";
import { buildEnKoMap } from "../src/lib/static-data";
import { advanceCycle, withEuro, areaOf, normalizeBrowsewfBounties, normalizeBounties, translateByDict, applyBountyTranslations, collectBountyTexts, normalizeCycle, syndicateSummary, unmatchedSyndicates } from "../src/lib/worldstate-normalize";
import { normalizeFissures, normalizeIncursions } from "../src/lib/fissures-normalize";
import { normalizeDays, normalizeDaysByRank, scoreDays, scoreMod, type Day } from "../src/lib/picks";
import { filterByStatus, parseRank, parseStatus, topOrdersPath } from "../src/lib/normalize";
import { buildIndex, mergeReads, searchCatalog, matchColumns, groupColumns, matchRewards, normalizeName, dice } from "../src/lib/relic";
import { baseWikiTitle, isBaseWikiTitle, matchMarketItems, wikiTitleForItem } from "../src/lib/match";
import {
  decodeEntities,
  htmlToText,
  pickFarmingSections,
  splitSections,
  truncateAtLine,
} from "../src/lib/text";
import { isValidWikiTitle, parseOpenSearch, parseQuerySearch, wikiTitleFromLink } from "../src/lib/wiki";

const tests: [string, () => void][] = [];
const test = (name: string, fn: () => void) => tests.push([name, fn]);

test("decodeEntities: 이름·숫자 엔티티를 한 번만 해석한다", () => {
  assert.equal(decodeEntities("A &amp; B &lt;3 &#39;x&#39; &#x41;"), "A & B <3 'x' A");
  assert.equal(decodeEntities("&amp;lt;"), "&lt;");
});

test("htmlToText: 표는 | 구분 줄로, 목록은 - 로 바꾼다", () => {
  const html =
    "<table><tr><th>Source</th><th>Chance</th></tr><tr><td>Lith A1</td><td>2%</td></tr></table>" +
    "<ul><li>Cetus</li><li>Orb&nbsp;Vallis</li></ul>";
  assert.equal(htmlToText(html), "Source | Chance\nLith A1 | 2%\n\n- Cetus\n- Orb Vallis");
});

test("htmlToText: 태그 사이에 줄바꿈이 있는 실제 위키식 표도 행 단위로 유지한다", () => {
  const html = `<table class="wikitable">
<tbody><tr>
<th>Enemy
</th>
<th>Drop Chance
</th></tr>
<tr>
<td>Jackal
</td>
<td>35.5%
</td></tr></tbody></table>`;
  assert.equal(htmlToText(html), "Enemy | Drop Chance\nJackal | 35.5%");
});

const WIKI_HTML = `
<div class="mw-parser-output"><p>Rhino is a tanky Warframe.<sup class="reference"><a>[1]</a></sup></p>
<div class="mw-heading mw-heading2"><h2 id="Acquisition">Acquisition</h2><span class="mw-editsection"><span class="mw-editsection-bracket">[</span><a>edit</a><span class="mw-editsection-bracket">]</span></span></div>
<p>The blueprint drops from <b>Jackal</b>.</p>
<div class="mw-heading mw-heading2"><h2 id="Trivia">Trivia</h2></div>
<p>Unrelated trivia.</p>
<div class="mw-heading mw-heading3"><h3 id="Drop_Locations">Drop Locations</h3></div>
<table><tr><td>Fossa</td><td>Jackal</td></tr></table></div>`;

test("splitSections: 도입부와 제목별 섹션으로 나누고 편집 링크·각주를 지운다", () => {
  const sections = splitSections(WIKI_HTML);
  assert.deepEqual(
    sections.map((s) => s.heading),
    ["Overview", "Acquisition", "Trivia", "Drop Locations"],
  );
  assert.equal(sections[0].text, "Rhino is a tanky Warframe.");
  assert.equal(sections[1].text, "The blueprint drops from Jackal.");
  assert.equal(sections[3].text, "");
  assert.deepEqual(sections[3].tables[0].rows, [["Fossa", "Jackal"]]);
});

test("pickFarmingSections: 파밍 관련 제목만 고른다", () => {
  const picked = pickFarmingSections(splitSections(WIKI_HTML));
  assert.deepEqual(
    picked.map((s) => s.heading),
    ["Acquisition", "Drop Locations"],
  );
});

test("pickFarmingSections: 관련 제목이 없으면 첫 섹션을 쓴다", () => {
  const picked = pickFarmingSections([
    { heading: "Overview", text: "intro", tables: [] },
    { heading: "Trivia", text: "fun", tables: [] },
  ]);
  assert.deepEqual(picked, [{ heading: "Overview", text: "intro", tables: [] }]);
});

test("pickFarmingSections: 전체 길이 제한을 지킨다", () => {
  const long = Array.from({ length: 200 }, (_, i) => `line ${i}`).join("\n");
  const picked = pickFarmingSections(
    [
      { heading: "Acquisition", text: long, tables: [] },
      { heading: "Drop", text: long, tables: [] },
    ],
    1000,
    1500,
  );
  const used = picked.reduce((n, s) => n + s.text.length, 0);
  assert.ok(used <= 1500 + picked.length * 2, `used=${used}`);
});

test("truncateAtLine: 줄 경계에서 자르고 … 를 붙인다", () => {
  assert.equal(truncateAtLine("aaaa\nbbbb\ncccc", 11), "aaaa\nbbbb\n…");
  assert.equal(truncateAtLine("short", 100), "short");
});

test("wikiTitleFromLink: 주소·문서명·앵커를 처리한다", () => {
  assert.equal(wikiTitleFromLink("https://wiki.warframe.com/w/Rhino_Prime"), "Rhino Prime");
  assert.equal(wikiTitleFromLink("https://warframe.fandom.com/wiki/Primed_Continuity#Acquisition"), "Primed Continuity");
  assert.equal(wikiTitleFromLink("Mag_Prime"), "Mag Prime");
  assert.equal(wikiTitleFromLink("https://wiki.warframe.com/w/Zephyr%27s_Gale"), "Zephyr's Gale");
  assert.equal(wikiTitleFromLink("https://wiki.warframe.com/"), null);
  assert.equal(wikiTitleFromLink(null), null);
});

const RAW_ITEMS = {
  data: [
    {
      id: "1",
      slug: "rhino_prime_set",
      tags: ["set", "warframe"],
      ducats: 100,
      tradable: true,
      reqMasteryRank: 0,
      i18n: {
        ko: { name: "리노 프라임 세트", thumb: "items/images/ko/rhino.png" },
        en: { name: "Rhino Prime Set", wikiLink: "https://wiki.warframe.com/w/Rhino_Prime" },
      },
    },
    { id: "2", slug: "primed_continuity", i18n: { ko: { name: "프라임 지속력" } } },
    { id: "3", slug: "mag_prime_set", i18n: {} },
    { id: "4", i18n: {} },
    "garbage",
  ],
};

test("normalizeItems: 한글·영문 이름과 누락 필드를 안전하게 처리한다", () => {
  const items = normalizeItems(RAW_ITEMS);
  assert.equal(items.length, 3); // slug 없는 항목·문자열은 제외
  assert.equal(items[0].nameKo, "리노 프라임 세트");
  assert.equal(items[0].wikiLink, "https://wiki.warframe.com/w/Rhino_Prime");
  assert.equal(items[1].nameEn, "Primed Continuity"); // 영문 이름이 없으면 slug 로 만든다
  assert.equal(items[2].nameKo, "Mag Prime Set");
  assert.deepEqual(normalizeItems(null), []);
  assert.deepEqual(normalizeItems({ data: "x" }), []);
});

test("normalizeTop: sell/buy 를 읽고 가격순으로 정렬한다", () => {
  const raw = {
    data: {
      sell: [
        { platinum: 30, quantity: 1, user: { ingameName: "B", status: "ingame" } },
        { platinum: 20, quantity: 2, rank: 0, user: { ingameName: "A", status: "online" } },
        { quantity: 1 }, // 가격 없는 항목은 버린다
      ],
      buy: [
        { platinum: 5, quantity: 1, user: { ingameName: "C" } },
        { platinum: 9, quantity: 1, user: { ingameName: "D" } },
      ],
    },
  };
  const { sell, buy } = normalizeTop(raw);
  assert.deepEqual(sell.map((o) => o.platinum), [20, 30]);
  assert.equal(sell[0].seller, "A");
  assert.equal(sell[0].status, "online");
  assert.deepEqual(buy.map((o) => o.platinum), [9, 5]);
});

test("normalizeTop: 한 배열로 오는 응답도 type 으로 나눈다", () => {
  const { sell, buy } = normalizeTop({
    data: [
      { type: "sell", platinum: 10 },
      { type: "buy", platinum: 4 },
    ],
  });
  assert.equal(sell.length, 1);
  assert.equal(buy.length, 1);
  assert.deepEqual(normalizeTop({}), { sell: [], buy: [] });
});

test("searchItems: 한글·영문·slug 로 찾고 정확 일치를 먼저 보여 준다", () => {
  const items = normalizeItems(RAW_ITEMS);
  assert.deepEqual(searchItems(items, "리노").map((i) => i.slug), ["rhino_prime_set"]);
  assert.deepEqual(searchItems(items, "rhino prime").map((i) => i.slug), ["rhino_prime_set"]);
  assert.deepEqual(searchItems(items, "primed_continuity").map((i) => i.slug), ["primed_continuity"]);
  assert.deepEqual(searchItems(items, "prime").length, 3);
  assert.deepEqual(searchItems(items, "   "), []);
  assert.deepEqual(searchItems(items, "없는아이템"), []);
});

test("isValidSlug / slugToName", () => {
  assert.ok(isValidSlug("rhino_prime_set"));
  assert.ok(!isValidSlug("../etc/passwd"));
  assert.ok(!isValidSlug(""));
  assert.equal(slugToName("rhino_prime_set"), "Rhino Prime Set");
});

test("wikiTitleForItem / matchMarketItems: 위키 제목으로 마켓 아이템을 찾는다", () => {
  const items = normalizeItems({
    data: [
      { slug: "rhino_prime_set", i18n: { en: { name: "Rhino Prime Set", wikiLink: "https://wiki.warframe.com/w/Rhino_Prime" } } },
      { slug: "rhino_prime_systems", i18n: { en: { name: "Rhino Prime Systems", wikiLink: "https://wiki.warframe.com/w/Rhino_Prime" } } },
      { slug: "mag_prime_set", i18n: { en: { name: "Mag Prime Set" } } },
      { slug: "rhino_prime_blueprint_x", i18n: { en: { name: "Rhinoceros Thing" } } },
    ],
  });
  assert.equal(wikiTitleForItem(items[0]), "Rhino Prime");
  assert.equal(wikiTitleForItem(items[2]), "Mag Prime"); // 링크가 없으면 " Set" 을 뗀 영문 이름
  const m = matchMarketItems(items, "Rhino Prime");
  assert.deepEqual(m.map((i) => i.slug), ["rhino_prime_set", "rhino_prime_systems"]);
  assert.equal(matchMarketItems(items, "mag prime").length, 1); // 대소문자 무시
  assert.equal(matchMarketItems(items, "Rhino Prime", 1).length, 1);
  assert.equal(matchMarketItems(items, "Excalibur").length, 0);
  assert.equal(matchMarketItems(items, "Rhino").length, 0); // 일반 Rhino 문서는 프라임 아이템과 연결하지 않는다
});

test("isValidWikiTitle / hasHangul", () => {
  assert.equal(isValidWikiTitle("Rhino Prime"), true);
  assert.equal(isValidWikiTitle(""), false);
  assert.equal(isValidWikiTitle("a|b"), false);
  assert.equal(isValidWikiTitle("a<b"), false);
  assert.equal(isValidWikiTitle("x".repeat(121)), false);
  assert.equal(hasHangul("리노 프라임"), true);
  assert.equal(hasHangul("Rhino"), false);
});

test("parseOpenSearch / parseQuerySearch: 이상한 응답에도 안전하다", () => {
  assert.deepEqual(parseOpenSearch(["rh", ["Rhino", "Rhino Prime"], ["a", ""], []]), [
    { title: "Rhino", description: "a" },
    { title: "Rhino Prime", description: "" },
  ]);
  assert.deepEqual(parseOpenSearch(null), []);
  assert.deepEqual(parseOpenSearch({ a: 1 }), []);
  assert.deepEqual(parseQuerySearch({ query: { search: [{ title: "Rhino" }, 3, {}] } }), [
    { title: "Rhino", description: "" },
  ]);
  assert.deepEqual(parseQuerySearch({}), []);
});

test("baseWikiTitle: 프라임·부품 이름에서 일반 버전 문서명을 뽑는다", () => {
  assert.equal(baseWikiTitle("Rhino Prime Neuroptics Blueprint"), "Rhino");
  assert.equal(baseWikiTitle("Rhino/Prime"), "Rhino");
  assert.equal(baseWikiTitle("Soma Prime"), "Soma");
  assert.equal(baseWikiTitle("Primed Continuity"), "Primed Continuity");
  assert.equal(baseWikiTitle("Rhino"), "Rhino");
});

test("isBaseWikiTitle: 프라임·하위 문서는 제외한다", () => {
  assert.equal(isBaseWikiTitle("Rhino"), true);
  assert.equal(isBaseWikiTitle("Soma"), true);
  assert.equal(isBaseWikiTitle("Primed Continuity"), true);
  assert.equal(isBaseWikiTitle("Rhino/Prime"), false);
  assert.equal(isBaseWikiTitle("Rhino Prime"), false);
  assert.equal(isBaseWikiTitle("Void Relic/ByRarity"), false);
  assert.equal(isBaseWikiTitle("Lith B4"), true);
  assert.equal(isBaseWikiTitle("Rhino Deathwatch Skin"), false);
  assert.equal(isBaseWikiTitle("Rhino Warlust Helmet"), false);
  assert.equal(isBaseWikiTitle("Rhino Heirloom Iron Collection"), false);
});

test("splitSections/pickFarmingSections: 실제 위키식 Acquisition 표를 첫 섹션으로 가져온다", () => {
  const html = `
    <div class="mw-parser-output"><p>Rhino is a warframe.</p>
    <div class="mw-heading mw-heading2"><h2 id="Overview">Overview</h2><span class="mw-editsection"><span class="mw-editsection-bracket">[</span><a href="/x">edit</a><span class="mw-editsection-bracket">]</span></span></div>
    <p>Strong tank.</p>
    <div class="mw-heading mw-heading2"><h2 id="Acquisition">Acquisition</h2><span class="mw-editsection"><span class="mw-editsection-bracket">[</span><a href="/x">edit</a><span class="mw-editsection-bracket">]</span></span></div>
    <p>Rhino's main <a href="/w/Blueprint">blueprint</a> can be purchased from the <a href="/w/Market">Market</a>. Component blueprints drop from <a href="/w/Jackal">Jackal</a> on Fossa, <a href="/w/Venus">Venus</a>.</p>
    <table class="sortable article-table">
      <tr><th>Item<span class="sort"></span></th><th>Source</th><th>Chance</th><th>Expected</th><th>Nearly Guaranteed</th></tr>
      <tr><td><a href="/w/Systems"><img alt="" src="a.png"/></a> Systems Blueprint</td><td><a href="/w/Jackal">Jackal Assassination</a></td><td>22.56%</td><td>~ 4 Kills</td><td>27 ± 9 Kills</td></tr>
      <tr><td><img alt="" src="b.png"/> Neuroptics Blueprint</td><td>Jackal Assassination</td><td>38.72%</td><td>~ 2 Kills</td><td>14 ± 4 Kills</td></tr>
    </table>
    <div class="mw-heading mw-heading2"><h2 id="Trivia">Trivia</h2></div><p>Fun fact.</p></div>`;
  const picked = pickFarmingSections(splitSections(html));
  assert.equal(picked[0].heading, "Acquisition");
  assert.ok(picked[0].text.includes("Jackal on Fossa, Venus."));
  assert.equal(picked[0].tables.length, 1);
  assert.deepEqual(picked[0].tables[0].header, ["Item", "Source", "Chance", "Expected", "Nearly Guaranteed"]);
  assert.deepEqual(picked[0].tables[0].rows[0], ["Systems Blueprint", "Jackal Assassination", "22.56%", "~ 4 Kills", "27 ± 9 Kills"]);
  assert.equal(picked[0].tables[0].rows.length, 2);
  assert.ok(!picked[0].text.includes("22.56%")); // 표는 본문에서 분리된다
  assert.ok(!picked.some((s) => s.heading === "Trivia"));
});

const RELIC_CATALOG = [
  ["ordis_prime_handle", "오르도스 프라임 핸들", "Ordis Prime Handle"],
  ["gauss_prime_chassis_blueprint", "가우스 프라임 섀시 설계도", "Gauss Prime Chassis Blueprint"],
  ["gauss_prime_systems_blueprint", "가우스 프라임 시스템 설계도", "Gauss Prime Systems Blueprint"],
  ["lex_prime_barrel", "렉스 프라임 배럴", "Lex Prime Barrel"],
  ["corvas_prime_receiver", "코르바스 프라임 리시버", "Corvas Prime Receiver"],
  ["corvas_prime_barrel", "코르바스 프라임 배럴", "Corvas Prime Barrel"],
].map(([slug, nameKo, nameEn]) => ({ slug, nameKo, nameEn, ducats: 25, thumb: null }));

test("normalizeName / dice", () => {
  assert.equal(normalizeName("Lex Prime-Barrel!"), "lexprimebarrel");
  assert.equal(dice("렉스 프라임 배럴", "렉스프라임배럴"), 1);
  assert.ok(dice("렉스 프라임 배럴", "코르바스 프라임 리시버") < 0.5);
});

test("matchRewards: 오타가 섞이고 줄이 꺾인 보상 화면 글자에서 4개를 찾는다", () => {
  const index = buildIndex(RELIC_CATALOG);
  const ocr = [
    "보이드 균열/보상",
    "오르도스 프라임 핸들 가우스 프라임 섀시",
    "설계도 | 렉스 프라임 배럴 코르바스 프라임 리시버",
    "TINTINS k3n7j6 보유 중",
  ].join("\n");
  const found = matchRewards(ocr, index);
  const slugs = found.map((f) => f.item.slug).sort();
  assert.deepEqual(slugs, [
    "corvas_prime_receiver",
    "gauss_prime_chassis_blueprint",
    "lex_prime_barrel",
    "ordis_prime_handle",
  ]);

  const typo = matchRewards("렉스 프라엠 배럴\n코르바스 프라임 리시배", index).map((f) => f.item.slug).sort();
  assert.deepEqual(typo, ["corvas_prime_receiver", "lex_prime_barrel"]);
});

test("matchRewards: 관련 없는 글자는 아무것도 찾지 않는다", () => {
  const index = buildIndex(RELIC_CATALOG);
  assert.deepEqual(matchRewards("강철의 길 보너스\n+1 스틸 에센스\nTINTINS", index), []);
  assert.deepEqual(matchRewards("", index), []);
});

test("matchRewards: 이름 앞부분이 잘린 글자는 비슷한 다른 부품으로 잡지 않는다", () => {
  const index = buildIndex([
    { slug: "nell_prime_receiver", nameKo: "넬 프라임 리시버", nameEn: "Nell Prime Receiver", ducats: 15, thumb: null },
    { slug: "burst_prime_receiver", nameKo: "버스트 프라임 리시버", nameEn: "Burst Prime Receiver", ducats: 15, thumb: null },
  ]);
  const found = matchRewards("버스트 프라임 리시버", index).map((f) => f.item.slug);
  assert.deepEqual(found, ["burst_prime_receiver"]);
  assert.deepEqual(matchRewards("프라임 리시버", index), []);
});

test("matchRewards: 설계도 = 블루프린트, 포르마도 찾는다", () => {
  const index = buildIndex([
    { slug: "nidus_prime_blueprint", nameKo: "나이더스 프라임 블루프린트", nameEn: "Nidus Prime Blueprint", ducats: 15, thumb: null },
    { slug: "forma_blueprint", nameKo: "포르마 블루프린트", nameEn: "Forma Blueprint", ducats: null, thumb: null },
  ]);
  const found = matchRewards("나이더스 프라임 설계도 포르마 설계도", index).map((f) => f.item.slug);
  assert.deepEqual(found, ["nidus_prime_blueprint", "forma_blueprint"]);
});

test("matchColumns: 칸별로 읽어서 같은 보상이 두 칸에 나와도 둘 다 찾는다", () => {
  const index = buildIndex([
    { slug: "paris_prime_lower_limb", nameKo: "패리스 프라임 로워 림", nameEn: "Paris Prime Lower Limb", ducats: 15, thumb: null },
    { slug: "bronco_prime_receiver", nameKo: "브롱코 프라임 리시버", nameEn: "Bronco Prime Receiver", ducats: 15, thumb: null },
  ]);
  const w = (text: string, x0: number, y0 = 0) => ({ text, x0, y0, x1: x0 + text.length * 6, y1: y0 + 10 });
  const words = [
    // 칸 1 (두 줄로 꺾임)
    w("패리스", 0), w("프라임", 20), w("로워", 10, 14), w("림", 30, 14),
    // 칸 2
    w("브롱코", 130), w("프라임", 150), w("리시버", 170),
    // 칸 3 = 칸 1과 같은 보상
    w("패리스", 300), w("프라임", 320), w("로워", 310, 14), w("림", 330, 14),
  ];
  assert.equal(groupColumns(words).length, 3);
  const found = matchColumns(words, index).map((f) => f.item.slug);
  assert.deepEqual(found, ["paris_prime_lower_limb", "bronco_prime_receiver", "paris_prime_lower_limb"]);
});

test("matchRewards: 설계도 한 글자가 틀려도 세트가 아니라 설계도로 찾는다", () => {
  const index = buildIndex([
    { slug: "caliban_prime_set", nameKo: "칼리반 프라임 세트", nameEn: "Caliban Prime Set", ducats: null, thumb: null },
    { slug: "caliban_prime_blueprint", nameKo: "칼리반 프라임 설계도", nameEn: "Caliban Prime Blueprint", ducats: 45, thumb: null },
    { slug: "caliban_prime_chassis_blueprint", nameKo: "칼리반 프라임 섀시 설계도", nameEn: "Caliban Prime Chassis Blueprint", ducats: 15, thumb: null },
  ]);
  // 한 칸(보상 하나)의 글자로 읽는다
  const col = (t: string) =>
    matchColumns(t.split(" ").map((text, i) => ({ text, x0: i * 20, x1: i * 20 + 18, y0: 0, y1: 10 })), index).map((f) => f.item.slug);
  for (const ocr of ["칼리반 프라임 설계도", "칼리반 프라임 설계노", "칼리반 프라임 설계", "칼리반 프라임 설개도"]) {
    assert.deepEqual(col(ocr), ["caliban_prime_blueprint"], ocr);
  }
});

test("mergeReads: 읽을 때마다 빠지는 칸이 달라도 합치고, 같은 칸은 점수 높은 쪽을 쓴다", () => {
  const it = (slug: string) => ({ slug, nameKo: slug, nameEn: slug, ducats: null, thumb: null });
  const m = (slug: string, score: number, x: number) => ({ item: it(slug), score, read: slug, x });
  const a = [m("a", 1, 0.1), m("b_wrong", 0.7, 0.4)];
  const b = [m("b", 0.95, 0.41), m("c", 0.9, 0.7)];
  assert.deepEqual(mergeReads([a, b]).map((r) => r.item.slug), ["a", "b", "c"]);
});

test("mergeReads: 칸이 합쳐져 읽힌 쪽과 따로 읽힌 쪽의 같은 보상은 하나로, 진짜 중복은 둘로", () => {
  const it = (slug: string) => ({ slug, nameKo: slug, nameEn: slug, ducats: null, thumb: null });
  const m = (slug: string, score: number, x: number) => ({ item: it(slug), score, read: slug, x });
  const merged = mergeReads([[m("gram", 1, 0.45)], [m("gram", 1, 0.2), m("cit", 0.9, 0.7)]]);
  assert.equal(merged.filter((r) => r.item.slug === "gram").length, 1 + 0, "합쳐진 읽기에서 한 번만 나온 같은 보상은 하나");
  const dup = mergeReads([[m("paris", 1, 0.1), m("paris", 1, 0.6)], [m("paris", 1, 0.1)]]);
  assert.equal(dup.length, 2);
});

test("searchCatalog: 부분 글자로 찾고, 오타는 비슷한 순으로 찾는다", () => {
  const cat = [
    { slug: "a", nameKo: "아스틸라 프라임 리시버", nameEn: "Astilla Prime Receiver", ducats: 15, thumb: null },
    { slug: "b", nameKo: "아스틸라 프라임 배럴", nameEn: "Astilla Prime Barrel", ducats: 15, thumb: null },
  ];
  assert.deepEqual(searchCatalog(cat, "리시버").map((i) => i.slug), ["a"]);
  assert.equal(searchCatalog(cat, "아스틸라 프라엠 리시배")[0]?.slug, "a");
});

test("matchRewards: 영어 클라이언트도 찾는다", () => {
  const index = buildIndex(RELIC_CATALOG);
  const found = matchRewards("Lex Prime Barrel\nCorvas Prime Receiver", index);
  assert.equal(found.length, 2);
});

test("normalizeCycle: 시터스·포르투나·캠비온 주기를 한국어로 정리한다", () => {
  const c = normalizeCycle({ isDay: false, state: "night", expiry: "2026-11-23T05:00:00.000Z", timeLeft: "5m" }, "cetus");
  assert.equal(c?.key, "night");
  assert.equal(c?.label, "밤");
  assert.equal(c?.nextLabel, "낮");
  assert.equal(c?.expiry, Date.parse("2026-11-23T05:00:00.000Z"));
  assert.equal(normalizeCycle({ isWarm: true, expiry: "x" }, "vallis")?.label, "따뜻함");
  assert.equal(normalizeCycle({ isWarm: true, expiry: "x" }, "vallis")?.expiry, null);
  assert.equal(normalizeCycle({ state: "vome" }, "cambion")?.label, "봄");
  assert.equal(normalizeCycle({ state: "weird" }, "cambion")?.label, "weird");
  assert.equal(normalizeCycle(null, "cetus"), null);
  assert.equal(normalizeCycle({}, "cetus"), null);
});

test("자리만 주기와 새 필드 조합 이름", () => {
  assert.equal(normalizeCycle({ isCorpus: true, expiry: "2026-11-26T05:00:00Z" }, "zariman")?.label, "코퍼스");
  assert.equal(normalizeCycle({ state: "grineer" }, "zariman")?.nextLabel, "코퍼스");
  assert.equal(areaOf("Holdfasts"), "zariman");
  assert.equal(areaOf("Cavia"), "sanctum");
  assert.equal(areaOf("The Hex"), "hollvania");
  assert.equal(areaOf("Arbiters of Hexis"), null); // 헥스와 혼동하지 않는다
  assert.equal(areaOf("Hollvania"), "hollvania");
  const boards = normalizeBounties([
    { syndicate: "The Hex", jobs: [{ type: "Hex Bounty" }] },
    { syndicate: "Cavia", jobs: [{ type: "Cavia Bounty" }] },
    { syndicate: "Ostrons", jobs: [{ type: "Cetus Bounty" }] },
  ]);
  assert.deepEqual(boards.map((b) => b.area), ["cetus", "sanctum", "hollvania"]);
  assert.deepEqual(unmatchedSyndicates([{ syndicate: "Mystery", jobs: [{ type: "x" }] }, { syndicate: "Cavia", jobs: [{ type: "x" }] }, { syndicate: "Empty", jobs: [] }]), ["Mystery"]);
});

test("syndicateSummary: 받아 온 조합을 모두 요약한다", () => {
  assert.deepEqual(syndicateSummary([{ syndicate: "Cavia", jobs: [1, 2] }, { syndicate: "Foo", jobs: [] }, 3]), [
    { name: "Cavia", jobs: 2, area: "sanctum" },
    { name: "Foo", jobs: 0, area: null },
  ]);
});

test("normalizeBounties: 조합 이름으로 필드를 구분하고 이상한 값은 무시한다", () => {
  assert.equal(areaOf("Ostrons"), "cetus");
  assert.equal(areaOf("Solaris United"), "vallis");
  assert.equal(areaOf("엔트라티"), "cambion");
  assert.equal(areaOf("Arbiters of Hexis"), null);

  const boards = normalizeBounties([
    { syndicate: "Solaris United", expiry: "2026-11-23T06:00:00Z", jobs: [{ type: "Bounty", enemyLevels: [15, 25], standingStages: [100, 200], rewardPool: ["Mod A", "Mod B"], minMR: 5 }] },
    { syndicate: "Ostrons", jobs: [{ type: "Cetus Bounty", enemyLevels: [5, 15] }, { nope: 1 }, "x"] },
    { syndicate: "Arbiters of Hexis", jobs: [] },
    "garbage",
  ]);
  assert.deepEqual(boards.map((b) => b.area), ["cetus", "vallis"]); // 순서 고정
  assert.equal(boards[0].jobs.length, 1);
  assert.deepEqual(boards[0].jobs[0].levels, [5, 15]);
  assert.equal(boards[1].jobs[0].standing, 300);
  assert.deepEqual(boards[1].jobs[0].rewards, ["Mod A", "Mod B"]);
  assert.equal(boards[1].jobs[0].minMr, 5);
  assert.deepEqual(normalizeBounties(null), []);
});

test("periodKey/applyResets: 일일·주간 항목은 UTC 0시·월요일 0시에 초기화된다", () => {
  const at = (s: string) => Date.parse(s);
  // 2026-11-23 은 월요일
  assert.equal(periodKey("daily", at("2026-11-23T23:59:59Z")), periodKey("daily", at("2026-11-23T00:00:00Z")));
  assert.notEqual(periodKey("daily", at("2026-11-23T23:59:59Z")), periodKey("daily", at("2026-11-24T00:00:00Z")));
  assert.equal(periodKey("weekly", at("2026-11-29T23:59:59Z")), periodKey("weekly", at("2026-11-23T00:00:00Z")));
  assert.notEqual(periodKey("weekly", at("2026-11-22T23:59:59Z")), periodKey("weekly", at("2026-11-23T00:00:00Z")));

  const mk = (repeat: Todo["repeat"], doneAt: string): Todo => ({ id: repeat, text: repeat, repeat, done: true, doneAt: at(doneAt) });
  const todos = [mk("daily", "2026-11-23T10:00:00Z"), mk("weekly", "2026-11-23T10:00:00Z"), mk("once", "2026-11-01T00:00:00Z")];
  const same = applyResets(todos, at("2026-11-23T20:00:00Z"));
  assert.equal(same, todos); // 변화 없으면 같은 배열
  const next = applyResets(todos, at("2026-11-24T01:00:00Z"));
  assert.deepEqual(next.map((t) => t.done), [false, true, true]); // 매일만 풀림
  const week = applyResets(todos, at("2026-11-30T00:00:01Z"));
  assert.deepEqual(week.map((t) => t.done), [false, false, true]);
});

test("parseTodos: 저장된 값이 깨져 있어도 안전하게 읽는다", () => {
  assert.deepEqual(parseTodos(null), []);
  const out = parseTodos([{ id: "a", text: " 할일 ", repeat: "weird", done: true }, { id: 3 }, "x", { id: "b", text: "" }]);
  assert.equal(out.length, 1);
  assert.equal(out[0].text, "할일");
  assert.equal(out[0].repeat, "once");
});

test("browse.wf 현상금: 노드·목표·동료를 한국어 사전으로 풀어 준다", () => {
  const cycle = {
    expiry: 1_800_000_000_000,
    bounties: {
      ZarimanSyndicate: [{ node: "SolNode1", challenge: "/c/z" }],
      HexSyndicate: [{ node: "SolNode851", challenge: "/c/h", ally: "/Lotus/ProtoframeAllies/AoiAllyAgent" }, { node: "Nope", challenge: "/c/h" }],
      EntratiLabSyndicate: [],
    },
  };
  const regions = {
    SolNode1: { name: "n1", missionName: "m1", minEnemyLevel: 50, maxEnemyLevel: 55 },
    SolNode851: { name: "n2", missionName: "m2", minEnemyLevel: 65, maxEnemyLevel: 70 },
  };
  const challenges = {
    "/c/z": { description: "d1", requiredCount: 1 },
    "/c/h": { description: "d2", requiredCount: 2 },
  };
  const dict = { n1: "녹색 산책로", m1: "이동 방어", d1: "실드 유지", n2: "노드B", m2: "생존", d2: "|OPEN_COLOR||ALLY|의 의뢰|CLOSE_COLOR|\r\n처치 |COUNT|체" };
  const boards = normalizeBrowsewfBounties(cycle, regions, challenges, dict);
  assert.deepEqual(boards.map((b) => b.area), ["zariman", "hollvania"]); // 빈 성역은 제외
  assert.equal(boards[0].jobs[0].type, "녹색 산책로 (이동 방어)");
  assert.deepEqual(boards[0].jobs[0].levels, [50, 55]);
  assert.equal(boards[1].jobs.length, 1); // 모르는 노드는 건너뜀
  assert.equal(boards[1].jobs[0].objective, "처치 2체");
  assert.equal(boards[1].jobs[0].ally, "아오이");
  assert.equal(boards[1].source, "browsewf");
  assert.deepEqual(normalizeBrowsewfBounties(null, null, null, {}), []);
});

test("균열: 등급·강철의 길·레일잭을 구분하고 만료된 것은 뺀다", () => {
  const regions = {
    SolNode1: { name: "n1", systemName: "s1", missionName: "m1", systemIndex: 1 },
    CrewBattleNode1: { name: "n2", systemName: "s2", missionName: "m2" },
  };
  const dict = { n1: "노드1", s1: "계1", m1: "생존", n2: "노드2", s2: "계2", m2: "접전" };
  const d = (ms: number) => ({ $date: { $numberLong: String(ms) } });
  const now = 1_000_000;
  const world = {
    ActiveMissions: [
      { Node: "SolNode1", Modifier: "VoidT4", Expiry: d(now + 5000) },
      { Node: "SolNode1", Modifier: "VoidT1", Hard: true, Expiry: d(now + 6000) },
      { Node: "SolNode1", Modifier: "VoidT2", Expiry: d(now - 1) }, // 만료
      { Node: "SolNode1", Modifier: "Weird", Expiry: d(now + 1) }, // 모르는 등급
    ],
    VoidStorms: [{ Node: "CrewBattleNode1", ActiveMissionTier: "VoidT3", Expiry: d(now + 9000) }],
  };
  const f = normalizeFissures(world, regions, dict, now);
  assert.equal(f.length, 3);
  assert.deepEqual(f.map((x) => [x.tier, x.steelPath, x.railjack]), [["엑시", false, false], ["리스", true, false], ["네오", false, true]]);
  assert.equal(f[0].node, "노드1");
  assert.equal(f[0].mission, "생존");
  assert.equal(f[2].mission, "접전");
  assert.deepEqual(normalizeFissures(null, regions, dict, now), []);
});

test("급습: 오늘 날짜 줄을 찾아 노드를 풀고, 레벨에 100 을 더한다", () => {
  const regions = {
    SolNode1: { name: "n1", systemName: "s1", missionName: "m1", faction: "FC_GRINEER", minEnemyLevel: 10, maxEnemyLevel: 15, systemIndex: 1 },
    SolNode2: { name: "n2", systemName: "s2", missionName: "m1", faction: "FC_CORPUS", minEnemyLevel: 20, maxEnemyLevel: 25, systemIndex: 21 },
  };
  const factions = { FC_GRINEER: { name: "f1" }, FC_CORPUS: { name: "f2" } };
  const dict = { n1: "노드1", s1: "계1", m1: "방어", n2: "노드2", s2: "계2", f1: "그리니어", f2: "코퍼스" };
  const now = Date.UTC(2026, 10, 26, 3, 0, 0);
  const day = Date.UTC(2026, 10, 26) / 1000;
  const text = `${day - 86400};SolNode9\n${day};SolNode1,Nope,SolNode2\n`;
  const r = normalizeIncursions(text, regions, factions, dict, now);
  assert.ok(r);
  assert.equal(r.expiry, (day + 86400) * 1000);
  assert.equal(r.items.length, 2); // 모르는 노드는 건너뜀
  assert.deepEqual(r.items[0].levels, [110, 115]);
  assert.equal(r.items[0].faction, "그리니어");
  assert.equal(r.items[1].faction, null); // 자리만은 진영 표시 없음
  assert.equal(normalizeIncursions(text, regions, factions, dict, now + 2 * 86400_000), null); // 오늘 줄이 없으면 null
  assert.equal(normalizeIncursions(null, regions, factions, dict, now), null);
});

test("통계 정리: 이상한 줄은 건너뛰고 날짜순으로 정렬한다", () => {
  const raw = { payload: { statistics_closed: { "90days": [
    { datetime: "2026-11-02T00:00:00.000+00:00", volume: 10, avg_price: 50 },
    { datetime: "2026-11-01T00:00:00.000+00:00", volume: 5, avg_price: 40 },
    { datetime: "bad", volume: 1, avg_price: 1 },
    { datetime: "2026-11-03T00:00:00.000+00:00", volume: -1, avg_price: 1 },
    { datetime: "2026-11-04T00:00:00.000+00:00", volume: 1, avg_price: 0 },
    "x",
  ] } } };
  const d = normalizeDays(raw);
  assert.deepEqual(d.map((x) => x.avg), [40, 50]);
  assert.deepEqual(normalizeDays(null), []);
  assert.deepEqual(normalizeDays({ payload: {} }), []);
});

test("판매 점수: 평균보다 비싸고 잘 팔리고 안정적이면 높고, 거래가 적으면 제외", () => {
  const start = Date.UTC(2026, 9, 1);
  const make = (price: (i: number) => number, vol: number, n = 60): Day[] =>
    Array.from({ length: n }, (_, i) => ({ t: start + i * 86_400_000, volume: vol, avg: price(i) }));

  const rising = scoreDays(make((i) => (i >= 53 ? 60 : 50), 40)); // 최근 7일만 20% 비쌈
  const flat = scoreDays(make(() => 50, 40));
  const falling = scoreDays(make((i) => (i >= 53 ? 40 : 50), 40));
  assert.ok(rising && flat && falling);
  assert.ok(rising.score > flat.score && flat.score > falling.score);
  assert.equal(rising.premiumPct, 20);
  assert.equal(rising.volumePerDay, 40);
  assert.ok(rising.reasons.length >= 3);
  assert.ok(rising.score >= 0 && rising.score <= 100);

  assert.equal(scoreDays(make(() => 50, 2)), null); // 하루 5건 미만
  assert.equal(scoreDays(make(() => 50, 40, 5)), null); // 기록이 너무 짧음
  const busy = scoreDays(make(() => 50, 400));
  assert.ok(busy && busy.score > flat.score); // 거래량이 많을수록 유리
});

test("모드: 랭크별로 나눠 계산하고 점수가 높은 랭크를 고른다", () => {
  const start = Date.UTC(2026, 9, 1);
  const entries: Record<string, unknown>[] = [];
  for (let i = 0; i < 60; i++) {
    const datetime = new Date(start + i * 86_400_000).toISOString();
    entries.push({ datetime, volume: 40, avg_price: 20, mod_rank: 0 }); // 랭크 0: 변화 없음
    entries.push({ datetime, volume: 40, avg_price: i >= 53 ? 90 : 70, mod_rank: 10 }); // 풀랭크: 최근 비싸짐
  }
  const raw = { payload: { statistics_closed: { "90days": entries } } };
  const byRank = normalizeDaysByRank(raw);
  assert.deepEqual([...byRank.keys()].sort((a, b) => a - b), [0, 10]);
  assert.equal(byRank.get(0)!.length, 60);

  const best = scoreMod(byRank, 10);
  assert.ok(best);
  assert.equal(best.rank, 10);
  assert.ok(best.recentAvg > 80); // 두 랭크가 섞였다면 이 값이 나올 수 없다

  // 랭크가 없는 모드(풀랭크 정보 없음)는 전체 기록으로 계산한다.
  const unranked = scoreMod(new Map([[-1, byRank.get(0)!]]), null);
  assert.ok(unranked);
  assert.equal(unranked.rank, null);
  assert.equal(unranked.recentAvg, 20);
});

test("너무 싼 아이템(10p 미만)은 제외", () => {
  const start = Date.UTC(2026, 9, 1);
  const cheap: Day[] = Array.from({ length: 60 }, (_, i) => ({ t: start + i * 86_400_000, volume: 50, avg: 4 }));
  assert.equal(scoreDays(cheap), null);
});

test("시세 경로: 랭크를 주면 ?rank= 가 붙고, 랭크 입력은 0 이상 정수만 받는다", () => {
  assert.equal(topOrdersPath("primed_continuity"), "/orders/item/primed_continuity/top");
  assert.equal(topOrdersPath("primed_continuity", null), "/orders/item/primed_continuity/top");
  assert.equal(topOrdersPath("primed_continuity", 0), "/orders/item/primed_continuity/top?rank=0");
  assert.equal(topOrdersPath("primed_continuity", 10), "/orders/item/primed_continuity/top?rank=10");
  assert.equal(parseRank("0"), 0);
  assert.equal(parseRank("10"), 10);
  assert.equal(parseRank(null), null);
  assert.equal(parseRank("-1"), null);
  assert.equal(parseRank("1.5"), null);
  assert.equal(parseRank("abc"), null);
  assert.equal(parseRank("100"), null);
});

test("parseTodos: 예전에 저장된 '철의 길' 문구는 '강철의 길'로 고쳐 읽는다", () => {
  const out = parseTodos([{ id: "a", text: "철의 길 보상 교환", repeat: "weekly" }, { id: "b", text: "철의 길 파밍", repeat: "once" }]);
  assert.equal(out[0].text, "강철의 길 보상 교환");
  assert.equal(out[1].text, "철의 길 파밍"); // 직접 쓴 다른 문구는 그대로
});

test("평판작: 일일 한도는 16,000 + 랭크 × 500, 랭크 입력은 0~50 으로 정리한다", () => {
  assert.equal(standingCap(0), 16000);
  assert.equal(standingCap(30), 31000);
  assert.equal(standingCap(34), 33000); // 전설 4 (MR 34)
  assert.equal(standingCap(999), 41000); // 50 으로 제한
  assert.equal(parseMr("12"), 12);
  assert.equal(parseMr("-3"), 0);
  assert.equal(parseMr("abc"), 30);
  assert.equal(parseMr(""), 30);
  assert.equal(parseMr(null), 30);
  assert.equal(parseMr("12.6"), 13);
});

test("평판작 기본 항목: 없는 것만 채우고, 팩션 신디케이트는 넣지 않고, 이미 저장된 팩션 항목은 지운다", () => {
  let n = 0;
  const id = () => `id${n++}`;
  const first = addMissingStanding([], id);
  assert.equal(first.length, STANDING_SYNDICATES.length);
  assert.equal(first.length, 11);
  assert.ok(first.every((t) => t.repeat === "daily" && !t.done && isStanding(t)));
  assert.equal(new Set(first.map((t) => t.id)).size, first.length);
  const names = first.map((t) => todoText(t, 30)).join("|");
  for (const gone of ["스틸 메리디안", "아비터즈 오브 헥시스", "세팔론 수다", "페린 시퀀스", "레드 베일", "뉴 로카"]) {
    assert.ok(!names.includes(gone), gone);
  }

  const mine: Todo = { id: "x", text: "내 할 일", repeat: "once", done: false, doneAt: null };
  const partial = addMissingStanding([mine, ...first.slice(0, 5)], id);
  assert.equal(partial.length, 1 + STANDING_SYNDICATES.length); // 이미 있는 5개는 중복 없이
  assert.equal(addMissingStanding(first, id), first); // 다 있으면 같은 배열

  // 모든 신디케이트가 같은 한도를 쓰므로 항목마다 한도가 붙고, 랭크를 바꾸면 같이 바뀐다.
  const ostron = first.find((t) => t.ref === "standing:ostron")!;
  assert.equal(todoText(ostron, 30), "평판작: 오스트론 (일일 한도 31,000)");
  assert.equal(todoText(ostron, 0), "평판작: 오스트론 (일일 한도 16,000)");
  assert.ok(first.every((t) => /\(일일 한도 31,000\)$/.test(todoText(t, 30))));
  assert.equal(todoText(mine, 30), "내 할 일");

  // 예전에 저장된 팩션 항목은 불러올 때 지운다. 나머지와 직접 쓴 항목은 그대로.
  const old: Todo[] = [
    mine,
    ...first.slice(0, 2),
    { id: "o1", text: "평판작: 스틸 메리디안 (일일 한도 31,000)", repeat: "daily", done: true, doneAt: 1, ref: "standing:steel_meridian" },
    { id: "o2", text: "평판작: 뉴 로카", repeat: "daily", done: false, doneAt: null, ref: "standing:new_loka" },
  ];
  const cleaned = dropRetiredStanding(old);
  assert.deepEqual(cleaned.map((t) => t.id), ["x", first[0].id, first[1].id]);
  assert.equal(dropRetiredStanding(first), first); // 지울 게 없으면 같은 배열

  // 저장했다 불러와도 ref 가 유지된다.
  const back = parseTodos(JSON.parse(JSON.stringify(first)));
  assert.equal(back.length, first.length);
  assert.ok(back.every((t) => isStanding(t)));
});

test("판매자 상태 필터: 게임 중만 남기거나 전체를 그대로 둔다", () => {
  const o = (platinum: number, status: string | null) => ({ platinum, quantity: 1, rank: null, seller: "x", status });
  const orders = [o(10, "ingame"), o(11, "online"), o(12, "ingame"), o(13, null)];
  assert.deepEqual(filterByStatus(orders, "ingame").map((x) => x.platinum), [10, 12]);
  assert.equal(filterByStatus(orders, "any"), orders); // 전체는 같은 배열
  assert.deepEqual(filterByStatus([o(5, "online")], "ingame"), []);
  assert.equal(parseStatus("ingame"), "ingame");
  assert.equal(parseStatus("any"), "any");
  assert.equal(parseStatus(null), "any"); // 기본값은 호출하는 쪽이 정한다
  assert.equal(parseStatus("weird", "ingame"), "ingame");
  assert.equal(parseStatus(null, "ingame"), "ingame");
});

test("주기: 끝 시각이 지나면 고정된 길이로 지금 상태를 계산한다", () => {
  const t0 = Date.parse("2026-12-05T00:00:00Z");
  const cold = { key: "cold", label: "추움", nextLabel: "따뜻함", expiry: t0 };
  // 포르투나: 추움이 끝난 뒤 따뜻함 400초
  const a = advanceCycle(cold, "vallis", t0 + 100_000);
  assert.equal(a.key, "warm");
  assert.equal(a.expiry, t0 + 400_000);
  assert.equal(a.nextLabel, "추움");
  // 따뜻함(400초)과 추움(1200초)을 지나 다시 따뜻함으로: 총 1600초 뒤
  const b = advanceCycle(cold, "vallis", t0 + 1_700_000);
  assert.equal(b.key, "warm");
  assert.equal(b.expiry, t0 + 2_000_000);
  // 아직 안 끝났으면 그대로
  const keep = { ...cold, expiry: t0 + 5_000 };
  assert.equal(advanceCycle(keep, "vallis", t0), keep);
  // 길이를 모르는 주기는 그대로
  const z = { key: "corpus", label: "코퍼스", nextLabel: "그리니어", expiry: t0 };
  assert.equal(advanceCycle(z, "zariman", t0 + 1000), z);
  // 캠비온: 파스(100분) 끝나면 봄(50분)
  const f = advanceCycle({ key: "fass", label: "파스", nextLabel: "봄", expiry: t0 }, "cambion", t0 + 1000);
  assert.equal(f.key, "vome");
  assert.equal(f.label, "봄");
  assert.equal(f.expiry, t0 + 50 * 60_000);
});

test("조사: 받침에 맞게 으로/로를 붙인다", () => {
  assert.equal(withEuro("봄"), "봄으로");
  assert.equal(withEuro("파스"), "파스로");
  assert.equal(withEuro("밤"), "밤으로");
  assert.equal(withEuro("낮"), "낮으로");
  assert.equal(withEuro("따뜻함"), "따뜻함으로");
  assert.equal(withEuro("추움"), "추움으로");
  assert.equal(withEuro("그리니어"), "그리니어로");
  assert.equal(withEuro("Fass"), "Fass(으)로");
});

test("금고 표 읽기: 영구 해제 표는 빼고, ☑ 는 리서전스로 본다", () => {
  const html = `<table><tr><th>Item Name</th><th>Initial Vaulting (YYYY-MM-DD)</th><th>Last Resurgence</th><th>Item Type</th><th>Current Status</th></tr>
    <tr><td><a href="/w/Frost_Prime">Frost Prime</a></td><td>2015-03-24</td><td>2026-02-12</td><td>Warframe</td><td>☒</td></tr>
    <tr><td><img src="x.png"> Hydroid Prime</td><td>2019-07-06</td><td>2026-11-26</td><td>Warframe</td><td>☑</td></tr>
    <tr><td>Silva &amp; Aegis Prime</td><td>2019-01-01</td><td></td><td>Weapon (Melee)</td><td>☒</td></tr></table>
    <table><tr><th>Item Name</th><th>Initial Vaulting</th><th>Last Resurgence</th><th>Permanent Unvaulting Update</th><th>Item Type</th><th>Current Status</th></tr>
    <tr><td>Nyx Prime</td><td>2016-08-23</td><td>2026-05-14</td><td>Update 29.10</td><td>Warframe</td><td>☒</td></tr></table>`;
  const v = parseVault(html);
  assert.equal(v.size, 4);
  assert.equal(v.get("nyx prime"), "permanent");
  assert.equal(v.get("frost prime"), "vaulted");
  assert.equal(v.get("hydroid prime"), "resurgence");
  assert.equal(v.get("silva & aegis prime"), "vaulted");
  assert.equal(parseVault("<p>no table</p>").size, 0);
  assert.equal(primeKey("Frost Prime Set"), "frost prime");
});

test("프라임 현황: 금고 목록으로 얻을 수 있는 세트만 분류한다", () => {
  const mk = (slug: string, nameEn: string, tags: string[], tradable = true) =>
    ({ slug, nameKo: nameEn, nameEn, tags, thumb: null, wikiLink: null, ducats: null, tradable, vaulted: null, reqMasteryRank: null, maxRank: null }) as never;
  const items = [
    mk("nyx_prime_set", "Nyx Prime Set", ["set", "prime", "warframe"]), // 금고 표에 없음 → 릴릭
    mk("frost_prime_set", "Frost Prime Set", ["set", "prime", "warframe"]), // 금고
    mk("hydroid_prime_set", "Hydroid Prime Set", ["set", "prime", "warframe"]), // 리서전스
    mk("valkyr_prime_set", "Valkyr Prime Set", ["set", "prime", "warframe"]), // 영구 해제(레일잭)
    mk("braton_prime_set", "Braton Prime Set", ["set", "prime", "primary"]),
    mk("carrier_prime_set", "Carrier Prime Set", ["set", "prime", "sentinel"]),
    mk("x_prime_set", "X Prime Set", ["set", "prime", "melee"], false), // 거래 불가 제외
    mk("frost_prime_blueprint", "Frost Prime Blueprint", ["prime", "blueprint"]), // 세트 아님
  ];
  const vault = new Map<string, VaultStatus>([
    ["frost prime", "vaulted"],
    ["hydroid prime", "resurgence"],
    ["valkyr prime", "permanent"],
  ]);
  const r = obtainablePrimes(items, vault);
  assert.equal(r.total, 6);
  assert.equal(r.open, 5);
  assert.equal(r.vaulted, 1);
  assert.deepEqual(r.groups.map((g) => [g.id, g.entries.length]), [["warframe", 3], ["weapon", 1], ["companion", 1]]);
  assert.equal(r.groups[0].entries.find((e) => e.item.slug === "hydroid_prime_set")?.via, "resurgence");
  assert.equal(r.groups[0].entries.find((e) => e.item.slug === "valkyr_prime_set")?.via, "railjack");
  assert.deepEqual([...obtainableSlugs(items, vault)].sort(), ["braton_prime_set", "carrier_prime_set", "hydroid_prime_set", "nyx_prime_set", "valkyr_prime_set"]);
  assert.equal(primeGroupOf({ tags: ["set", "prime"] }), "other");
});

test("현상금 번역: 중복 보상을 줄이고, 영어만 모아 번역하며, browse.wf 판은 건드리지 않는다", () => {
  const boards = normalizeBounties([
    { syndicate: "Ostrons", jobs: [{ type: "Cull the Enemy", rewardPool: ["50 Endo", "Aya", "50 Endo", "Aya"] }] },
  ]);
  assert.deepEqual(boards[0].jobs[0].rewards, ["50 Endo", "Aya"]);
  const all = [...boards, { area: "zariman" as const, expiry: null, source: "browsewf" as const, jobs: [{ type: "Hold Fast", levels: null, minMr: null, rewards: [], standing: null }] }];
  assert.deepEqual(collectBountyTexts(all).sort(), ["50 Endo", "Aya", "Cull the Enemy"]);
  const out = applyBountyTranslations(all, new Map([["Cull the Enemy", "적 소탕"], ["Aya", "아야"]]));
  assert.equal(out[0].jobs[0].type, "적 소탕");
  assert.deepEqual(out[0].jobs[0].rewards, ["50 Endo", "아야"]); // 표에 없으면 영어 그대로
  assert.equal(out[1].jobs[0].type, "Hold Fast");
  assert.equal(applyBountyTranslations(all, new Map()), all);
});

test("공식 사전 번역: 이름은 사전에서 찾고, 수량 접두어는 보존하고, 못 찾으면 null", () => {
  const enKo = buildEnKoMap(
    { a: "Endo", b: "Cryotic", c: "Gara Chassis Blueprint", d: "Long <b>x</b>", e: "Nokey" },
    { a: "엔도", b: "크라이오틱", c: "가라 섀시 설계도", d: "무시" },
  );
  assert.equal(enKo.size, 3); // 서식 표시가 있는 것과 한국어가 없는 것은 제외
  assert.equal(translateByDict("Gara Chassis Blueprint", enKo), "가라 섀시 설계도");
  assert.equal(translateByDict("50 Endo", enKo), "50 엔도");
  assert.equal(translateByDict("100X Cryotic", enKo), "100X 크라이오틱");
  assert.equal(translateByDict("Endos", enKo), "엔도"); // 복수형
  assert.equal(translateByDict("Pressure Point", enKo), null);
});

let failed = 0;
for (const [name, fn] of tests) {
  try {
    fn();
    console.log(`ok   ${name}`);
  } catch (e) {
    failed += 1;
    console.error(`FAIL ${name}\n     ${(e as Error).message}`);
  }
}
console.log(`\n${tests.length - failed}/${tests.length} passed`);
process.exit(failed ? 1 : 0);
