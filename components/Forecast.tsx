import { useCallback, useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { units, type Quote, type simulate } from "../lib/forecast";
import {
  type Asset,
  type Panel,
  usd,
  percent,
  stamp,
  numberInput,
} from "../lib/display";
import History from "./History";
type Result = {
  asset: Asset;
  mode: Panel;
  minutes: number;
  time: number;
  start: number;
  target: number;
  out: ReturnType<typeof simulate>;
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
                    {auto ? "Preço projetado em 30 min" : "Preço-alvo"}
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
                {auto && (
                  <p className="closingRange">
                    <b>{percent(r.out.inside)}</b> de terminar entre{" "}
                    {usd(r.out.bandLow)} e {usd(r.out.bandHigh)}.
                  </p>
                )}
                <small>
                  Simulação · {asset === "BTCUSD" ? "Coinbase" : "Gold API"} ·{" "}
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
