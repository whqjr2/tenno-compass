"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Worker } from "tesseract.js";
import { buildIndex, describeColumns, matchColumns, mergeReads, searchCatalog, matchRewards, REWARD_BAND, type OcrWord, type CatalogItem, type RewardMatch } from "@/lib/relic";
import { formatPrice, usePrices, type PriceState } from "@/lib/usePrices";
import ItemThumb from "./ItemThumb";

type Area = "band" | "full";
type Enhance = "basic" | "local";

const SCAN_GAP_MS = 700;
const CHANGE_LIMIT = 4; // 보상이 안 잡힌 상태에서 다시 읽기 시작하는 화면 변화량
const CHANGE_LIMIT_AFTER_RESULT = 12; // 결과가 있는 상태에서는 큰 변화(다음 보상 화면)일 때만 다시 읽는다
const MIN_MATCHES = 2; // 자동 스캔은 보상이 2개 이상 읽혀야 결과로 인정한다. (잡음 방지)

const sleep = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));

/** 캡처한 화면에서 보상 줄을 잘라 글자 인식에 알맞게 바꾼다. (밝은 글자 → 어두운 글자, 대비 확대) */
/** 주변보다 밝은 픽셀만 글자로 남기는 지역 이진화. 배경이 얼룩덜룩해도 작은 글자가 또렷해진다. */
function localThreshold(gray: Uint8ClampedArray, w: number, h: number, radius: number, offset: number): Uint8ClampedArray {
  const integral = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y += 1) {
    let row = 0;
    for (let x = 0; x < w; x += 1) {
      row += gray[y * w + x];
      integral[(y + 1) * (w + 1) + x + 1] = integral[y * (w + 1) + x + 1] + row;
    }
  }
  const out = new Uint8ClampedArray(w * h);
  for (let y = 0; y < h; y += 1) {
    const ya = Math.max(0, y - radius);
    const yb = Math.min(h, y + radius + 1);
    for (let x = 0; x < w; x += 1) {
      const xa = Math.max(0, x - radius);
      const xb = Math.min(w, x + radius + 1);
      const sum =
        integral[yb * (w + 1) + xb] - integral[ya * (w + 1) + xb] - integral[yb * (w + 1) + xa] + integral[ya * (w + 1) + xa];
      const mean = sum / ((xb - xa) * (yb - ya));
      out[y * w + x] = gray[y * w + x] > mean + offset ? 0 : 255; // 글자 = 검정, 배경 = 흰색
    }
  }
  return out;
}

function prepare(
  source: CanvasImageSource,
  sw: number,
  sh: number,
  area: Area,
  enhance: Enhance = "basic",
): HTMLCanvasElement {
  const x0 = area === "band" ? REWARD_BAND.x0 : 0;
  const x1 = area === "band" ? REWARD_BAND.x1 : 1;
  const y0 = area === "band" ? REWARD_BAND.y0 : 0;
  const y1 = area === "band" ? REWARD_BAND.y1 : 1;
  const cw = Math.round((x1 - x0) * sw);
  const ch = Math.round((y1 - y0) * sh);
  const scale = Math.min(3, Math.max(1, 2400 / cw)); // 띠가 작아서 키워도 빠르다

  const canvas = document.createElement("canvas");
  canvas.width = Math.round(cw * scale);
  canvas.height = Math.round(ch * scale);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return canvas;
  ctx.drawImage(source, x0 * sw, y0 * sh, cw, ch, 0, 0, canvas.width, canvas.height);

  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = img.data;
  const hist = new Array<number>(256).fill(0);
  for (let i = 0; i < d.length; i += 4) {
    const g = Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
    d[i] = g;
    hist[g] += 1;
  }
  const total = d.length / 4;
  let lo = 0;
  let hi = 255;
  for (let acc = 0; lo < 255 && (acc += hist[lo]) < total * 0.02; lo += 1);
  for (let acc = 0; hi > 0 && (acc += hist[hi]) < total * 0.02; hi -= 1);
  const range = Math.max(1, hi - lo);
  for (let i = 0; i < d.length; i += 4) {
    const v = Math.min(255, Math.max(0, ((d[i] - lo) * 255) / range));
    const out = 255 - v;
    d[i] = d[i + 1] = d[i + 2] = out;
    d[i + 3] = 255;
  }
  if (enhance === "local") {
    const gray = new Uint8ClampedArray(total);
    for (let i = 0; i < total; i += 1) gray[i] = 255 - d[i * 4]; // 위에서 반전한 값을 되돌려 원래 밝기로
    const bin = localThreshold(gray, canvas.width, canvas.height, Math.round(canvas.height / 8), 14);
    for (let i = 0; i < total; i += 1) {
      d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = bin[i];
      d[i * 4 + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

/** 화면이 바뀌었는지 보는 작은 지문. (같은 화면이면 글자 인식을 건너뛴다) */
function fingerprint(source: CanvasImageSource, sw: number, sh: number): number[] {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 16;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return [];
  ctx.drawImage(
    source,
    REWARD_BAND.x0 * sw,
    REWARD_BAND.y0 * sh,
    (REWARD_BAND.x1 - REWARD_BAND.x0) * sw,
    (REWARD_BAND.y1 - REWARD_BAND.y0) * sh,
    0,
    0,
    64,
    16,
  );
  const d = ctx.getImageData(0, 0, 64, 16).data;
  const out: number[] = [];
  for (let i = 0; i < d.length; i += 4) out.push(d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11);
  return out;
}

function changed(a: number[] | null, b: number[], limit = CHANGE_LIMIT): boolean {
  if (!a || a.length !== b.length) return true;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff += Math.abs(a[i] - b[i]);
  return diff / a.length > limit;
}

export default function RelicScanner() {
  const [catalog, setCatalog] = useState<CatalogItem[] | null>(null);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [streaming, setStreaming] = useState(false);
  const [auto, setAuto] = useState(false); // false = 수동(버튼), true = 자동
  const [log, setLog] = useState<{ mode: string; secs: string; count: number }[]>([]);
  const autoRef = useRef(auto);
  autoRef.current = auto;
  const [area, setArea] = useState<Area>("band");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("화면 공유를 시작하거나 스크린샷을 붙여 넣어 주세요.");
  const [results, setResults] = useState<RewardMatch[]>([]);
  const [rawText, setRawText] = useState("");
  const [enhance, setEnhance] = useState<Enhance>("basic");
  const [precise, setPrecise] = useState(true); // 보정을 달리해 두 번 읽고 합치기
  const preciseRef = useRef(true);
  preciseRef.current = precise;
  const enhanceRef = useRef<Enhance>("basic");
  enhanceRef.current = enhance;

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const busyRef = useRef(false);
  const lastPrint = useRef<number[] | null>(null); // 마지막으로 글자 인식을 돌린 화면
  const lastSeen = useRef<number[] | null>(null); // 바로 앞 확인 때의 화면 (화면이 멈췄는지 보려고)
  const hadResult = useRef(false);
  const areaRef = useRef<Area>(area);
  areaRef.current = area;

  const index = useMemo(() => (catalog ? buildIndex(catalog) : null), [catalog]);
  const indexRef = useRef(index);
  indexRef.current = index;

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await fetch("/api/catalog");
        const data = (await res.json()) as { items?: CatalogItem[]; error?: string };
        if (!res.ok || !data.items) throw new Error(data.error ?? "아이템 목록을 불러오지 못했습니다.");
        if (alive) setCatalog(data.items);
      } catch (e) {
        if (alive) setCatalogError(e instanceof Error ? e.message : "아이템 목록을 불러오지 못했습니다.");
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const getWorker = useCallback(async (): Promise<Worker> => {
    if (workerRef.current) return workerRef.current;
    setStatus("글자 인식 엔진을 불러오는 중… (처음에는 한국어 데이터를 내려받느라 시간이 걸립니다)");
    const T = await import("tesseract.js");
    const worker = await T.createWorker("kor");
    await worker.setParameters({ tessedit_pageseg_mode: T.PSM.SPARSE_TEXT });
    workerRef.current = worker;
    setStatus("글자 인식 엔진이 준비됐습니다. 화면 공유를 시작하거나 스크린샷을 붙여 넣어 주세요.");
    return worker;
  }, []);

  // 글자 인식 엔진을 미리 불러 둬서, 처음 읽을 때 기다리지 않게 한다.
  useEffect(() => {
    if (index) void getWorker().catch(() => undefined);
  }, [index, getWorker]);

  /** 캔버스/이미지 한 장을 읽어서 결과를 갱신한다. 인식한 보상 수를 돌려준다. */
  const scan = useCallback(
    async (source: CanvasImageSource, sw: number, sh: number, requireMin: boolean) => {
      const idx = indexRef.current;
      if (!idx || busyRef.current) return 0;
      busyRef.current = true;
      setBusy(true);
      try {
        const worker = await getWorker();
        setStatus("보상 이름을 읽는 중…");
        const t0 = performance.now();
        const modes: Enhance[] = preciseRef.current ? ["basic", "local"] : [enhanceRef.current];
        const reads: RewardMatch[][] = [];
        const notes: string[] = [];
        let fullText = "";
        for (const [n, mode] of modes.entries()) {
          if (n > 0) await sleep(150); // 화면이 움직이는 중이었다면 한 번 더 새 화면으로
          const canvas = prepare(source, sw, sh, areaRef.current, mode);
          const { data } = await worker.recognize(canvas);
          const words: OcrWord[] = (data.words ?? []).map((w) => ({
            text: w.text,
            x0: w.bbox.x0,
            y0: w.bbox.y0,
            x1: w.bbox.x1,
            y1: w.bbox.y1,
          }));
          // 칸(열)별로 따로 찾으면 같은 보상이 두 칸에 나와도, 이웃 칸 글자가 섞여도 안전하다.
          const byColumn = matchColumns(words, idx, { width: canvas.width });
          reads.push(byColumn.length > 0 ? byColumn : matchRewards(data.text, idx));
          notes.push(`[${mode === "local" ? "선명(지역 보정)" : "기본"}] ${reads[n].length}개`, ...describeColumns(words, idx));
          fullText += `\n--- ${mode} 읽은 글자 전체 ---\n${data.text}`;
        }
        const secs = ((performance.now() - t0) / 1000).toFixed(1);
        setRawText(notes.join("\n") + "\n" + fullText);
        const found = reads.length > 1 ? mergeReads(reads) : reads[0];
        hadResult.current = found.length >= MIN_MATCHES;
        setLog((l) => [{ mode: autoRef.current ? "자동" : "수동", secs, count: found.length }, ...l].slice(0, 6));
        if (requireMin && found.length < MIN_MATCHES) {
          setStatus("보상 화면을 기다리는 중…");
        } else {
          setResults(found);
          setStatus(
            found.length > 0
              ? `보상 ${found.length}개를 찾았습니다. (읽는 데 ${secs}초)`
              : "보상 이름을 찾지 못했습니다. 인식 영역을 '전체 화면'으로 바꿔 보세요.",
          );
        }
        return found.length;
      } catch (e) {
        setStatus(e instanceof Error ? `인식에 실패했습니다: ${e.message}` : "인식에 실패했습니다.");
        return 0;
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    },
    [getWorker],
  );

  const stopCapture = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setStreaming(false);
    setStatus("화면 공유를 멈췄습니다.");
  }, []);

  const startCapture = async () => {
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 5 }, audio: false });
      streamRef.current = stream;
      stream.getVideoTracks()[0]?.addEventListener("ended", () => stopCapture());
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      lastPrint.current = null;
      lastSeen.current = null;
      hadResult.current = false;
      setStreaming(true);
      setStatus(
        autoRef.current
          ? "워프레임 창을 공유 중입니다. 보상 화면이 뜨면 자동으로 읽습니다."
          : "워프레임 창을 공유 중입니다. 보상 화면이 뜨면 '보상 읽기' 버튼을 누르세요.",
      );
    } catch {
      setStatus("화면 공유를 시작하지 못했습니다. (브라우저에서 창 선택을 허용해야 합니다)");
    }
  };

  const grabFrame = useCallback(async (requireMin: boolean) => {
    const v = videoRef.current;
    if (!v || v.videoWidth === 0) return;
    await scan(v, v.videoWidth, v.videoHeight, requireMin);
  }, [scan]);

  // 자동 스캔: 화면이 바뀐 것 같을 때만 글자 인식을 돌린다.
  useEffect(() => {
    if (!streaming || !auto || !index) return;
    let stop = false;
    (async () => {
      while (!stop) {
        const v = videoRef.current;
        if (v && v.videoWidth > 0 && !busyRef.current) {
          const print = fingerprint(v, v.videoWidth, v.videoHeight);
          // 화면이 아직 움직이는 중(전환 효과 등)이면 기다렸다가, 멈춘 뒤에 한 번만 읽는다.
          const settled = !changed(lastSeen.current, print, 3);
          lastSeen.current = print;
          const limit = hadResult.current ? CHANGE_LIMIT_AFTER_RESULT : CHANGE_LIMIT;
          if (settled && changed(lastPrint.current, print, limit)) {
            lastPrint.current = print;
            await scan(v, v.videoWidth, v.videoHeight, true);
          }
        }
        await sleep(SCAN_GAP_MS);
      }
    })();
    return () => {
      stop = true;
    };
  }, [streaming, auto, index, scan]);

  const scanImage = useCallback(
    async (blob: Blob) => {
      const bmp = await createImageBitmap(blob);
      await scan(bmp, bmp.width, bmp.height, false);
      bmp.close();
    },
    [scan],
  );

  // 스크린샷 붙여 넣기 (Ctrl+V)
  useEffect(() => {
    const onPaste = (ev: ClipboardEvent) => {
      const file = [...(ev.clipboardData?.files ?? [])].find((f) => f.type.startsWith("image/"));
      if (file) {
        ev.preventDefault();
        void scanImage(file);
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [scanImage]);

  useEffect(
    () => () => {
      streamRef.current?.getTracks().forEach((t) => t.stop());
      void workerRef.current?.terminate();
    },
    [],
  );

  const prices = usePrices(results.map((r) => r.item.slug));
  const numeric = results.map((r) => prices[r.item.slug]).filter((p): p is number => typeof p === "number");
  const bestPrice =
    numeric.length === results.length && numeric.length > 1 && Math.min(...numeric) !== Math.max(...numeric)
      ? Math.max(...numeric)
      : null; // 가격이 모두 같으면 최고가 표시를 하지 않는다
  const [picker, setPicker] = useState<number | null>(null); // 바꿀 줄 번호, results.length 면 "추가"
  const [query, setQuery] = useState("");
  const choices = useMemo(() => (catalog ? searchCatalog(catalog, query) : []), [catalog, query]);
  const choose = (item: CatalogItem) => {
    const entry: RewardMatch = { item, score: 1, read: "직접 선택" };
    setResults((r) => (picker !== null && picker < r.length ? r.map((x, i) => (i === picker ? entry : x)) : [...r, entry]));
    setPicker(null);
    setQuery("");
  };

  return (
    <>
      <section className="card">
        <div className="scan-controls">
          {!streaming ? (
            <button type="button" className="button primary" onClick={startCapture} disabled={!index}>
              화면 공유 시작
            </button>
          ) : (
            <>
              <button type="button" className="button" onClick={stopCapture}>
                공유 멈추기
              </button>
              <button type="button" className="button primary" onClick={() => void grabFrame(false)} disabled={busy}>
                {auto ? "지금 읽기" : "보상 읽기"}
              </button>
            </>
          )}
          <label className="check">
            읽는 방식{" "}
            <select value={auto ? "auto" : "manual"} onChange={(e) => setAuto(e.target.value === "auto")}>
              <option value="manual">수동 (버튼을 눌러 읽기)</option>
              <option value="auto">자동 (화면이 바뀌면 읽기)</option>
            </select>
          </label>
          <label className="check">
            인식 영역{" "}
            <select value={area} onChange={(e) => setArea(e.target.value as Area)}>
              <option value="band">보상 줄 (빠름)</option>
              <option value="full">전체 화면 (느림)</option>
            </select>
          </label>
          <label className="check">
            <input type="checkbox" checked={precise} onChange={(e) => setPrecise(e.target.checked)} /> 정밀 읽기 (두 번 읽고 합치기, 느림)
          </label>
          {!precise && (
            <label className="check">
              화면 보정{" "}
              <select value={enhance} onChange={(e) => setEnhance(e.target.value as Enhance)}>
                <option value="basic">기본</option>
                <option value="local">선명 (배경이 복잡할 때)</option>
              </select>
            </label>
          )}
          <label className="button">
            스크린샷 파일 열기
            <input
              type="file"
              accept="image/*"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void scanImage(f);
                e.target.value = "";
              }}
            />
          </label>
        </div>
        <p className="muted small">
          스크린샷은 이 화면에서 <kbd>Ctrl</kbd>+<kbd>V</kbd>로 붙여 넣을 수도 있습니다.{" "}
          {catalogError ? <span className="error">{catalogError}</span> : !index && "아이템 목록 불러오는 중…"}
        </p>
        <p className={busy ? "notice" : "muted"} aria-live="polite">
          {status}
        </p>
        <video ref={videoRef} className={streaming ? "scan-preview" : "scan-preview hidden"} muted playsInline />
      </section>

      {log.length > 0 && (
        <p className="muted small">
          최근 읽기 기록(비교용): {log.map((l) => `${l.mode} ${l.secs}초·${l.count}개`).join(" / ")}
        </p>
      )}

      {(results.length > 0 || rawText) && (
        <section className="card">
          <h2>보상 시세</h2>
          <ul className="result-list">
            {results.map((r, i) => {
              const price: PriceState | undefined = prices[r.item.slug];
              const best = bestPrice !== null && price === bestPrice;
              return (
                <li key={`${i}-${r.item.slug}`} className="market-row">
                  <ItemThumb thumb={r.item.thumb} />
                  <span className="result-name">
                    <Link href={`/item/${r.item.slug}`}>
                      <strong>{r.item.nameKo}</strong>
                    </Link>
                    <span className="muted small">
                      {r.item.nameEn} · 일치 {Math.round(r.score * 100)}%
                    </span>
                  </span>
                  <span className="market-price">
                    {formatPrice(price)}
                    {r.item.ducats !== null && <span className="cell-en">두캇 {r.item.ducats}</span>}
                  </span>
                  {best && <span className="tag">최고가</span>}
                  <span className="scan-edit">
                    {r.score < 0.85 && <span className="tag">확인 필요</span>}
                    <button type="button" className="button small" onClick={() => { setPicker(i); setQuery(""); }}>
                      바꾸기
                    </button>
                    <button
                      type="button"
                      className="button small"
                      aria-label="이 줄 지우기"
                      onClick={() => setResults((rs) => rs.filter((_, k) => k !== i))}
                    >
                      ×
                    </button>
                  </span>
                </li>
              );
            })}
          </ul>
          {picker === null ? (
            <button type="button" className="button small" onClick={() => { setPicker(results.length); setQuery(""); }}>
              + 빠진 보상 추가
            </button>
          ) : (
            <div className="scan-picker">
              <input
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={picker < results.length ? "바꿀 아이템 이름 (예: 아스틸라 리시버)" : "추가할 아이템 이름"}
              />
              <button type="button" className="button small" onClick={() => setPicker(null)}>
                취소
              </button>
              <ul>
                {choices.map((c) => (
                  <li key={c.slug}>
                    <button type="button" onClick={() => choose(c)}>
                      {c.nameKo} <span className="muted small">{c.nameEn}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <p className="muted small">
            최저 판매가는 warframe.market 온라인 유저 기준입니다. 일치율이 낮은 항목은 다른 아이템일 수
            있으니 이름을 확인하세요.
          </p>
        </section>
      )}

      {rawText && (
        <details className="card">
          <summary>인식된 글자 보기 (칸별로 읽은 글자와 가장 비슷한 아이템)</summary>
          <pre className="wiki-text">{rawText}</pre>
        </details>
      )}

      <section className="card">
        <h2>사용 방법</h2>
        <ol className="muted">
          <li>워프레임을 <strong>전체 창 모드(테두리 없는 창)</strong>로 실행합니다. 독점 전체 화면에서는 캡처가 안 될 수 있습니다.</li>
          <li>이 페이지를 다른 모니터나 창에 열고 "화면 공유 시작"에서 워프레임 창을 고릅니다.</li>
          <li>"읽는 방식"에서 수동(보상 화면이 뜬 뒤 버튼 클릭) 또는 자동(화면이 바뀌면 읽기)을 고릅니다. 아래 기록에 방식별 걸린 시간이 쌓입니다.</li>
          <li>게임 언어는 한국어만 인식하며(영어 클라이언트는 미지원), 글자가 작거나 UI 배율이 다르면 인식률이 떨어집니다.</li>
        </ol>
      </section>
    </>
  );
}
