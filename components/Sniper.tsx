import { Fragment, useEffect, useRef, useState } from "react";
import { Crosshair, X } from "lucide-react";
import { usd, percent, stamp, type Asset } from "../lib/display";
import type { Trade } from "../lib/quant/barrier";
import TradeBox from "./TradeBox";
import SniperChart from "./SniperChart";
import History from "./History";

const FRAMES = ["melhor", "1m", "5m", "15m", "1h", "4h"] as const;
type Frame = (typeof FRAMES)[number];
type Result = {
  asset: Asset;
  time: number;
  minutes: number;
  frame: Frame;
  start: number;
  target: number | null;
  stop: number | null;
  cost: number;
  decision: "compra" | "venda" | "sem entrada";
  why: string;
  saved: boolean;
  sigma: number;
  out: { trade: Trade; touch: number } | null;
  plan: {
    features: {
      mom: number;
      rev: number;
      vr: number;
      tau: number;
      score: number;
    } | null;
    ic: { ic: number; raw: number; n: number; independent: number };
    mu: number;
    evaluated: number;
    candidate: (Trade & { net: number; netR: number }) | null;
  } | null;
  model: { shocks: { kind: string; time: number }[] };
  candles: [number, number, number, number, number][];
  scan?: {
    frame: string;
    decision: string;
    why: string;
    netR: number | null;
    takeFirst: number | null;
  }[];
};
const n2 = (v: number) => v.toFixed(2).replace(".", ",");

export default function Sniper({
  asset,
  open,
  close,
  now,
}: {
  asset: Asset;
  open: boolean;
  close: () => void;
  now: number;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [frame, setFrame] = useState<Frame>("melhor");
  const [cost, setCost] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [r, setResult] = useState<Result | null>(null);
  const [tab, setTab] = useState<"plan" | "list">("plan");
  useEffect(() => {
    const el = dialog.current!;
    if (open) {
      if (!el.open) el.showModal();
    } else el.close();
  }, [open]);
  async function fire() {
    setBusy(true);
    setError("");
    setResult(null);
    try {
      const c = cost.trim() ? Number(cost.replace(",", ".")) / 100 : undefined;
      const res = await fetch("/api/sniper", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ asset, frame, cost: c }),
        signal: AbortSignal.timeout(45000),
      });
      const json = await res.json();
      if (!res.ok) setError(json.error || "Falha no Sniper.");
      else {
        setResult(json);
        if (json.saved) window.dispatchEvent(new Event("sniper-saved"));
      }
    } catch {
      setError("Falha na consulta. Tente novamente.");
    } finally {
      setBusy(false);
    }
  }
  const t = r?.out?.trade;
  const f = r?.plan?.features;
  const ends = r ? r.time + r.minutes * 60000 : 0;
  return (
    <dialog
      ref={dialog}
      className="projection sniper"
      onCancel={close}
      aria-labelledby="sniper-title"
    >
      <h2 id="sniper-title">
        <Crosshair /> Sniper · {asset}
        <button aria-label="Fechar Sniper" onClick={close}>
          <X />
        </button>
      </h2>
      <div className="bodyForecast">
        <div className="pager tabs">
          <button aria-pressed={tab === "plan"} onClick={() => setTab("plan")}>
            Disparar
          </button>
          <button aria-pressed={tab === "list"} onClick={() => setTab("list")}>
            Checklist Sniper
          </button>
        </div>
        {tab === "list" ? (
          <History now={now} asset={asset} kind="sniper" />
        ) : (
          <>
            <form
              className="targetForm sniperForm"
              onSubmit={(e) => {
                e.preventDefault();
                fire();
              }}
            >
              <label>
                Tempo gráfico
                <select
                  value={frame}
                  disabled={busy}
                  onChange={(e) => setFrame(e.target.value as Frame)}
                >
                  {FRAMES.map((x) => (
                    <option key={x} value={x}>
                      {x === "melhor" ? "Melhor (todos)" : x}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Custo ida e volta (%)
                <input
                  inputMode="decimal"
                  disabled={busy}
                  placeholder={asset === "BTCUSD" ? "0,04" : "0,01"}
                  value={cost}
                  onChange={(e) => setCost(e.target.value)}
                />
              </label>
              <button type="submit" disabled={busy}>
                {busy ? "Calculando…" : "Disparar Sniper"}
              </button>
            </form>
            <small>
              O prazo é de 15 velas do tempo gráfico. O Sniper testa 64
              combinações de take e stop pela volatilidade do modelo v6, aprende
              a força do sinal no histórico recente e desconta o custo.
            </small>
            {busy && <p role="status">Rodando cálculos quantitativos…</p>}
            {error && <p role="alert">{error}</p>}
            {r && (
              <div className="outcome" aria-live="polite">
                <div className={"decision " + r.decision.replace(" ", "-")}>
                  <strong>{r.decision.toUpperCase()}</strong>
                  <span>{r.why}</span>
                </div>
                <small>
                  {usd(r.start)} · {r.frame} · prazo até {stamp(ends)} BRT
                  {r.saved ? " · Salvo no checklist Sniper" : ""}
                </small>
                {r.candles?.length > 0 && (
                  <SniperChart
                    candles={r.candles}
                    entry={r.start}
                    take={
                      r.target ??
                      (r.plan?.candidate ? r.plan.candidate.take : null)
                    }
                    stop={
                      r.stop ??
                      (r.plan?.candidate ? r.plan.candidate.stop : null)
                    }
                    until={ends}
                  />
                )}
                {t && r.target && r.stop ? (
                  <>
                    <div className="targetPair">
                      <div className="estimate">
                        Take
                        <b className="hit">{usd(r.target)}</b>
                      </div>
                      <div className="estimate">
                        Stop
                        <b className="miss">{usd(r.stop)}</b>
                      </div>
                    </div>
                    <TradeBox t={t} cost={r.cost} start={r.start} />
                  </>
                ) : (
                  r.plan?.candidate && (
                    <details className="drivers" open>
                      <summary>
                        Melhor candidato avaliado (não recomendado)
                      </summary>
                      <p className="alert">
                        Take {usd(r.plan.candidate.take)} · Stop{" "}
                        {usd(r.plan.candidate.stop)} ·{" "}
                        {percent(r.plan.candidate.takeFirst)} de take ·
                        expectativa líquida {n2(r.plan.candidate.netR)} R
                      </p>
                    </details>
                  )
                )}
                {r.scan && r.scan.length > 1 && (
                  <details className="drivers" open>
                    <summary>Cenários avaliados por tempo gráfico</summary>
                    <dl>
                      {r.scan.map((x) => (
                        <Fragment key={x.frame}>
                          <dt>
                            {x.frame === r.frame ? "▶ " : ""}
                            {x.frame} · {x.decision}
                          </dt>
                          <dd>
                            {x.netR === null
                              ? x.why
                              : (x.netR >= 0 ? "+" : "") +
                                n2(x.netR) +
                                " R · take " +
                                percent(x.takeFirst ?? 0)}
                          </dd>
                        </Fragment>
                      ))}
                    </dl>
                  </details>
                )}
                {f && r.plan && (
                  <details className="drivers">
                    <summary>Como o Sniper decidiu</summary>
                    <dl>
                      <dt>Momentum (12 velas)</dt>
                      <dd>{n2(f.mom)} σ</dd>
                      <dt>Desvio da EMA 20</dt>
                      <dd>{n2(f.rev)} σ</dd>
                      <dt>Regime (razão de variâncias)</dt>
                      <dd>
                        {n2(f.vr)} · {f.vr > 1 ? "tendência" : "reversão"} (
                        {Math.round(100 * f.tau)}% momentum)
                      </dd>
                      <dt>Sinal combinado</dt>
                      <dd>{n2(f.score)}</dd>
                      <dt>Força aprendida (IC)</dt>
                      <dd>
                        {n2(r.plan.ic.ic)} usada · {n2(r.plan.ic.raw)} medida em
                        ≈ {Math.round(r.plan.ic.independent)} janelas
                      </dd>
                      <dt>Tendência projetada</dt>
                      <dd>
                        {(100 * r.plan.mu).toFixed(3).replace(".", ",")}% no
                        prazo
                      </dd>
                      <dt>Desvio no prazo</dt>
                      <dd>{(100 * r.sigma).toFixed(2).replace(".", ",")}%</dd>
                      <dt>Combinações testadas</dt>
                      <dd>{r.plan.evaluated}</dd>
                      <dt>Eventos no prazo</dt>
                      <dd>
                        {r.model.shocks.length
                          ? r.model.shocks
                              .map((e) => e.kind + " " + stamp(e.time))
                              .join(" · ")
                          : "nenhum"}
                      </dd>
                    </dl>
                  </details>
                )}
                <small className="alert">
                  Experimental. O sinal não tem vantagem comprovada: confira o
                  resultado acumulado em R no placar Sniper antes de confiar
                  nele. Não é recomendação de investimento.
                </small>
              </div>
            )}
          </>
        )}
      </div>
    </dialog>
  );
}
