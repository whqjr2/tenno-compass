import { getFarmingInfo } from "@/lib/farming";
import { wikiPageUrl, wikiSearchUrl } from "@/lib/wiki";

export default async function FarmingBlock({ title }: { title: string }) {
  try {
    const info = await getFarmingInfo(title);
    return (
      <section className="card">
        <h2>파밍 위치</h2>
        {info.note && <p className="notice">{info.note}</p>}

        {info.sections.map((s) => (
          <article key={s.heading} className="wiki-section">
            <h3>{s.headingKo ?? s.heading}</h3>
            {(s.translated ?? s.original) && (
              <pre className="wiki-text">{s.translated ?? s.original}</pre>
            )}
            {s.tables.map((t, ti) => (
              <div key={ti} className="table-wrap">
                <table className="wiki-table">
                  {t.header.some((h) => h) && (
                    <thead>
                      <tr>
                        {t.header.map((h, hi) => (
                          <th key={hi}>{t.headerKo[hi] ?? h}</th>
                        ))}
                      </tr>
                    </thead>
                  )}
                  <tbody>
                    {t.rows.map((row, ri) => (
                      <tr key={ri}>
                        {row.map((cell, ci) => {
                          const ko = t.rowsKo[ri]?.[ci];
                          return (
                            <td key={ci}>
                              {ko ?? cell}
                              {ko && <span className="cell-en">{cell}</span>}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
            {s.translated && s.original && (
              <details>
                <summary>영어 원문 보기</summary>
                <pre className="wiki-text original">{s.original}</pre>
              </details>
            )}
          </article>
        ))}

        <p className="muted small">
          {info.translated && "자동 번역이라 부정확할 수 있습니다. "}
          출처:{" "}
          <a href={info.url} target="_blank" rel="noreferrer">
            Warframe Wiki · {info.title}
          </a>{" "}
          (위키 문서는 해당 위키의 라이선스를 따릅니다)
        </p>
      </section>
    );
  } catch (e) {
    const message = e instanceof Error ? e.message : "파밍 정보를 불러오지 못했습니다.";
    return (
      <section className="card">
        <h2>파밍 위치</h2>
        <p className="error">{message}</p>
        <p className="muted small">
          위키에서 직접 찾아보기:{" "}
          <a href={wikiPageUrl(title)} target="_blank" rel="noreferrer">
            {title}
          </a>{" "}
          ·{" "}
          <a href={wikiSearchUrl(title)} target="_blank" rel="noreferrer">
            위키에서 검색
          </a>
        </p>
      </section>
    );
  }
}
