import { useEffect, useState } from "react";
import { ListChecks } from "lucide-react";
import { stamp, usd, type Asset } from "../lib/display";
import ManualList from "./ManualList";
type Check = {
  ends_at: string;
  goal: number;
  low: number;
  high: number;
  observed_price: number;
  observed_at: string;
  verdict: "hit" | "miss";
};
type BoardRow = {
  asset: Asset;
  hits: number;
  total: number;
  pending: number;
  recent: Check[];
  next: { ends_at: string; goal: number } | null;
};
export function Board({ active, now }: { active: boolean; now: number }) {
  const [rows, setRows] = useState<BoardRow[] | null>(null),
    [offline, fail] = useState(false);
  useEffect(() => {
    let mounted = true;
    async function refresh() {
      try {
        const res = await fetch("/api/acertos", {
          cache: "no-store",
          signal: AbortSignal.timeout(12000),
        });
        if (!res.ok) throw Error();
        const items = await res.json();
        if (mounted) {
          setRows(items);
          fail(false);
        }
      } catch {
        if (mounted) fail(true);
      }
    }
    refresh();
    const id = setInterval(refresh, 60000);
    window.addEventListener("projection-saved", refresh);
    return () => {
      mounted = false;
      clearInterval(id);
      window.removeEventListener("projection-saved", refresh);
    };
  }, [active]);
  return (
    <section className={"board " + (active ? "active" : "")}>
      <h2>
        <ListChecks />
        Acertos do terminal <b className="tag">BRT</b>
      </h2>
      <div className="scroll">
        <ManualList now={now} />
        <div className="autoTitle">Auto · 30 min</div>
        {offline && (
          <p className="alert">
            {rows ? "Placar desatualizado" : "Placar indisponível"}
          </p>
        )}
        {!rows && !offline && <p>Consultando resultados…</p>}
        {rows?.map((r) => (
          <div className="scoreGroup" key={r.asset}>
            <div className="lineScore">
              <b>{r.asset}</b>
              <strong>
                {r.total
                  ? ((100 * r.hits) / r.total).toLocaleString("pt-BR", {
                      maximumFractionDigits: 1,
                    }) +
                    "% · " +
                    r.hits +
                    "/" +
                    r.total
                  : "Sem apuração"}
              </strong>
            </div>
            {r.next && (
              <small>
                ◷ {r.pending} pendente{r.pending > 1 ? "s" : ""} ·{" "}
                {stamp(r.next.ends_at)} · {usd(r.next.goal)}
              </small>
            )}
            {!r.next && !r.total && <small>Aguardando projeções válidas</small>}
            {r.recent.map((entry, i) => (
              <details key={entry.ends_at + i}>
                <summary>
                  <span className={entry.verdict}>
                    {entry.verdict === "hit" ? "✓ Acerto" : "✕ Erro"}
                  </span>{" "}
                  · {stamp(entry.ends_at)}
                  <small>
                    {usd(entry.goal)} → {usd(entry.observed_price)}
                  </small>
                </summary>
                <small>
                  Faixa {usd(entry.low)} a {usd(entry.high)} · Amostra{" "}
                  {stamp(entry.observed_at)}
                </small>
              </details>
            ))}
          </div>
        ))}
        <small>
          Projetado → observado · BRT
          <br />
          Acerto dentro de ±0,1% no fim dos 30 min.
        </small>
      </div>
    </section>
  );
}
