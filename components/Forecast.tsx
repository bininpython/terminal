import { useCallback, useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { units, type Quote } from "../lib/forecast";
import type { Model, Outcome } from "../lib/quant/model";
import {
  type Asset,
  type Panel,
  usd,
  percent,
  stamp,
  numberInput,
} from "../lib/display";
import History from "./History";
import TradeBox from "./TradeBox";
import type { Trade } from "../lib/quant/barrier";
const brt = (t: number) => stamp(t);
const pp = (v: number) => (100 * v).toFixed(2).replace(".", ",") + "%";
/** Decomposição do cálculo: volatilidade, eventos, caudas e juros. */
function Drivers({ r }: { r: Result }) {
  const m = r.model;
  if (!m || !r.out.q) return null;
  const diff = m.diffusionVar / (m.diffusionVar + m.eventVar || 1);
  return (
    <details className="drivers">
      <summary>Como o motor calculou</summary>
      <dl>
        <dt>Desvio no prazo</dt>
        <dd>
          {pp(m.sigma)} · {m.hours.toFixed(1).replace(".", ",")} h de mercado
        </dd>
        <dt>Faixa 5%–95%</dt>
        <dd>
          {usd(r.out.q[0])} a {usd(r.out.q[18])}
        </dd>
        <dt>Volatilidade recente</dt>
        <dd>
          {m.direct
            ? pp(Math.sqrt(m.shortVar * 8760)) + " a.a. · " + m.estimator
            : "sem velas recentes · âncora diária"}
        </dd>
        <dt>Âncora de longo prazo</dt>
        <dd>
          {pp(Math.sqrt(m.anchorVar * 8760))} a.a.
          {m.implied
            ? " · " +
              m.implied.name +
              " " +
              m.implied.level.toFixed(1).replace(".", ",") +
              (m.implied.pct !== null
                ? " (p" + Math.round(100 * m.implied.pct) + ")"
                : "")
            : ""}
        </dd>
        <dt>Ajustes intradiários</dt>
        <dd>
          sazonalidade ×{m.seasonal.toFixed(2).replace(".", ",")} · reversão ×
          {m.varianceRatio.toFixed(2).replace(".", ",")}
        </dd>
        <dt>Eventos no prazo</dt>
        <dd>
          {m.shocks.length
            ? m.shocks
                .map((e) => e.kind + " " + brt(e.time) + " (±" + pp(e.sd) + ")")
                .join(" · ")
            : "nenhum agendado"}
          {m.shocks.length
            ? " · " + Math.round(100 * (1 - diff)) + "% da variância"
            : ""}
        </dd>
        <dt>Caudas</dt>
        <dd>
          {r.out.nu >= 200
            ? "normal"
            : "t de Student, ν = " + r.out.nu.toFixed(1).replace(".", ",")}
        </dd>
        <dt>Juros (carregamento)</dt>
        <dd>
          {m.carry.source === "nenhuma"
            ? "sem taxa"
            : m.carry.source + " " + pp(m.carry.rate) + " a.a."}{" "}
          · a termo {usd(r.start * Math.exp(m.drift))}
        </dd>
      </dl>
    </details>
  );
}
type Result = {
  asset: Asset;
  mode: Panel;
  minutes: number;
  time: number;
  start: number;
  target: number;
  out: Outcome & { trade?: Trade | null };
  stop?: number | null;
  model?: Model;
  session?: string;
  reason: string;
  saved: boolean;
  draftId?: string;
  hypothetical: boolean;
};
type Props = {
  asset: Asset;
  mode: Panel | null;
  change: (mode: Panel) => void;
  close: () => void;
  now: number;
};
export default function Forecast({ asset, mode, change, close, now }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [stopText, setStop] = useState("");
  const [target, input] = useState(""),
    [n, count] = useState("1"),
    [unit, measure] = useState<keyof typeof units>("h");
  const [result, save] = useState<Result | null>(null),
    [error, fail] = useState(""),
    [busy, loading] = useState(false);
  const [ref, setRef] = useState<Quote | null>(null);
  const req = useRef<AbortController | null>(null);
  const [saving, setSaving] = useState(false);
  async function confirm(r: Result) {
    if (!r.draftId || saving || r.saved) return;
    setSaving(true);
    fail("");
    try {
      const res = await fetch("/api/checklist", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ draftId: r.draftId }),
        signal: AbortSignal.timeout(12000),
      });
      if (res.status === 410) {
        fail("Cálculo expirado. Calcule novamente.");
        return;
      }
      if (!res.ok || !(await res.json()).saved) throw Error();
      save((old) =>
        old?.draftId === r.draftId && old ? { ...old, saved: true } : old,
      );
      window.dispatchEvent(new Event("checklist-saved"));
    } catch {
      fail("Não foi possível confirmar. Tente salvar novamente.");
    } finally {
      setSaving(false);
    }
  }
  const auto = mode === "auto";
  function reset() {
    save(null);
    fail("");
  }
  const execute = useCallback(async (payload: object) => {
    req.current?.abort();
    const ctrl = new AbortController();
    req.current = ctrl;
    loading(true);
    reset();
    try {
      const r = await fetch("/api/projecao", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
        signal: AbortSignal.any([ctrl.signal, AbortSignal.timeout(30000)]),
      });
      const json = await r.json();
      if (ctrl.signal.aborted) return;
      if (!r.ok) fail(json.error || "Falha na projeção.");
      else {
        save(json);
        if (json.saved) window.dispatchEvent(new Event("projection-saved"));
        setRef(json.quote);
      }
    } catch {
      if (!ctrl.signal.aborted) fail("Falha na consulta. Tente novamente.");
    } finally {
      if (!ctrl.signal.aborted) loading(false);
    }
  }, []);
  useEffect(() => {
    const el = dialog.current!;
    if (!mode) {
      el.close();
      return;
    }
    el.showModal();
    const ctrl = new AbortController();
    function refresh() {
      fetch(asset === "BTCUSD" ? "/api/btc" : "/api/cotacao", {
        signal: ctrl.signal,
        cache: "no-store",
      })
        .then((r) => r.json())
        .then((v) => {
          if (!ctrl.signal.aborted) setRef(v.current || null);
        })
        .catch(() => {});
    }
    const timer = setTimeout(() => {
      save(null);
      fail("");
      loading(false);
      setRef(null);
      if (mode === "auto") execute({ mode, asset });
      if (mode === "manual") refresh();
    }, 0);
    const id = setInterval(() => {
      if (mode === "manual") refresh();
    }, 30000);
    return () => {
      clearTimeout(timer);
      clearInterval(id);
      ctrl.abort();
      req.current?.abort();
    };
  }, [mode, asset, execute]);
  const r = result?.asset === asset && mode === result.mode ? result : null;
  return (
    <dialog
      ref={dialog}
      className="projection compact"
      onCancel={close}
      aria-labelledby="forecast-title"
    >
      <h2 id="forecast-title">
        {mode === "log"
          ? "Histórico e acertos"
          : asset + " · " + (auto ? "30 minutos" : "Manual")}
        <button aria-label="Fechar simulação" onClick={close}>
          <X />
        </button>
      </h2>
      <div className="bodyForecast">
        {mode === "log" ? (
          <History now={now} asset={asset} />
        ) : (
          <>
            {!auto && (
              <>
                <div className="quoteLine">
                  Cotação de referência
                  <strong>
                    {r ? usd(r.start) : ref ? usd(ref.price) : "—"}
                  </strong>
                </div>
                <form
                  className="targetForm"
                  onSubmit={(e) => {
                    e.preventDefault();
                    execute({
                      mode,
                      asset,
                      n: Number(n),
                      unit,
                      target: numberInput(target),
                      stop: stopText.trim() ? numberInput(stopText) : null,
                    });
                  }}
                >
                  <label>
                    Preço-alvo (USD)
                    <input
                      autoFocus
                      required
                      disabled={busy || saving}
                      inputMode="decimal"
                      placeholder="Digite o alvo"
                      value={target}
                      onChange={(e) => {
                        reset();
                        input(e.target.value);
                      }}
                    />
                  </label>
                  <label>
                    Stop (opcional)
                    <input
                      disabled={busy || saving}
                      inputMode="decimal"
                      placeholder="Sem stop"
                      value={stopText}
                      onChange={(e) => {
                        reset();
                        setStop(e.target.value);
                      }}
                    />
                  </label>
                  <label>
                    Prazo
                    <input
                      aria-label="Prazo"
                      type="number"
                      required
                      disabled={busy || saving}
                      min={1}
                      max={Math.floor(525600 / units[unit])}
                      step={1}
                      value={n}
                      onChange={(e) => {
                        reset();
                        count(e.target.value);
                      }}
                    />
                  </label>
                  <select
                    disabled={busy || saving}
                    aria-label="Unidade do prazo"
                    value={unit}
                    onChange={(e) => {
                      reset();
                      measure(e.target.value as keyof typeof units);
                    }}
                  >
                    <option value="min">Minutos</option>
                    <option value="h">Horas</option>
                    <option value="d">Dias</option>
                    <option value="sem">Semanas</option>
                  </select>
                  <button type="submit" disabled={busy || saving}>
                    Calcular probabilidade
                  </button>
                </form>
              </>
            )}
            {busy && <p role="status">Calculando cenários…</p>}
            {error && <p role="alert">{error}</p>}
            {r && (
              <div className="outcome" aria-live="polite">
                {r.reason && (
                  <p className="alert">{r.reason}. Apenas hipótese.</p>
                )}
                <small>
                  {usd(r.start)} → {stamp(r.time + r.minutes * 60000)} BRT{" "}
                  {now >= r.time + r.minutes * 60000 ? "· Encerrada" : ""}
                </small>
                <div className="targetPair">
                  <div className="estimate">
                    {auto ? "Preço projetado em 30 min" : "Take (alvo)"}
                    <b>{usd(r.out.goal)}</b>
                  </div>
                  <div className="chance">
                    <strong>
                      {r.start === r.out.goal ? "100%" : percent(r.out.touch)}
                    </strong>
                    <span>
                      {r.start === r.out.goal
                        ? "Alvo já atingido no início"
                        : auto
                          ? "de tocar o alvo em até 30 min"
                          : "de tocar o alvo até o prazo"}
                    </span>
                  </div>
                </div>
                {r.out.trade && r.stop != null && (
                  <TradeBox t={r.out.trade} start={r.start} />
                )}
                {auto && (
                  <p className="closingRange">
                    <b>{percent(r.out.inside)}</b> de terminar entre{" "}
                    {usd(r.out.bandLow)} e {usd(r.out.bandHigh)}.
                  </p>
                )}
                {r.session && !r.reason && (
                  <small>{r.session}: parte do prazo sem negociação.</small>
                )}
                <Drivers r={r} />
                <small>
                  Modelo quantitativo v6 ·{" "}
                  {asset === "BTCUSD" ? "Coinbase" : "Gold API"} ·{" "}
                  {r.saved ? "Salva" : "Não salva"}
                </small>
                {!auto && (
                  <>
                    <small>
                      Prazo desde o cálculo · {stamp(r.time)} BRT
                      {r.hypothetical ? " · Sem apuração" : ""}
                    </small>
                    <button
                      className="saveTarget"
                      disabled={
                        saving ||
                        r.saved ||
                        !r.draftId ||
                        now >= r.time + r.minutes * 60000
                      }
                      onClick={() => confirm(r)}
                    >
                      {r.saved
                        ? "✓ Salvo no checklist"
                        : saving
                          ? "Salvando…"
                          : "Salvar no checklist"}
                    </button>
                    {!r.draftId && (
                      <small>
                        Histórico indisponível. Tente calcular novamente.
                      </small>
                    )}
                  </>
                )}
              </div>
            )}
            <div className="pager">
              <button onClick={() => change("log")}>Histórico e acertos</button>
              {auto && (
                <button
                  disabled={busy || saving}
                  onClick={() => execute({ mode, asset })}
                >
                  Recalcular
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </dialog>
  );
}
