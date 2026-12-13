import { useEffect, useState } from "react";
import { ListChecks } from "lucide-react";
import { stamp, usd, type Asset } from "../lib/display";
import ManualList from "./ManualList";
import Macro from "./Macro";
import { tally } from "./History";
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
  calibration?: { n: number; buckets: number[]; cover80: number | null };
};
/** Histograma PIT por decil: plano quando as probabilidades estão calibradas. */
function Calibration({ c }: { c: NonNullable<BoardRow["calibration"]> }) {
  if (!c.n) return <small>Calibração: aguardando projeções v6 apuradas</small>;
  const deciles = Array.from(
    { length: 10 },
    (_, k) => c.buckets[2 * k] + c.buckets[2 * k + 1],
  );
  const max = Math.max(...deciles, 1);
  return (
    <div
      className="calibration"
      title="Posição do preço final na distribuição prevista (PIT). Calibrado = barras parecidas."
    >
      <div className="bars" aria-hidden>
        {deciles.map((d, i) => (
          <i key={i} style={{ height: 4 + (24 * d) / max + "px" }} />
        ))}
      </div>
      <small>
        Calibração · {c.n} apurações · faixa 10–90% contém{" "}
        {c.cover80 === null ? "—" : Math.round(100 * c.cover80) + "%"} (ideal
        80%)
      </small>
    </div>
  );
}
type SniperRow = {
  asset: Asset;
  takes: number;
  stops: number;
  timeouts: number;
  pending: number;
  sum_r: number;
  expected_take: number | null;
  by_grade?: Record<string, { n: number; sum_r: number; takes: number }>;
  recent: {
    ends_at: string;
    exit_kind: string;
    decision: string;
    tf: string;
    grade?: string | null;
    r: number;
  }[];
};
/** Placar público das decisões do Sniper, em R líquido de custos. */
function SniperBoard() {
  const [rows, setRows] = useState<SniperRow[] | null>(null);
  useEffect(() => {
    let live = true;
    async function refresh() {
      try {
        const res = await fetch("/api/sniper", { cache: "no-store" });
        if (res.ok && live) setRows(await res.json());
      } catch {}
    }
    refresh();
    const id = setInterval(refresh, 60000);
    window.addEventListener("sniper-saved", refresh);
    return () => {
      live = false;
      clearInterval(id);
      window.removeEventListener("sniper-saved", refresh);
    };
  }, []);
  if (!rows) return null;
  return (
    <>
      <div className="autoTitle">Sniper · resultado em R</div>
      {rows.map((r) => {
        const total = r.takes + r.stops + r.timeouts;
        return (
          <div className="scoreGroup" key={"sniper-" + r.asset}>
            <div className="lineScore">
              <b>{r.asset}</b>
              <strong className={r.sum_r >= 0 ? "hit" : "miss"}>
                {total
                  ? (r.sum_r >= 0 ? "+" : "−") +
                    Math.abs(r.sum_r).toFixed(2).replace(".", ",") +
                    " R"
                  : "Sem apuração"}
              </strong>
            </div>
            {total > 0 && (
              <small>
                {r.takes} take{r.takes === 1 ? "" : "s"} · {r.stops} stop
                {r.stops === 1 ? "" : "s"} · {r.timeouts} no prazo
                {r.expected_take !== null
                  ? " · take previsto " +
                    Math.round(100 * r.expected_take) +
                    "%, real " +
                    Math.round((100 * r.takes) / total) +
                    "%"
                  : ""}
              </small>
            )}
            {r.by_grade &&
              Object.entries(r.by_grade)
                .sort(([a], [b]) => a.localeCompare(b))
                .map(([g, v]) => (
                  <small key={g}>
                    Nota {g}: {v.n} op. · {v.takes} take
                    {v.takes === 1 ? "" : "s"} ·{" "}
                    {(v.sum_r >= 0 ? "+" : "") +
                      Number(v.sum_r).toFixed(2).replace(".", ",")}{" "}
                    R
                  </small>
                ))}
            {r.pending > 0 && <small>◷ {r.pending} em andamento</small>}
            {r.recent.slice(0, 5).map((e, i) => (
              <small key={e.ends_at + i}>
                {e.exit_kind === "take"
                  ? "✓"
                  : e.exit_kind === "stop"
                    ? "✕"
                    : "◷"}{" "}
                {e.decision} {e.tf}
                {e.grade ? " · " + e.grade : ""} · {stamp(e.ends_at)} ·{" "}
                {(e.r >= 0 ? "+" : "") + e.r.toFixed(2).replace(".", ",")} R
              </small>
            ))}
          </div>
        );
      })}
    </>
  );
}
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
        <Macro />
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
                {r.total ? tally(r.hits, r.total).count : "Sem apuração"}
              </strong>
            </div>
            {r.total > 0 && <small>{tally(r.hits, r.total).rate}</small>}
            {r.next && (
              <small>
                ◷ {r.pending} pendente{r.pending > 1 ? "s" : ""} ·{" "}
                {stamp(r.next.ends_at)} · {usd(r.next.goal)}
              </small>
            )}
            {!r.next && !r.total && <small>Aguardando projeções válidas</small>}
            {r.calibration && <Calibration c={r.calibration} />}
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
        <SniperBoard />
        <small>
          Projetado → observado · BRT
          <br />
          Acerto dentro de ±0,1% no fim dos 30 min. A calibração mede se as
          probabilidades batem com a frequência observada.
        </small>
      </div>
    </section>
  );
}
