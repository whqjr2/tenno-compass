"use client";

import { useEffect, useRef, useState } from "react";
import { wikiSearchUrl } from "@/lib/wiki";
import { advanceCycle, withEuro } from "@/lib/worldstate-normalize";
import type { BountyBoard, Cycle, FieldArea, WorldState } from "@/types";

const AREA_NAME: Record<FieldArea, { title: string; sub: string }> = {
  cetus: { title: "시터스", sub: "에이도론 평원" },
  vallis: { title: "포르투나", sub: "오브 발리스" },
  cambion: { title: "데이모스", sub: "캠비온 드리프트" },
  zariman: { title: "자리만", sub: "자리만 10-0" },
  sanctum: { title: "해부의 성역", sub: "카비아" },
  hollvania: { title: "홀바니아", sub: "헥스" },
};

const REFRESH_MS = 60_000;

/**
 * 게임 서버(worldState)가 현상금 목록을 공개 데이터로 내려주지 않는 곳.
 * (게임 서버 원본에도 이 조합들은 Jobs 없이 Seed 만 있어서, 어떤 외부 API 로도 목록을 알 수 없다.)
 */
const NO_PUBLIC_JOBS: FieldArea[] = ["zariman", "sanctum", "hollvania"];

const WIKI_QUERY: Partial<Record<FieldArea, string>> = {
  zariman: "Zariman Ten Zero bounties",
  sanctum: "Sanctum Anatomica Cavia bounties",
  hollvania: "Hollvania Hex bounties",
};

function remaining(expiry: number | null, now: number | null): string {
  if (expiry === null || now === null) return "--";
  if (expiry <= now) return "갱신 중…";
  const sec = Math.max(0, Math.floor((expiry - now) / 1000));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}시간 ${pad(m)}분 ${pad(s)}초` : `${pad(m)}분 ${pad(s)}초`;
}

function CycleCard({
  area,
  cycle,
  now,
  board,
  selected,
  onSelect,
}: {
  area: FieldArea;
  cycle: Cycle | null;
  board?: BountyBoard;
  now: number | null;
  selected: boolean;
  onSelect: () => void;
}) {
  const name = AREA_NAME[area];
  // 서버에서 받은 끝 시각이 지났으면 고정된 주기 길이로 지금 상태를 계산한다. (바뀌는 순간에도 "갱신 중…"에 머물지 않음)
  const cyc = cycle && now !== null ? advanceCycle(cycle, area, now) : cycle;
  const left = cyc ? remaining(cyc.expiry, now) : "--";
  return (
    <button
      type="button"
      className={selected ? "card cycle-card cycle-btn selected" : "card cycle-card cycle-btn"}
      aria-pressed={selected}
      onClick={onSelect}
    >
      <p className="muted small">
        {name.title} · {name.sub}
      </p>
      {cyc ? (
        <>
          <p className={`cycle-state cycle-${cyc.key}`}>{cyc.label}</p>
          <p>
            {left === "갱신 중…" ? (
              <strong>갱신 중…</strong>
            ) : (
              <>
                <strong>{left}</strong> 후 {cyc.nextLabel ? `${withEuro(cyc.nextLabel)} 바뀜` : "바뀜"}
              </>
            )}
          </p>
        </>
      ) : board ? (
        <>
          <p className="cycle-state">
            {board.jobs.length > 0 ? `현상금 ${board.jobs.length}개` : "목록 미제공"}
          </p>
          <p>
            갱신까지 <strong>{remaining(board.expiry, now)}</strong>
          </p>
        </>
      ) : (
        <p className="muted">정보 없음</p>
      )}
      <p className="small cycle-hint">{selected ? "현상금 표시 중 ▼" : "눌러서 현상금 보기"}</p>
    </button>
  );
}

function Board({ board, now }: { board: BountyBoard; now: number | null }) {
  const name = AREA_NAME[board.area];
  return (
    <div className="card">
      <h3>
        {name.title} 현상금{" "}
        <span className="muted small">({board.jobs.length}개 · 갱신까지 {remaining(board.expiry, now)})</span>
      </h3>
      {board.jobs.length === 0 ? (
        NO_PUBLIC_JOBS.includes(board.area) ? (
          <div>
            <p>이 지역의 현상금 목록을 지금은 불러오지 못했습니다. (게임 자체는 목록을 공개하지 않고, 대신 쓰는 커뮤니티 데이터 browse.wf 도 응답하지 않았습니다.)</p>
            <p className="muted small">
              잠시 뒤 다시 시도되며, 급하면 게임에서 확인해 주세요. 위 시간은 현상금이 갱신되는 시각입니다.{" "}
              {WIKI_QUERY[board.area] && (
                <a href={wikiSearchUrl(WIKI_QUERY[board.area] as string)} target="_blank" rel="noreferrer">
                  위키에서 이 지역 현상금 정보 찾아보기
                </a>
              )}
            </p>
          </div>
        ) : (
          <p className="muted">현재 표시할 현상금이 없습니다.</p>
        )
      ) : (
        <div className="table-wrap">
          <table className="wiki-table">
            <thead>
              <tr>
                <th>임무</th>
                <th>적 레벨</th>
                <th>{board.source === "browsewf" ? "목표" : "최소 MR"}</th>
                <th>{board.source === "browsewf" ? "비고" : "보상 후보"}</th>
              </tr>
            </thead>
            <tbody>
              {board.jobs.map((j, i) => (
                <tr key={i}>
                  <td>{j.type}</td>
                  <td>{j.levels ? `${j.levels[0]}–${j.levels[1]}` : "-"}</td>
                  <td>{board.source === "browsewf" ? (j.objective ?? "-") : (j.minMr ?? "-")}</td>
                  <td>
                    {board.source === "browsewf" ? (j.ally ? `동료: ${j.ally}` : "-") : j.rewards.length > 0 ? j.rewards.join(", ") : "-"}
                    {j.standing !== null && <span className="cell-en">평판 {j.standing}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {board.source === "browsewf" && (
        <p className="muted small">
          이 목록은 게임이 직접 공개한 정보가 아니라 커뮤니티 사이트(browse.wf)가 시드로 계산한 데이터입니다. 실제 게임과
          다를 수 있습니다.
        </p>
      )}
    </div>
  );
}

type FissureKind = "normal" | "steel" | "railjack";
const FISSURE_KIND: { id: FissureKind; label: string }[] = [
  { id: "normal", label: "일반" },
  { id: "steel", label: "강철의 길" },
  { id: "railjack", label: "레일잭" },
];

function FissureSection({ data, now }: { data: WorldState; now: number | null }) {
  const [kind, setKind] = useState<FissureKind>("normal");
  const list = data.fissures.filter((f) =>
    kind === "railjack" ? f.railjack : kind === "steel" ? !f.railjack && f.steelPath : !f.railjack && !f.steelPath,
  );
  const inc = data.incursions;
  return (
    <div className="grid-2">
      <div className="card">
        <h3>
          보이드 균열 <span className="muted small">({list.length}개)</span>
        </h3>
        <div className="tabs" role="tablist">
          {FISSURE_KIND.map((k) => (
            <button
              key={k.id}
              type="button"
              role="tab"
              aria-selected={kind === k.id}
              className={kind === k.id ? "tab active" : "tab"}
              onClick={() => setKind(k.id)}
            >
              {k.label}
            </button>
          ))}
        </div>
        {list.length === 0 ? (
          <p className="muted">현재 표시할 균열이 없습니다.</p>
        ) : (
          <div className="table-wrap">
            <table className="wiki-table">
              <thead>
                <tr>
                  <th>등급</th>
                  <th>임무</th>
                  <th>위치</th>
                  <th>남은 시간</th>
                </tr>
              </thead>
              <tbody>
                {list.map((f, i) => (
                  <tr key={i}>
                    <td>{f.tier}</td>
                    <td>{f.mission || "-"}</td>
                    <td>
                      {f.node}
                      {f.system && <span className="cell-en">{f.system}</span>}
                    </td>
                    <td>{remaining(f.expiry, now)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="muted small">출처: 게임 공식 월드스테이트 · 이름은 warframe-public-export-plus 사전</p>
      </div>
      <div className="card">
        <h3>
          오늘의 강철의 길 급습{" "}
          {inc && <span className="muted small">(갱신까지 {remaining(inc.expiry, now)})</span>}
        </h3>
        {inc ? (
          <>
            <ul className="plain-list">
              {inc.items.map((m, i) => (
                <li key={i}>
                  <b>
                    {m.mission}
                    {m.faction ? ` - ${m.faction}` : ""}
                  </b>
                  {m.levels && ` (${m.levels[0]}–${m.levels[1]})`} @ {m.node}
                  {m.system && `, ${m.system}`}
                </li>
              ))}
            </ul>
            <p className="muted small">
              게임이 공개하지 않는 정보라 커뮤니티 사이트(browse.wf)가 미리 계산해 둔 목록을 씁니다. 실제와 다를 수 있습니다.
            </p>
          </>
        ) : (
          <p className="muted">오늘의 급습 목록을 불러오지 못했습니다.</p>
        )}
      </div>
    </div>
  );
}

export type WorldView = "field" | "fissure";

export default function WorldStateView({ initial, view }: { initial: WorldState; view: WorldView }) {
  const [data, setData] = useState(initial);
  const [now, setNow] = useState<number | null>(null); // 서버 렌더와 어긋나지 않게 마운트 후에 채운다.
  const [area, setArea] = useState<FieldArea>("cetus");
  const dataRef = useRef(data);
  dataRef.current = data;
  const lastFetch = useRef(Date.now());
  const fetching = useRef(false);

  useEffect(() => {
    setNow(Date.now());
    const tick = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(tick);
  }, []);

  // 1분마다 새로 가져오고, 주기가 끝났는데 값이 그대로면 10초마다 다시 시도한다.
  useEffect(() => {
    const check = window.setInterval(async () => {
      const t = Date.now();
      const d = dataRef.current;
      const expired = [d.cetus, d.vallis, d.cambion, d.zariman].some((c) => c?.expiry != null && c.expiry <= t);
      const since = t - lastFetch.current;
      if (fetching.current || (since < (expired ? 10_000 : REFRESH_MS))) return;
      fetching.current = true;
      lastFetch.current = t;
      try {
        const res = await fetch("/api/worldstate", { cache: "no-store" });
        if (res.ok) setData((await res.json()) as WorldState);
      } catch {
        // 실패하면 기존 값을 그대로 둔다.
      } finally {
        fetching.current = false;
      }
    }, 5000);
    return () => window.clearInterval(check);
  }, []);

  const cycles: Record<FieldArea, Cycle | null> = {
    cetus: data.cetus,
    vallis: data.vallis,
    cambion: data.cambion,
    zariman: data.zariman,
    sanctum: null,
    hollvania: null,
  };
  const board = data.bounties.find((b) => b.area === area);

  return (
    <section className="worldstate">
      {data.errors.length > 0 && <p className="notice">{data.errors.join(" ")}</p>}
      {view === "fissure" ? (
        <>
          <h1>보이드 균열 · 강철의 길 급습</h1>
          <FissureSection data={data} now={now} />
          <p className="muted small">
            출처: 게임 공식 월드스테이트, browse.wf · 실제 게임과 몇 초 차이가 날 수 있습니다.
          </p>
        </>
      ) : (
        <>
      <h1>지금 필드 상태</h1>
      <div className="grid-3">
        {(Object.keys(AREA_NAME) as FieldArea[]).map((a) => (
          <CycleCard
            key={a}
            area={a}
            cycle={cycles[a]}
            board={data.bounties.find((b) => b.area === a)}
            now={now}
            selected={a === area}
            onSelect={() => setArea(a)}
          />
        ))}
      </div>
      {board ? (
        <Board board={board} now={now} />
      ) : (
        <p className="card muted">{AREA_NAME[area].title} 현상금 정보를 불러오지 못했습니다.</p>
      )}
      {data.otherSyndicates.length > 0 && (
        <p className="muted small">
          어느 필드인지 연결하지 못한 현상금 조합: {data.otherSyndicates.join(", ")}
        </p>
      )}
      {data.syndicates.length > 0 && (
        <details className="muted small">
          <summary>받아 온 현상금 조합 목록 (빠진 게 있을 때 확인용)</summary>
          <ul>
            {data.syndicates.map((s, i) => (
              <li key={i}>
                {s.name} — 현상금 {s.jobs}개 → {s.area ? AREA_NAME[s.area].title : "연결 안 됨"}
              </li>
            ))}
          </ul>
        </details>
      )}
      <p className="muted small">
        출처: warframestat.us (비공식 커뮤니티 API), browse.wf · 실제 게임과 몇 초 차이가 날 수 있습니다.
      </p>
        </>
      )}
    </section>
  );
}
