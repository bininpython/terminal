import { Fragment, useEffect, useRef, useState } from "react";
import { Crosshair, X } from "lucide-react";
import { usd, percent, stamp, type Asset } from "../lib/display";
import type { Trade } from "../lib/quant/barrier";
import TradeBox from "./TradeBox";
import SniperChart from "./SniperChart";
import History from "./History";
import SniperOpen from "./SniperOpen";
import SniperBoard from "./SniperBoard";

const FRAMES = ["melhor", "1m", "5m", "15m", "1h", "4h"] as const;
type Frame = (typeof FRAMES)[number];
export type SniperResult = {
  asset: Asset;
  time: number;
  minutes: number;
  frame: Exclude<Frame, "melhor">;
  start: number;
  target: number | null;
  stop: number | null;
  cost: number;
  decision: "compra" | "venda" | "sem entrada";
  grade: "A" | "B" | "C" | null;
  why: string;
  saved: boolean;
  sigma: number;
  out: { trade: Trade & { hours?: number }; touch: number } | null;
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
  } | null;
  model: { shocks: { kind: string; time: number }[] };
  candles: [number, number, number, number, number][];
  /** Operação sem prazo (encerra só no take ou no stop). */
  open?: boolean;
  scale?: number;
  scan?: {
    frame: string;
    decision: string;
    grade: string | null;
    why: string;
    netR: number | null;
    takeFirst: number | null;
  }[];
};
const n2 = (v: number) => v.toFixed(2).replace(".", ",");
export const GRADE_TEXT = {
  A: "Nota A · expectativa positiva",
  B: "Nota B · positiva, com evento no prazo",
  C: "Nota C · sinal fraco",
};

export default function Sniper({
  asset,
  open,
  close,
  now,
  onPlan,
}: {
  asset: Asset;
  open: boolean;
  close: () => void;
  now: number;
  onPlan: (r: SniperResult) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [frame, setFrame] = useState<Frame | null>(null);
  const [cost, setCost] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [r, setResult] = useState<SniperResult | null>(null);
  const [tab, setTab] = useState<"plan" | "open" | "list" | "board">("plan");
  useEffect(() => {
    const el = dialog.current!;
    if (open) {
      if (!el.open) el.showModal();
    } else el.close();
  }, [open]);
  async function fire(chosen: Frame) {
    setFrame(chosen);
    setTab("plan");
    setBusy(true);
    setError("");
    setResult(null);
    try {
      const c = cost.trim() ? Number(cost.replace(",", ".")) / 100 : undefined;
      const res = await fetch("/api/sniper", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ asset, frame: chosen, cost: c }),
        signal: AbortSignal.timeout(45000),
      });
      const json = await res.json();
      if (!res.ok) setError(json.error || "Falha no Sniper.");
      else {
        setResult(json);
        if (json.target && json.stop) onPlan(json);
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
        <div className="segmented" role="tablist">
          {(
            [
              ["plan", "Operação"],
              ["open", "Abertas"],
              ["list", "Histórico"],
              ["board", "Placar"],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              role="tab"
              aria-selected={tab === k}
              onClick={() => setTab(k)}
            >
              {label}
            </button>
          ))}
        </div>
        {tab === "open" ? (
          <SniperOpen
            now={now}
            show={(p) => {
              onPlan(p);
              close();
            }}
          />
        ) : tab === "board" ? (
          <div className="board">
            <SniperBoard />
          </div>
        ) : tab === "list" ? (
          <History now={now} asset={asset} kind="sniper" />
        ) : (
          <>
            <p className="sniperHint">
              Escolha o tempo gráfico. O Sniper decide compra ou venda, take e
              stop, desenha no gráfico e salva no checklist.
            </p>
            <div className="frames" role="group" aria-label="Tempo gráfico">
              {FRAMES.map((x) => (
                <button
                  key={x}
                  disabled={busy}
                  aria-pressed={frame === x}
                  onClick={() => fire(x)}
                >
                  {x === "melhor" ? "Melhor" : x}
                </button>
              ))}
            </div>
            <details className="settings">
              <summary>Ajustes</summary>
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
              <small>
                Sem prazo: a operação termina no take ou no stop. A volatilidade
                usa a escala de 15 velas. Testa compra e venda com 64
                combinações de take e stop em cada tempo gráfico; Melhor avalia
                todos.
              </small>
            </details>
            {busy && (
              <p role="status" className="busy">
                Rodando cálculos quantitativos (
                {frame === "melhor" ? "640" : "128"} cenários)…
              </p>
            )}
            {error && <p role="alert">{error}</p>}
            {r && (
              <div className="outcome" aria-live="polite">
                <div className={"decision " + r.decision.replace(" ", "-")}>
                  <strong>
                    {r.decision === "compra"
                      ? "▲ COMPRA"
                      : r.decision === "venda"
                        ? "▼ VENDA"
                        : "SEM ENTRADA"}
                  </strong>
                  {r.grade && (
                    <b className={"grade g" + r.grade}>{GRADE_TEXT[r.grade]}</b>
                  )}
                  <span>{r.why}</span>
                </div>
                {r.target && r.stop && (
                  <div className="levels">
                    <div>
                      Entrada<b>{usd(r.start)}</b>
                    </div>
                    <div className="hit">
                      Take<b>{usd(r.target)}</b>
                    </div>
                    <div className="miss">
                      Stop<b>{usd(r.stop)}</b>
                    </div>
                    <div>
                      Prazo<b>Sem prazo</b>
                    </div>
                  </div>
                )}
                {r.candles?.length > 0 && (
                  <SniperChart
                    candles={r.candles}
                    entry={r.start}
                    take={r.target}
                    stop={r.stop}
                    until={r.open ? 0 : ends}
                  />
                )}
                <small>
                  {r.frame} · encerra só no take ou no stop ·{" "}
                  {r.saved
                    ? "✓ Salvo no checklist Sniper e marcado no gráfico principal"
                    : "Não salvo"}
                </small>
                {t && <TradeBox t={t} cost={r.cost} start={r.start} />}
                {r.scan && r.scan.length > 1 && (
                  <details className="drivers">
                    <summary>Cenários por tempo gráfico</summary>
                    <dl>
                      {r.scan.map((x) => (
                        <Fragment key={x.frame}>
                          <dt>
                            {x.frame === r.frame ? "▶ " : ""}
                            {x.frame} · {x.decision}
                            {x.grade ? " · " + x.grade : ""}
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
                      <dt>Cenários testados</dt>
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
                  Experimental. Notas C são operações sem vantagem estimada. O
                  resultado real em R, por nota, aparece no placar Sniper. Não é
                  recomendação de investimento.
                </small>
              </div>
            )}
          </>
        )}
      </div>
    </dialog>
  );
}
