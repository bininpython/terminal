import { useEffect, useRef, useState } from "react";
import { DateTime } from "luxon";
import { X } from "lucide-react";
import { zone } from "../lib/config";
import {
  type estimate,
  type simulate,
  units,
  type RequestMode,
  type Quote,
} from "../lib/forecast";

import { portuguese } from "../lib/pt";

const br = (t: number) =>
  DateTime.fromMillis(t, { zone }).toFormat("dd/MM/yy HH:mm");
const price = (p: number) =>
  p.toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
const pct = (p: number) =>
  p < 0.001
    ? "< 0,1%"
    : p > 0.999
      ? "> 99,9%"
      : (100 * p).toFixed(1).replace(".", ",") + "%";
function amount(s: string) {
  const value = s.trim();
  if (
    !/^(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d{1,6})?$/.test(value) &&
    !/^\d+\.\d{1,2}$/.test(value)
  )
    return NaN;
  return Number(
    (value.includes(",") || /\.\d{3}$/.test(value)
      ? value.replaceAll(".", "")
      : value
    ).replace(",", "."),
  );
}

type Snapshot = {
  mode: RequestMode;
  model: NonNullable<ReturnType<typeof estimate>>;
  out: ReturnType<typeof simulate>;
  start: number;
  target: number | null;
  time: number;
  quote: Quote | null;
  minutes: number;
  sigma: number;
  reason: string;
  hypothetical: boolean;
  active: number;
  saved: boolean;
  history: string;
};
type Props = {
  mode: RequestMode | null;
  change: (mode: RequestMode) => void;
  close: () => void;
  now: number;
};
export default function Forecast({ mode, change, close, now }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [manual, setManual] = useState(""),
    [target, setTarget] = useState("");
  const [n, count] = useState("1"),
    [unit, measure] = useState<keyof typeof units>("h");
  const [result, save] = useState<Snapshot | null>(null),
    [error, fail] = useState(""),
    [busy, loading] = useState(false);
  const [reference, setRef] = useState<Quote | null>(null);
  const req = useRef<AbortController | null>(null);
  const auto = mode === "auto";
  const duration = n + unit;
  function reset() {
    save(null);
    fail("");
  }
  async function execute(payload: object) {
    req.current?.abort();
    const ctrl = new AbortController();
    req.current = ctrl;
    loading(true);
    save(null);
    fail("");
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
        setRef(json.quote);
      }
    } catch {
      if (!ctrl.signal.aborted)
        fail("Não foi possível consultar o servidor. Tente novamente.");
    } finally {
      if (!ctrl.signal.aborted) loading(false);
    }
  }
  useEffect(() => {
    const el = dialog.current!;
    if (!mode) {
      el.close();
      return;
    }
    el.showModal();
    const timer = setTimeout(() => {
      save(null);
      fail("");
      loading(false);
      if (mode === "auto") execute({ mode: "auto" });
    }, 0);
    const ctrl = new AbortController();
    function refresh() {
      fetch("/api/cotacao", { signal: ctrl.signal })
        .then((r) => r.json())
        .then((v) => {
          if (!ctrl.signal.aborted) setRef(v.current || null);
        })
        .catch(() => {});
    }
    if (mode === "manual") refresh();
    const id = setInterval(() => {
      if (mode === "manual") refresh();
    }, 60000);
    return () => {
      clearTimeout(timer);
      clearInterval(id);
      ctrl.abort();
      req.current?.abort();
    };
  }, [mode]);
  const start = manual.trim() ? amount(manual) : reference?.price;
  const m = result?.model;
  const label = auto ? "30 min" : duration;
  return (
    <dialog
      ref={dialog}
      className="projection"
      aria-labelledby="forecast-title"
      onCancel={close}
    >
      <h2 id="forecast-title">
        Monte Carlo · XAU/USD
        <button aria-label="Fechar simulação" onClick={close}>
          <X />
        </button>
      </h2>
      <div className="bodyForecast">
        <div className="modes">
          <button aria-pressed={!auto} onClick={() => change("manual")}>
            Manual
          </button>
          <button
            aria-pressed={auto}
            onClick={() => (auto ? execute({ mode: "auto" }) : change("auto"))}
            disabled={auto && busy}
          >
            Automático · 30 min
          </button>
        </div>
        <div className="quoteLine">
          <div>
            <small>
              Referência ·{" "}
              <a
                target="_blank"
                rel="noreferrer"
                href="https://gold-api.com/faqs"
              >
                Gold API ↗
              </a>
            </small>
            <strong>{reference ? "US$ " + price(reference.price) : "—"}</strong>
          </div>
          <div>
            {reference && <span>{br(reference.time)} BRT</span>}
            <small>Pode divergir da OANDA</small>
          </div>
        </div>
        {auto ? (
          <button
            className="again"
            disabled={busy}
            onClick={() => execute({ mode: "auto" })}
          >
            Atualizar projeção de 30 min
          </button>
        ) : (
          <>
            <form
              className="parameters"
              onSubmit={(e) => {
                e.preventDefault();
                if (manual.trim() && !start) {
                  fail("Preço inicial inválido.");
                  return;
                }
                execute({
                  mode: "manual",
                  n: Number(n),
                  unit,
                  start: manual.trim() ? start : null,
                  target: amount(target),
                });
              }}
            >
              <label>
                Preço inicial (USD)
                <input
                  disabled={busy}
                  inputMode="decimal"
                  placeholder={
                    reference ? price(reference.price) : "Preço manual"
                  }
                  value={manual}
                  onChange={(e) => {
                    reset();
                    setManual(e.target.value);
                  }}
                />
              </label>
              <label>
                Alvo (USD)
                <input
                  disabled={busy}
                  inputMode="decimal"
                  placeholder="Digite o preço"
                  value={target}
                  onChange={(e) => {
                    reset();
                    setTarget(e.target.value);
                  }}
                />
              </label>
              <div className="duration">
                <label>
                  Prazo
                  <input
                    aria-label="Prazo"
                    type="number"
                    required
                    disabled={busy}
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
                  disabled={busy}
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
                <button type="submit" disabled={busy}>
                  Simular {duration}
                </button>
              </div>
            </form>
            <div className="quick">
              Alvo relativo{" "}
              {[-0.5, -0.25, 0.25, 0.5].map((v) => (
                <button
                  key={v}
                  disabled={busy || !start || start <= 0}
                  onClick={() => {
                    reset();
                    setTarget(
                      (start! * (1 + v / 100)).toFixed(2).replace(".", ","),
                    );
                  }}
                >
                  {v > 0 ? "+" : ""}
                  {String(v).replace(".", ",")}%
                </button>
              ))}
            </div>
          </>
        )}
        {busy && (
          <p role="status">Consultando fontes e simulando 50 mil cenários…</p>
        )}
        {error && <p role="alert">{error}</p>}
        {result && m && result.mode === mode && (
          <div className="outcome" aria-live="polite">
            {result.reason && (
              <p className="alert">
                {result.reason}. Cenário hipotético, sem projeção ao vivo.
              </p>
            )}
            <strong>
              {result.hypothetical ? "Hipótese" : "Simulação"} · US${" "}
              {price(result.start)} → US${" "}
              {price(result.target ?? result.out.median)}
              {auto ? " (mediana)" : ""}
            </strong>
            <small>
              {br(result.time)} a {br(result.time + result.minutes * 60000)} BRT{" "}
              {now >= result.time + result.minutes * 60000 ? "· Encerrada" : ""}
            </small>
            {auto ? (
              <>
                <div className="chances">
                  <div>
                    Terminar em alta<b>{pct(result.out.up)}</b>
                  </div>
                  <div>
                    Terminar em queda<b>{pct(result.out.down)}</b>
                  </div>
                </div>
                <p>
                  <strong>{pct(result.out.inside)}</strong> dos cenários
                  terminam entre US$ {price(result.out.bandLow)} e US${" "}
                  {price(result.out.bandHigh)} (±0,1% da mediana).
                </p>
              </>
            ) : (
              <>
                <div className="chances">
                  <div>
                    Tocar em até {label}
                    <b>{pct(result.out.touch)}</b>
                  </div>
                  <div>
                    Terminar{" "}
                    {result.target! > result.start
                      ? "em ou acima"
                      : "em ou abaixo"}
                    <b>{pct(result.out.finish)}</b>
                  </div>
                </div>
                <div>
                  Mediana em {label} <b>US$ {price(result.out.median)}</b>
                </div>
              </>
            )}
            <p>
              Faixa central de 80% · US$ {price(result.out.low)} a{" "}
              {price(result.out.high)}
            </p>
            <small>
              Volatilidade no prazo ·{" "}
              {(result.sigma * 100).toFixed(3).replace(".", ",")}% · {m.count}{" "}
              variações{" "}
              {m.direct
                ? "intradiárias (" + result.history + ")"
                : "diárias do NBP (aproximação)"}{" "}
              ·{" "}
              {result.active
                ? result.active.toLocaleString("pt-BR", {
                    maximumFractionDigits: 2,
                  }) + " h de sessão estimada"
                : "sessão fechada, duração teórica"}
            </small>
            <p>
              Contexto macro · {m.available.join(", ") || "indisponível"}
              {m.available.length < 3 ? " · cobertura parcial" : ""}
            </p>
            {m.nearby.slice(0, 3).map((e) => (
              <small key={e.title + e.time}>
                {e.agency} · {br(e.time)} · {portuguese(e)}{" "}
                {e.agency === "Fed" ? "(publicado)" : "(previsto)"}
              </small>
            ))}
            {m.nearby.length > 3 && (
              <small>+ {m.nearby.length - 3} eventos no prazo</small>
            )}
            <small>
              {m.adjusted
                ? "Ajuste de volatilidade × " +
                  m.factor.toFixed(3).replace(".", ",") +
                  " por " +
                  m.comparable +
                  " intervalos comparáveis."
                : m.nearby.length
                  ? "Sem ajuste. " +
                    m.comparable +
                    " intervalos comparáveis (mínimo 12)."
                  : "Sem evento próximo nas fontes disponíveis."}
            </small>
            <small className={result.saved ? "ok" : "alert"}>
              {result.saved
                ? "Registrado no Supabase"
                : "Sem gravação no Supabase"}
            </small>
          </div>
        )}
        <p>
          50 mil cenários hipotéticos. As probabilidades não foram validadas no
          mercado.
        </p>
        <details>
          <summary>Como interpretar</summary>
          <p>
            O modo automático calcula a mediana e a frequência de encerramento
            perto dela. Quando há histórico intradiário suficiente, considera a
            tendência recente com peso reduzido. Sem ele, o modelo assume
            retorno esperado zero.
          </p>
          <p>
            O toque inclui preços que cruzam o alvo e voltam. A duração
            considera pausas regulares e fins de semana, sem calendário de
            feriados. Se toda a janela estiver fechada, o cenário supõe
            negociação contínua hipotética. Prazos longos ampliam a incerteza.
          </p>
          <p>
            O modelo cruza a agenda até o fim do prazo com publicações do Fed na
            última hora. O efeito histórico altera a volatilidade quando há
            amostras suficientes. Títulos não indicam direção. Resultados e
            dados usados ficam registrados no Supabase, sem login.
          </p>
        </details>
      </div>
    </dialog>
  );
}
