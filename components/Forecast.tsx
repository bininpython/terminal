import { useEffect, useRef, useState } from "react";
import { DateTime } from "luxon";
import { X } from "lucide-react";
import { zone } from "../lib/config";
import { estimate, simulate, hour, warning, type Quote } from "../lib/forecast";
import type { Reports } from "../lib/types";
import type { Point } from "../lib/gold";
import { portuguese } from "../lib/pt";

const br = (t: number) =>
  DateTime.fromMillis(t, { zone }).toFormat("dd/MM HH:mm:ss");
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
type Spot = { current: Quote; history: Quote[]; stale?: boolean };
type Snapshot = {
  model: NonNullable<ReturnType<typeof estimate>>;
  out: ReturnType<typeof simulate>;
  start: number;
  target: number;
  time: number;
  manual: boolean;
  refTime?: number;
  reason: string;
};
export default function Forecast({
  data,
  now,
  open,
  close,
}: {
  data: Reports | null;
  now: number;
  open: boolean;
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [spot, setSpot] = useState<Spot | null>(null);
  const [daily, setDaily] = useState<{
    points: Point[];
    stale?: boolean;
  } | null>(null);
  const [manual, setManual] = useState(""),
    [target, setTarget] = useState("");
  const [result, save] = useState<Snapshot | null>(null),
    [error, fail] = useState("");
  const [loaded, ready] = useState(false);
  useEffect(() => {
    let active = true;
    async function poll() {
      try {
        const response = await fetch("/api/cotacao", {
          signal: AbortSignal.timeout(10000),
        });
        if (!response.ok) throw Error();
        const value = await response.json();
        if (active) setSpot(value);
      } catch {
        if (active) setSpot((s) => (s ? { ...s, stale: true } : null));
      } finally {
        if (active) ready(true);
      }
    }
    poll();
    const id = setInterval(poll, 60000);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, []);
  useEffect(() => {
    const el = dialog.current!;
    if (!open) {
      el.close();
      return;
    }
    el.showModal();
    let active = true;
    async function load() {
      try {
        const r = await fetch("/api/ouro", {
          signal: AbortSignal.timeout(15000),
        });
        if (!r.ok) throw Error();
        const value = await r.json();
        if (active) setDaily(value);
      } catch {
        if (active) setDaily({ points: [], stale: true });
      }
    }
    load();
    const id = setInterval(load, 1800000);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, [open]);
  const reason = spot
    ? spot.stale
      ? "Cotação desatualizada"
      : warning(spot.current, now)
    : loaded
      ? "Gold API indisponível"
      : "Aguardando cotação";
  const start = manual.trim() ? amount(manual) : spot?.current.price;
  function reset() {
    save(null);
    fail("");
  }
  function run() {
    reset();
    const y = amount(target);
    if (!now) return fail("Aguardando a hora da rede.");
    if (!start || !Number.isFinite(start) || start <= 0)
      return fail("Informe um preço inicial válido.");
    if (!Number.isFinite(y) || y <= 0 || Math.abs(y - start) < 0.000001)
      return fail("Informe um alvo positivo diferente do preço inicial.");
    const points = daily?.points || [];
    const stale =
      daily?.stale ||
      !points.length ||
      now - Date.parse(points.at(-1)!.date) > 7 * 24 * hour;
    const model = estimate(
      stale ? [] : points,
      reason ? [] : spot?.history || [],
      data,
      now,
    );
    if (!model)
      return fail(
        "Sem histórico recente suficiente para estimar a volatilidade.",
      );
    const out = simulate(start, y, model.sigma);
    save({
      model,
      out,
      start,
      target: y,
      time: now,
      manual: !!manual.trim(),
      refTime: spot?.current.time,
      reason,
    });
  }
  const m = result?.model;
  return (
    <dialog
      className="projection"
      ref={dialog}
      aria-labelledby="forecast-title"
      onCancel={close}
    >
      <h2 id="forecast-title">
        Monte Carlo · XAU/USD · 1 hora
        <button aria-label="Fechar simulação" onClick={close}>
          <X />
        </button>
      </h2>
      <div className="bodyForecast">
        <div className="quoteLine">
          <div>
            <small>
              Referência ·{" "}
              <a
                href="https://gold-api.com/faqs"
                target="_blank"
                rel="noreferrer"
              >
                Gold API ↗
              </a>
            </small>
            <strong>{spot ? "US$ " + price(spot.current.price) : "—"}</strong>
          </div>
          <div>
            {spot && <span>{br(spot.current.time)} BRT</span>}
            <small>Pode divergir da OANDA</small>
          </div>
        </div>
        {reason && (
          <p className="alert">
            {reason}. Apenas cenário hipotético, sem projeção ao vivo.
          </p>
        )}
        <form
          className="parameters"
          onSubmit={(e) => {
            e.preventDefault();
            run();
          }}
        >
          <label>
            Preço inicial (USD)
            <input
              inputMode="decimal"
              placeholder={spot ? price(spot.current.price) : "Preço manual"}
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
              autoFocus
              inputMode="decimal"
              placeholder="Digite o preço"
              value={target}
              onChange={(e) => {
                reset();
                setTarget(e.target.value);
              }}
            />
          </label>
          <button disabled={!now || !daily} type="submit">
            Simular 1h
          </button>
        </form>
        <div className="quick">
          Alvo relativo{" "}
          {[-0.5, -0.25, 0.25, 0.5].map((n) => (
            <button
              key={n}
              disabled={!start || start <= 0}
              onClick={() => {
                reset();
                setTarget(
                  (start! * (1 + n / 100)).toFixed(2).replace(".", ","),
                );
              }}
            >
              {n > 0 ? "+" : ""}
              {String(n).replace(".", ",")}%
            </button>
          ))}
        </div>
        {error && <p role="alert">{error}</p>}
        {!daily && <p>Consultando histórico…</p>}
        {result && m && (
          <div className="outcome" aria-live="polite">
            <strong>
              {result.manual || result.reason ? "Hipótese" : "Simulação"} · US${" "}
              {price(result.start)} → US$ {price(result.target)}
            </strong>
            <small>
              {br(result.time)} a {br(result.time + hour)} BRT{" "}
              {now >= result.time + hour
                ? "· Encerrada"
                : now - result.time > 120000
                  ? "· Recalcule para atualizar"
                  : ""}
            </small>
            <div className="chances">
              <div>
                Tocar em até 1h<b>{pct(result.out.touch)}</b>
              </div>
              <div>
                Terminar{" "}
                {result.target > result.start ? "em ou acima" : "em ou abaixo"}
                <b>{pct(result.out.finish)}</b>
              </div>
            </div>
            <div>
              Mediana em 1h <b>US$ {price(result.out.median)}</b>
            </div>
            <p>
              Faixa central de 80% dos preços finais · US${" "}
              {price(result.out.low)} a {price(result.out.high)}
            </p>
            <small>
              Volatilidade de 1h {(m.sigma * 100).toFixed(3).replace(".", ",")}%
              ·{" "}
              {m.direct
                ? m.count + " variações intradiárias da Gold API"
                : m.count +
                  " variações diárias do NBP até " +
                  m.last?.split("-").reverse().join("/") +
                  " · aproximação diária ÷ √23"}
            </small>
            <p>
              Contexto macro · {m.available.join(", ") || "indisponível"}
              {m.available.length < 3 ? " · cobertura parcial" : ""}
            </p>
            {m.nearby.map((e) => (
              <small key={e.title + e.time}>
                {e.agency} · {br(e.time)} · {portuguese(e)}{" "}
                {e.agency === "Fed" ? "(publicado)" : "(previsto)"}
              </small>
            ))}
            <small>
              {m.adjusted
                ? "Ajuste de volatilidade × " +
                  m.factor.toFixed(2).replace(".", ",") +
                  " por " +
                  m.comparable +
                  " intervalos diários comparáveis."
                : m.nearby.length
                  ? "Sem ajuste. Apenas " +
                    m.comparable +
                    " intervalos comparáveis (mínimo 12)."
                  : "Sem evento próximo nas fontes disponíveis. Volatilidade sem ajuste."}
            </small>
          </div>
        )}
        <p>
          50 mil cenários hipotéticos. As porcentagens dependem do modelo e não
          foram validadas como probabilidades futuras.
        </p>
        <details>
          <summary>Como interpretar</summary>
          <p>
            O toque inclui trajetórias que cruzam o alvo e voltam. O
            encerramento considera só o preço final. A referência é atualizada a
            cada minuto. Deixe o preço inicial vazio para usá-la. O resultado
            fica fixo até a próxima simulação.
          </p>
          <p>
            Movimento browniano geométrico sem tendência no preço. O modelo usa
            retornos intradiários quando há pelo menos 36 intervalos recentes de
            cerca de cinco minutos. Na ausência deles, distribui a variância
            diária do NBP por 23 horas. Essa hipótese ignora diferenças de
            liquidez, saltos e sazonalidade.
          </p>
          <p>
            A agenda cobre a última e a próxima hora. O Fed entra apenas após a
            publicação na última hora. Com histórico suficiente, o modelo ajusta
            a volatilidade pelos dias com eventos semelhantes. Títulos não
            informam surpresa econômica nem direção. O cálculo pressupõe uma
            hora contínua de negociação.
          </p>
        </details>
      </div>
    </dialog>
  );
}
