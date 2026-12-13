import { useEffect, useState } from "react";
import { usd, percent, stamp } from "../lib/display";
import SniperChart from "./SniperChart";
import { GRADE_TEXT, type SniperResult } from "./Sniper";
import { duration } from "./ManualList";

type Status = { state: string; exit_kind?: string | null; r?: number | null };
/**
 * Operação Sniper ativa no painel do gráfico: linhas de entrada, take e stop,
 * preço ao vivo e status oficial do checklist (apuração do Supabase).
 */
export default function SniperOverlay({
  plan,
  now,
  close,
}: {
  plan: SniperResult;
  now: number;
  close: () => void;
}) {
  const [live, setLive] = useState<number | null>(null);
  const [status, setStatus] = useState<Status | null>(null);
  const [candles, setCandles] = useState(plan.candles);
  const ends = plan.time + plan.minutes * 60000;
  useEffect(() => {
    let alive = true;
    async function price() {
      try {
        const r = await fetch(
          plan.asset === "BTCUSD" ? "/api/btc" : "/api/cotacao",
          { cache: "no-store" },
        );
        const j = await r.json();
        if (alive && j.current?.price) setLive(j.current.price);
      } catch {}
    }
    async function check() {
      try {
        const r = await fetch(
          "/api/historico?asset=" + plan.asset + "&mode=sniper&page=0",
          { cache: "no-store" },
        );
        const j = await r.json();
        const item = j.items?.find(
          (x: { time: number }) => x.time === plan.time,
        );
        if (alive && item) setStatus(item);
      } catch {}
    }
    // Velas novas do tempo gráfico (o gráfico não fica parado).
    async function bars() {
      try {
        const r = await fetch(
          "/api/velas?asset=" + plan.asset + "&frame=" + plan.frame,
          { cache: "no-store" },
        );
        const j = await r.json();
        if (alive && Array.isArray(j) && j.length) setCandles(j);
      } catch {}
    }
    price();
    check();
    if (!plan.candles.length) bars();
    const a = setInterval(price, 5000),
      b = setInterval(check, 30000),
      c = setInterval(bars, 30000);
    return () => {
      alive = false;
      clearInterval(a);
      clearInterval(b);
      clearInterval(c);
    };
  }, [plan]);
  const t = plan.out?.trade;
  const label = !status
    ? "Acompanhando…"
    : status.state === "hit"
      ? "✓ Take atingido"
      : status.state === "miss"
        ? status.exit_kind === "stop"
          ? "✕ Stop atingido"
          : plan.open
            ? "◷ Limite técnico de 30 dias"
            : "◷ Prazo encerrado sem take"
        : status.state === "pending" && plan.open
          ? "◷ Aberta" +
            (now ? " há " + duration(now - plan.time) : "") +
            " · encerra no take ou no stop"
          : status.state === "pending"
            ? !now || now < ends
              ? "◷ Em andamento" +
                (now ? " · faltam " + duration(ends - now) : "")
              : "Prazo encerrado · conferindo"
            : status.state === "unknown"
              ? "Sem dados suficientes"
              : "Hipótese";
  const dir = plan.decision === "compra" ? 1 : -1;
  const pnl = live ? dir * (live - plan.start) : null;
  return (
    <div className="sniperOverlay">
      <div className="overlayHead">
        <strong className={plan.decision}>
          {plan.decision === "compra" ? "▲ COMPRA" : "▼ VENDA"} · {plan.frame}
        </strong>
        {plan.grade && (
          <b className={"grade g" + plan.grade}>{GRADE_TEXT[plan.grade]}</b>
        )}
        <span className={status?.state ?? ""}>
          {label}
          {status?.r != null
            ? " · " +
              (status.r >= 0 ? "+" : "") +
              status.r.toFixed(2).replace(".", ",") +
              " R"
            : ""}
        </span>
        <button onClick={close} aria-label="Remover marcações do gráfico">
          Ver TradingView
        </button>
      </div>
      <div className="levels compact">
        <div>
          Entrada<b>{usd(plan.start)}</b>
        </div>
        <div className="hit">
          Take<b>{usd(plan.target!)}</b>
        </div>
        <div className="miss">
          Stop<b>{usd(plan.stop!)}</b>
        </div>
        <div>
          Agora
          <b className={pnl === null ? "" : pnl >= 0 ? "hit" : "miss"}>
            {live ? usd(live) : "—"}
          </b>
        </div>
        <div>
          Take antes do stop<b>{t ? percent(t.takeFirst) : "—"}</b>
        </div>
        <div>
          {plan.open ? "Prazo" : "Até"}
          <b>{plan.open ? "Sem prazo" : stamp(ends)}</b>
        </div>
      </div>
      <SniperChart
        candles={candles}
        entry={plan.start}
        take={plan.target}
        stop={plan.stop}
        until={plan.open ? 0 : ends}
        live={live}
        tall
      />
    </div>
  );
}
