import { useEffect, useState } from "react";
import { usd, percent, stamp } from "../lib/display";
import type { Row } from "./History";
import { duration } from "./ManualList";
import { GRADE_TEXT, type SniperResult } from "./Sniper";

/** Converte um registro do checklist em operação para o gráfico principal. */
export function toPlan(r: Row): SniperResult {
  return {
    asset: r.asset,
    time: r.time,
    minutes: r.minutes,
    frame: (r.tf ?? "1m") as SniperResult["frame"],
    start: r.start,
    target: r.goal,
    stop: r.stop ?? null,
    cost: 0,
    decision: (r.decision ?? "compra") as SniperResult["decision"],
    grade: (r.grade ?? null) as SniperResult["grade"],
    why: "",
    saved: true,
    sigma: 0,
    out:
      r.take_first != null
        ? {
            touch: r.take_first,
            trade: { takeFirst: r.take_first } as never,
          }
        : null,
    plan: null,
    model: { shocks: [] },
    candles: [],
    open: true,
  };
}

/** Operações do Sniper em aberto (encerram só no take ou no stop). */
export default function SniperOpen({
  now,
  show,
}: {
  now: number;
  show: (r: SniperResult) => void;
}) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    async function refresh() {
      try {
        const res = await fetch("/api/historico?asset=all&mode=sniper&page=0", {
          cache: "no-store",
        });
        if (!res.ok) throw Error();
        const j = await res.json();
        if (alive) {
          setRows(j.items ?? []);
          setFailed(false);
        }
      } catch {
        if (alive) setFailed(true);
      }
    }
    refresh();
    const id = setInterval(refresh, 30000);
    window.addEventListener("sniper-saved", refresh);
    return () => {
      alive = false;
      clearInterval(id);
      window.removeEventListener("sniper-saved", refresh);
    };
  }, []);
  if (failed)
    return <p role="alert">Não foi possível carregar as operações.</p>;
  if (!rows) return <p>Carregando…</p>;
  const open = rows.filter((r) => r.state === "pending");
  if (!open.length)
    return (
      <p className="empty">
        Nenhuma operação aberta. Dispare o Sniper na aba Operação.
      </p>
    );
  return (
    <div className="openList">
      {open.map((r) => (
        <div className="openItem" key={r.time + r.asset}>
          <div className="openHead">
            <strong className={r.decision ?? ""}>
              {r.decision === "venda" ? "▼ VENDA" : "▲ COMPRA"} · {r.asset} ·{" "}
              {r.tf}
            </strong>
            {r.grade && (
              <b className={"grade g" + r.grade}>
                {GRADE_TEXT[r.grade as "A" | "B" | "C"]}
              </b>
            )}
          </div>
          <div className="levels compact">
            <div>
              Entrada<b>{usd(r.start)}</b>
            </div>
            <div className="hit">
              Take<b>{usd(r.goal)}</b>
            </div>
            <div className="miss">
              Stop<b>{r.stop != null ? usd(r.stop) : "—"}</b>
            </div>
            <div>
              Take antes do stop
              <b>{r.take_first != null ? percent(r.take_first) : "—"}</b>
            </div>
          </div>
          <small>
            Aberta em {stamp(r.time)} BRT
            {now ? " · há " + duration(now - r.time) : ""} · sem prazo, encerra
            no take ou no stop
          </small>
          <button onClick={() => show(toPlan(r))}>Ver no gráfico</button>
        </div>
      ))}
    </div>
  );
}
