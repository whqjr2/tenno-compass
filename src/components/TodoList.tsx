"use client";

import { useEffect, useRef, useState } from "react";
import {
  addMissingStanding,
  applyResets,
  DEFAULT_MR,
  dropRetiredStanding,
  isStanding,
  MAX_MR,
  parseMr,
  parseTodos,
  standingCap,
  STANDING_SYNDICATES,
  todoText,
  type Repeat,
  type Todo,
} from "@/lib/todo";

const STORAGE_KEY = "tenno-todos-v1";
const MR_KEY = "tenno-mr-v1";
/** 평판작을 기본으로 한 번 채웠는지. 지운 항목이 다시 생기지 않게 한 번만 채운다 */
const SEEDED_KEY = "tenno-todos-standing-seeded-v1";

const REPEAT_LABEL: Record<Repeat, string> = { once: "한 번", daily: "매일", weekly: "매주" };

const PRESETS: { text: string; repeat: Repeat }[] = [
  { text: "나이트웨이브 주간 임무", repeat: "weekly" },
  { text: "아르콘 사냥", repeat: "weekly" },
  { text: "강철의 길 보상 교환", repeat: "weekly" },
];

function newId(): string {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

/** 내 브라우저에만 저장되는 할 일 목록. 일일·주간 항목은 초기화 시각이 지나면 자동으로 체크가 풀린다. */
export default function TodoList() {
  const [todos, setTodos] = useState<Todo[]>([]);
  const [ready, setReady] = useState(false);
  const [text, setText] = useState("");
  const [repeat, setRepeat] = useState<Repeat>("once");
  const [mrInput, setMrInput] = useState(String(DEFAULT_MR)); // 입력 중에는 비워 둘 수도 있어서 문자열로 둔다
  const mr = parseMr(mrInput);
  const todosRef = useRef(todos);
  todosRef.current = todos;

  useEffect(() => {
    let loaded: Todo[] = [];
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) loaded = dropRetiredStanding(applyResets(parseTodos(JSON.parse(raw)), Date.now()));
      const savedMr = window.localStorage.getItem(MR_KEY);
      if (savedMr !== null) setMrInput(String(parseMr(savedMr)));
      // 처음 열었을 때(또는 이 기능이 생기기 전부터 쓰던 사람) 평판작을 기본으로 채운다. 한 번만.
      if (window.localStorage.getItem(SEEDED_KEY) === null) {
        loaded = addMissingStanding(loaded, newId);
        window.localStorage.setItem(SEEDED_KEY, "1");
      }
    } catch {
      // 저장소를 못 읽으면 빈 목록으로 시작한다.
    }
    setTodos(loaded);
    setReady(true);

    // 탭을 켜 둔 채 초기화 시각이 지나는 경우를 위해 1분마다 확인한다.
    const timer = window.setInterval(() => {
      const next = applyResets(todosRef.current, Date.now());
      if (next !== todosRef.current) setTodos(next);
    }, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!ready) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(todos));
    } catch {
      // 저장하지 못해도 화면에서는 계속 쓸 수 있다.
    }
  }, [todos, ready]);

  const changeMr = (value: string) => {
    setMrInput(value);
    if (value.trim() === "") return; // 비우는 중에는 저장하지 않는다
    try {
      window.localStorage.setItem(MR_KEY, String(parseMr(value)));
    } catch {
      // 저장하지 못해도 화면에서는 계속 쓸 수 있다.
    }
  };

  const add = (t: string, r: Repeat) => {
    const trimmed = t.trim().slice(0, 100);
    if (!trimmed) return;
    setTodos((prev) =>
      prev.some((x) => x.text === trimmed && x.repeat === r)
        ? prev
        : [...prev, { id: newId(), text: trimmed, repeat: r, done: false, doneAt: null }],
    );
  };

  const toggle = (id: string) =>
    setTodos((prev) =>
      prev.map((t) =>
        t.id === id ? { ...t, done: !t.done, doneAt: t.done ? null : Date.now() } : t,
      ),
    );

  const remove = (id: string) => setTodos((prev) => prev.filter((t) => t.id !== id));

  const standing = todos.filter(isStanding);
  const others = todos.filter((t) => !isStanding(t));
  const standingDone = standing.filter((t) => t.done).length;
  const remaining = todos.filter((t) => !t.done).length;
  const missingPresets = PRESETS.filter((p) => !todos.some((t) => t.text === p.text));

  const renderItem = (t: Todo) => {
    const label = todoText(t, mr);
    return (
      <li key={t.id} className={t.done ? "todo-item done" : "todo-item"}>
        <label>
          <input type="checkbox" checked={t.done} onChange={() => toggle(t.id)} />
          <span>{label}</span>
        </label>
        {t.repeat !== "once" && <span className="tag">{REPEAT_LABEL[t.repeat]}</span>}
        <button type="button" className="button" onClick={() => remove(t.id)} aria-label={`${label} 삭제`}>
          삭제
        </button>
      </li>
    );
  };

  return (
    <section className="card todo">
      <h2>
        할 일 목록{" "}
        {ready && todos.length > 0 && (
          <span className="muted small">
            ({todos.length - remaining}/{todos.length} 완료)
          </span>
        )}
      </h2>

      <form
        className="todo-form"
        onSubmit={(e) => {
          e.preventDefault();
          add(text, repeat);
          setText("");
        }}
      >
        <input
          type="text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="예: 시터스 현상금 5개, 올림푸스 파밍"
          aria-label="할 일"
          maxLength={100}
        />
        <select value={repeat} onChange={(e) => setRepeat(e.target.value as Repeat)} aria-label="반복">
          {(Object.keys(REPEAT_LABEL) as Repeat[]).map((r) => (
            <option key={r} value={r}>
              {REPEAT_LABEL[r]}
            </option>
          ))}
        </select>
        <button type="submit" className="button primary">
          추가
        </button>
      </form>

      {ready && todos.length === 0 && <p className="muted">아직 할 일이 없습니다. 아래 추천을 눌러 보세요.</p>}

      <ul className="todo-list">{others.map(renderItem)}</ul>

      {ready && (
        <details className="todo-group" open>
          <summary>
            <strong>평판작</strong>{" "}
            <span className="muted small">
              ({standingDone}/{standing.length} 완료 · 매일 초기화)
            </span>
          </summary>
          <p className="todo-mr">
            <label>
              내 마스터리 랭크{" "}
              <input
                type="number"
                min={0}
                max={MAX_MR}
                value={mrInput}
                onChange={(e) => changeMr(e.target.value)}
                onBlur={() => setMrInput(String(mr))}
                aria-label="마스터리 랭크"
                style={{ width: "5em" }}
              />
            </label>{" "}
            <span className="muted small">
              → 신디케이트별 일일 평판 한도 <strong>{standingCap(mr).toLocaleString("ko-KR")}</strong> (16,000 + 랭크 ×
              500). 전설 랭크는 31부터 셉니다.
            </span>
          </p>
          {standing.length === 0 && <p className="muted small">평판작 항목을 모두 지웠습니다.</p>}
          <ul className="todo-list">{standing.map(renderItem)}</ul>
          {standing.length < STANDING_SYNDICATES.length && (
            <button type="button" className="button" onClick={() => setTodos((prev) => addMissingStanding(prev, newId))}>
              빠진 평판작 다시 채우기
            </button>
          )}
        </details>
      )}

      {ready && missingPresets.length > 0 && (
        <p className="todo-presets">
          <span className="muted small">추천: </span>
          {missingPresets.map((p) => (
            <button key={p.text} type="button" className="button" onClick={() => add(p.text, p.repeat)}>
              + {p.text}
            </button>
          ))}
        </p>
      )}

      <p className="muted small">
        이 브라우저에만 저장됩니다. 매일·매주 항목은 게임의 초기화 기준(UTC 0시 = 한국 시간 오전 9시,
        주간은 월요일)에 맞춰 체크가 풀립니다. 실제 게임의 초기화 시각은 콘텐츠마다 다를 수 있습니다.
      </p>
    </section>
  );
}
