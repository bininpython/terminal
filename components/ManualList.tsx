import { useEffect, useState } from "react";
import { usd, percent, stamp } from "../lib/display";
import type { Row } from "./History";
import Excel from "./Excel";
const br = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo",
  dateStyle: "short",
  timeStyle: "medium",
});
export function duration(ms: number) {
  let s = Math.ceil(Math.max(ms, 0) / 1000);
  const days = Math.floor(s / 86400);
  s %= 86400;
  const hours = Math.floor(s / 3600);
  s %= 3600;
  const mins = Math.floor(s / 60);
  s %= 60;
  return (
    [
      days && days + "d",
      hours && hours + "h",
      mins && mins + "min",
      s && s + "s",
    ]
      .filter(Boolean)
      .join(" ") || "0s"
  );
}
export function status(r: Row, now: number) {
  const end = Date.parse(r.ends_at);
  switch (r.state) {
    case "hit":
      return r.first_hit_at
        ? Date.parse(r.first_hit_at) < end
          ? "✓ Alcançado antes do prazo"
          : "✓ Alcançado no prazo"
        : "✓ Alvo observado";
    case "miss":
      return r.exit_kind === "stop"
        ? "✕ Stop atingido antes do take"
        : "✕ Falha de previsão · prazo excedido";
    case "unknown":
      return "Sem dados suficientes";
    case "hypothesis":
      return "Hipótese · sem apuração";
    case "pending":
      return !now
        ? "Em acompanhamento"
        : now >= end
          ? "Prazo encerrado · conferindo"
          : "◷ Faltam " + duration(end - now);
  }
}
export function Timing({ r }: { r: Row }) {
  return (
    <>
      <small>
        Início {br.format(r.time)} · {usd(r.start)}
      </small>
      <small>
        Até {br.format(Date.parse(r.ends_at))} · {duration(r.minutes * 60000)}{" "}
        BRT
      </small>
      {r.first_hit_at && (
        <small className="hit">
          Primeiro toque observado em ≈{" "}
          {duration(Date.parse(r.first_hit_at) - r.time)} ·{" "}
          {br.format(Date.parse(r.first_hit_at))}
        </small>
      )}
      {r.observed_price != null && (
        <small>
          {r.first_hit_at ? "Preço observado" : "Última amostra"}{" "}
          {usd(r.observed_price)} · {stamp(r.observed_at)}
        </small>
      )}
    </>
  );
}
export default function ManualList({ now }: { now: number }) {
  const [rows, set] = useState<Row[]>([]);
  const [offline, warn] = useState(false);
  useEffect(() => {
    let current: AbortController | undefined;
    async function refresh() {
      current?.abort();
      const ctrl = new AbortController();
      current = ctrl;
      try {
        const res = await fetch("/api/historico?mode=manual", {
          cache: "no-store",
          signal: AbortSignal.any([ctrl.signal, AbortSignal.timeout(12000)]),
        });
        if (!res.ok) throw Error();
        const data = await res.json();
        if (!ctrl.signal.aborted) {
          set(data.items);
          warn(false);
        }
      } catch {
        if (!ctrl.signal.aborted) warn(true);
      }
    }
    refresh();
    const timer = setInterval(refresh, 30000);
    window.addEventListener("checklist-saved", refresh);
    return () => {
      clearInterval(timer);
      current?.abort();
      window.removeEventListener("checklist-saved", refresh);
    };
  }, []);
  if (!rows.length && !offline) return null;
  return (
    <div className="personal">
      <div className="lineScore">
        Meu checklist <Excel compact />
      </div>
      {offline && <small>Não foi possível atualizar o checklist.</small>}
      {rows.map((r, i) => (
        <details key={r.time + "-" + i}>
          <summary>
            {r.asset} · {usd(r.goal)} · {percent(r.take_first ?? r.probability)}
            {r.stop != null ? " · stop " + usd(r.stop) : ""}
            <small className={r.state}>{status(r, now)}</small>
            <small>
              {r.first_hit_at
                ? "Em ≈ " +
                  duration(Date.parse(r.first_hit_at) - r.time) +
                  " · " +
                  stamp(r.first_hit_at)
                : "Até " +
                  stamp(r.ends_at) +
                  " · " +
                  duration(r.minutes * 60000)}
            </small>
          </summary>
          <Timing r={r} />
        </details>
      ))}
    </div>
  );
}
