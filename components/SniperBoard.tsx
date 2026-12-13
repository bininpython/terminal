import { useEffect, useState } from "react";
import { stamp, type Asset } from "../lib/display";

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
export default function SniperBoard() {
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
