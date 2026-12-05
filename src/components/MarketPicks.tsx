"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { Pick } from "@/lib/picks";
import ItemThumb from "./ItemThumb";

export type PickKind = "prime" | "mod";

const KINDS: { id: PickKind; label: string; noun: string; eta: string }[] = [
  { id: "prime", label: "프라임 세트", noun: "프라임 세트", eta: "1분 가까이" },
  { id: "mod", label: "모드", noun: "희귀·전설 모드", eta: "5분 정도" },
];

interface PicksState {
  status: "idle" | "queued" | "running" | "ready" | "error";
  done: number;
  total: number;
  at: number | null;
  skipped: number;
  picks: Pick[];
  error: string | null;
  filterFailed?: boolean;
}

const pct = (x: number) => `${x >= 0 ? "+" : ""}${x.toFixed(1)}%`;

export default function MarketPicks() {
  const [kind, setKind] = useState<PickKind>("prime");
  const [state, setState] = useState<PicksState | null>(null);
  const [failed, setFailed] = useState(false);
  const [obtainable, setObtainable] = useState(true); // 프라임 세트: 지금 얻을 수 있는 것만 (기본)
  const onlyOpen = kind === "prime" && obtainable;

  // 계산 중이면 2초마다, 끝났으면 10분마다 다시 받아 온다.
  useEffect(() => {
    let alive = true;
    let timer: number | undefined;
    setState(null);
    const load = async () => {
      try {
        const res = await fetch(`/api/market-picks?kind=${kind}${onlyOpen ? "&obtainable=1" : ""}`, { cache: "no-store" });
        if (!res.ok) throw new Error();
        const s = (await res.json()) as PicksState;
        if (!alive) return;
        setState(s);
        setFailed(false);
        timer = window.setTimeout(load, s.status === "ready" ? 600_000 : 2000);
      } catch {
        if (!alive) return;
        setFailed(true);
        timer = window.setTimeout(load, 5000);
      }
    };
    load();
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [kind, onlyOpen]);

  const info = KINDS.find((k) => k.id === kind)!;
  const tabs = (
    <div className="tabs" role="tablist">
      {KINDS.map((k) => (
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
      {kind === "prime" && (
        <label className="check" style={{ marginLeft: 8, display: "inline-flex", gap: 6, alignItems: "center" }}>
          <input type="checkbox" checked={obtainable} onChange={(e) => setObtainable(e.target.checked)} />
          지금 얻을 수 있는 것만
        </label>
      )}
    </div>
  );

  if (!state)
    return (
      <div>
        {tabs}
        <p className="muted">{failed ? "서버에 연결하지 못했습니다. 다시 시도하는 중…" : "불러오는 중…"}</p>
      </div>
    );
  if (state.status === "error")
    return (
      <div>
        {tabs}
        <p className="error">{state.error ?? "추천을 계산하지 못했습니다."}</p>
      </div>
    );

  const progress = state.total > 0 ? Math.round((state.done / state.total) * 100) : 0;
  const loading = state.status !== "ready";

  return (
    <div>
      {tabs}
      {loading && (
        <div className="card">
          <p>
            {state.status === "queued"
              ? "분석 순서를 바꾸는 중… 잠시 뒤 이어서 시작합니다. (요청 제한 때문에 한 번에 한 종류씩 분석합니다)"
              : `시세 기록을 분석하는 중… ${state.done}/${state.total || "?"} (${progress}%)`}
          </p>
          <progress value={state.done} max={state.total || 1} style={{ width: "100%" }} />
          <p className="muted small">
            warframe.market 은 요청을 초당 3번까지만 받아서, 처음 한 번은 {info.eta} 걸립니다. 아래 목록은 지금까지 분석한
            것 중 상위이며 계속 바뀝니다. 한 번 끝나면 3시간 동안 바로 보여 줍니다.
          </p>
        </div>
      )}

      {state.picks.length > 0 && (
        <>
          <p className="muted small">
            {info.noun} {state.done - state.skipped}개를 분석했습니다
            {state.skipped > 0 && ` (거래가 뜸하거나 너무 싸거나 기록이 부족한 ${state.skipped}개는 제외)`}
            {state.at ? ` · ${new Date(state.at).toLocaleTimeString("ko-KR")} 기준` : " · 분석 중"}
          </p>
          <ol className="pick-list">
            {state.picks.map((p, i) => (
              <li key={p.slug} className="card pick">
                <div className="pick-head">
                  <span className="pick-rank">{i + 1}</span>
                  <ItemThumb thumb={p.thumb} size={48} />
                  <div className="pick-title">
                    <Link href={`/item/${p.slug}`}>
                      {p.nameKo}
                      {p.rank !== null && (
                        <span className="tag" style={{ marginLeft: 8 }}>
                          {p.rank === 0 ? "랭크 0" : `풀랭크 (${p.rank})`}
                        </span>
                      )}
                    </Link>
                    <span className="cell-en">{p.nameEn}</span>
                  </div>
                  <div className="pick-score" title="점수 구성: 평균 대비 가격 40 · 거래량 25 · 안정성 20 · 추세 15">
                    {p.score}
                    <span className="muted small">점</span>
                  </div>
                </div>
                <div className="pick-stats">
                  <span>최근 평균 <b>{Math.round(p.recentAvg)}p</b></span>
                  <span>평균 대비 <b>{pct(p.premiumPct)}</b></span>
                  <span>하루 거래 <b>{Math.round(p.volumePerDay)}건</b></span>
                  <span>전주 대비 <b>{pct(p.trendPct)}</b></span>
                </div>
                <ul className="pick-reasons muted small">
                  {p.reasons.map((r, j) => (
                    <li key={j}>{r}</li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        </>
      )}

      {state.error && state.picks.length > 0 && <p className="notice">갱신 중 문제가 있어 이전 결과를 보여 줍니다: {state.error}</p>}
      {onlyOpen && state.filterFailed && (
        <p className="notice">금고 목록을 위키에서 받지 못해 "얻을 수 있는 것만" 필터를 적용하지 못했습니다. 전체를 보여 주고 있습니다.</p>
      )}
      {onlyOpen && state.picks.length === 0 && state.status === "ready" && (
        <p className="notice">지금 얻을 수 있는 프라임 세트 중 조건에 맞는 게 없습니다. "지금 얻을 수 있는 것만"을 끄면 전체를 볼 수 있습니다.</p>
      )}
      <p className="muted small">
        {onlyOpen && "‘얻을 수 있는’ 기준은 Warframe Wiki 의 Prime Vault 표이며, 금고에 있어도 지금 프라임 리서전스로 팔고 있으면 포함합니다. "}
        참고용 정보입니다. 시세는 거래자들이 호가를 바꾸면 금방 변하므로, 실제로 올리기 전에 아이템 페이지에서 현재 주문을
        확인하세요. 점수는 평균 대비 가격(40), 거래량(25), 가격 안정성(20), 최근 추세(15)를 합친 값입니다. 모드는 랭크 0과 풀랭크의 시세가 달라서 둘을 따로 계산해 점수가 높은 쪽을 보여 줍니다. 평균가 10p 미만은 제외합니다. 데이터 출처:
        warframe.market 일별 통계 (최근 90일).
      </p>
    </div>
  );
}
