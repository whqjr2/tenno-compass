/**
 * 할 일 목록의 반복 초기화 규칙. 워프레임의 일일·주간 초기화 기준인 UTC 0시(한국 시간 오전 9시)를 쓴다.
 * 월요일 UTC 0시에 주간 초기화.
 */

export type Repeat = "once" | "daily" | "weekly";

export interface Todo {
  id: string;
  text: string;
  repeat: Repeat;
  done: boolean;
  /** 완료한 시각 (ms) */
  doneAt: number | null;
  /** 기본 제공 항목의 식별자 (예: "standing:steel_meridian"). 직접 추가한 항목에는 없다 */
  ref?: string;
}

const DAY = 24 * 60 * 60 * 1000;

/** 같은 값이면 같은 초기화 주기에 속한다. (1970-01-01 은 목요일이라 월요일은 4일 + 7n) */
export function periodKey(repeat: Repeat, t: number): number {
  const days = Math.floor(t / DAY);
  if (repeat === "daily") return days;
  if (repeat === "weekly") return Math.floor((days - 4) / 7);
  return 0;
}

/** 반복 항목 중 완료한 뒤 초기화 시각을 지난 것은 미완료로 되돌린다. */
export function applyResets(todos: Todo[], now: number): Todo[] {
  let changed = false;
  const next = todos.map((t) => {
    if (t.repeat === "once" || !t.done || t.doneAt === null) return t;
    if (periodKey(t.repeat, t.doneAt) === periodKey(t.repeat, now)) return t;
    changed = true;
    return { ...t, done: false, doneAt: null };
  });
  return changed ? next : todos;
}

/** 예전에 저장된 문구를 올바른 이름으로 바꾼다. (이미 목록에 추가해 둔 항목도 고쳐진다) */
const LEGACY_TEXT: Record<string, string> = {
  "철의 길 보상 교환": "강철의 길 보상 교환",
};

/** 저장소에서 읽은 값을 검사해 안전한 할 일 목록으로 바꾼다. */
export function parseTodos(raw: unknown): Todo[] {
  if (!Array.isArray(raw)) return [];
  const out: Todo[] = [];
  for (const e of raw) {
    if (typeof e !== "object" || e === null) continue;
    const o = e as Record<string, unknown>;
    if (typeof o.id !== "string" || typeof o.text !== "string" || !o.text.trim()) continue;
    const repeat: Repeat = o.repeat === "daily" || o.repeat === "weekly" ? o.repeat : "once";
    const doneAt = typeof o.doneAt === "number" && Number.isFinite(o.doneAt) ? o.doneAt : null;
    out.push({
      id: o.id,
      text: LEGACY_TEXT[o.text.trim()] ?? o.text.trim().slice(0, 100),
      repeat,
      done: o.done === true && (repeat === "once" || doneAt !== null),
      doneAt: o.done === true ? doneAt : null,
      ...(typeof o.ref === "string" && o.ref.length <= 60 ? { ref: o.ref } : {}),
    });
    if (out.length >= 100) break;
  }
  return out;
}

// ---- 평판작(신디케이트 일일 평판) ----

export interface StandingSyndicate {
  ref: string;
  /** 게임 안 한국어 이름 */
  name: string;
}

/**
 * 하루에 얻을 수 있는 평판에 한도가 있는 신디케이트. 이름은 게임 번역 사전 기준.
 * 팩션 신디케이트(스틸 메리디안·아비터즈 오브 헥시스·세팔론 수다·페린 시퀀스·레드 베일·뉴 로카)는 빼기로 했다.
 * 주간 초기화인 주둔지(칼의 수비대)와 PvP 콘클레이브도 제외했다.
 */
export const STANDING_SYNDICATES: StandingSyndicate[] = [
  { ref: "standing:simaris", name: "세팔론 시마리스" },
  { ref: "standing:ostron", name: "오스트론" },
  { ref: "standing:quills", name: "퀼" },
  { ref: "standing:solaris_united", name: "솔라리스 연합" },
  { ref: "standing:vox_solaris", name: "복스 솔라리스" },
  { ref: "standing:ventkids", name: "벤트키드" },
  { ref: "standing:entrati", name: "엔트라티" },
  { ref: "standing:necraloid", name: "네크랄로이드" },
  { ref: "standing:holdfasts", name: "사수자들" },
  { ref: "standing:cavia", name: "카비아" },
  { ref: "standing:hex", name: "헥스" },
];

/** 예전에 기본으로 채웠다가 뺀 항목. 이미 저장된 목록에서도 지운다. */
const RETIRED_STANDING_REFS = new Set([
  "standing:steel_meridian",
  "standing:arbiters_of_hexis",
  "standing:cephalon_suda",
  "standing:perrin_sequence",
  "standing:red_veil",
  "standing:new_loka",
]);

export function dropRetiredStanding(todos: Todo[]): Todo[] {
  return todos.some((t) => t.ref && RETIRED_STANDING_REFS.has(t.ref))
    ? todos.filter((t) => !(t.ref && RETIRED_STANDING_REFS.has(t.ref)))
    : todos;
}

export const DEFAULT_MR = 30;
export const MAX_MR = 50;

/** 마스터리 랭크 입력을 0~50 정수로 정리한다. 이상한 값이면 기본값 */
export function parseMr(raw: unknown): number {
  const n = typeof raw === "string" && raw.trim() !== "" ? Number(raw) : raw;
  if (typeof n !== "number" || !Number.isFinite(n)) return DEFAULT_MR;
  return Math.min(MAX_MR, Math.max(0, Math.round(n)));
}

/** 신디케이트 하나당 하루에 얻을 수 있는 평판 한도 (신디케이트마다 따로 계산되고, 크기는 모두 같다): 16,000 + 마스터리 랭크 × 500 (UTC 0시 초기화, 공식 위키 기준) */
export function standingCap(mr: number): number {
  return 16000 + 500 * parseMr(mr);
}

export const isStanding = (t: Todo): boolean => t.ref?.startsWith("standing:") === true;

const withCommas = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ",");

/** 화면에 보여 줄 문구. 기본 평판작에는 마스터리 랭크에 따른 일일 한도를 붙인다. */
export function todoText(t: Todo, mr: number): string {
  const s = t.ref ? STANDING_SYNDICATES.find((x) => x.ref === t.ref) : undefined;
  return s ? `평판작: ${s.name} (일일 한도 ${withCommas(standingCap(mr))})` : t.text;
}

/** 없는 평판작 항목을 매일 반복으로 채운다. 이미 있는 항목은 건드리지 않는다. */
export function addMissingStanding(todos: Todo[], newId: () => string): Todo[] {
  const have = new Set(todos.map((t) => t.ref).filter(Boolean));
  const add: Todo[] = STANDING_SYNDICATES.filter((s) => !have.has(s.ref)).map((s) => ({
    id: newId(),
    text: `평판작: ${s.name}`,
    repeat: "daily" as Repeat,
    done: false,
    doneAt: null,
    ref: s.ref,
  }));
  return add.length > 0 ? [...todos, ...add] : todos;
}
