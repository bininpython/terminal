import { useEffect, useState } from "react";
import { usd, percent, stamp, type Asset } from "../lib/display";
import Excel from "./Excel";
type Stat = {
  asset: Asset;
  mode: string;
  total: number;
  hits: number;
  stops?: number;
  timeouts?: number;
  sum_r?: number | null;
};
import { Timing, status, duration } from "./ManualList";
export type Row = {
  first_hit_at: string | null;
  time: number;
  asset: Asset;
  mode: string;
  state: "hit" | "miss" | "unknown" | "pending" | "hypothesis";
  start: number;
  goal: number;
  probability: number;
  touch?: number | null;
  low: number;
  high: number;
  observed_price: number | null;
  observed_at: string;
  ends_at: string;
  minutes: number;
  stop?: number | null;
  take_first?: number | null;
  exit_kind?: "take" | "stop" | "timeout" | null;
  r?: number | null;
  tf?: string | null;
  decision?: string | null;
  grade?: string | null;
};
type Log = { stats: Stat[]; count: number; items: Row[] };
/** Quantidade de acertos e erros, com a taxa ao lado. */
export function tally(hits: number, total: number) {
  const misses = total - hits;
  return {
    count:
      hits +
      (hits === 1 ? " acerto" : " acertos") +
      " · " +
      misses +
      (misses === 1 ? " erro" : " erros"),
    rate:
      ((100 * hits) / total).toLocaleString("pt-BR", {
        maximumFractionDigits: 1,
      }) +
      "% de acerto em " +
      total,
  };
}
function Score({ s }: { s?: Stat }) {
  if (!s?.total) return <b>Sem resultados</b>;
  const t = tally(s.hits, s.total);
  return (
    <>
      <b>{t.count}</b>
      <small>{t.rate}</small>
    </>
  );
}
const signed = (v: number) =>
  (v >= 0 ? "+" : "−") + Math.abs(v).toFixed(2).replace(".", ",") + " R";
/** Placar do Sniper: takes, stops, saídas no prazo e resultado em R. */
function SniperScore({ s }: { s?: Stat }) {
  if (!s?.total) return <b>Sem resultados</b>;
  return (
    <>
      <b>
        {s.hits} take{s.hits === 1 ? "" : "s"} · {s.stops ?? 0} stop
        {s.stops === 1 ? "" : "s"} · {s.timeouts ?? 0} no prazo
      </b>
      <small>Resultado {signed(Number(s.sum_r ?? 0))} líquido de custos</small>
    </>
  );
}
export default function History({
  asset,
  now,
  kind: initial = "all",
}: {
  asset: Asset;
  now: number;
  kind?: string;
}) {
  const [symbol, set] = useState<Asset>(asset),
    [kind, filter] = useState(initial),
    [page, move] = useState(0);
  const [log, show] = useState<Log | null>(null),
    [error, fail] = useState(false);
  useEffect(() => {
    const ctrl = new AbortController();
    async function refresh() {
      try {
        const res = await fetch(
          "/api/historico?asset=" + symbol + "&mode=" + kind + "&page=" + page,
          { cache: "no-store", signal: ctrl.signal },
        );
        if (!res.ok) throw Error();
        const json = await res.json();
        if (!ctrl.signal.aborted) {
          show(json);
          fail(false);
        }
      } catch {
        if (!ctrl.signal.aborted) fail(true);
      }
    }
    refresh();
    const timer = setInterval(refresh, 60000);
    window.addEventListener("sniper-saved", refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener("sniper-saved", refresh);
      ctrl.abort();
    };
  }, [symbol, kind, page]);
  function reset() {
    show(null);
    fail(false);
    move(0);
  }
  return (
    <div className="journal">
      <div className="logFilters">
        <select
          aria-label="Ativo do histórico"
          value={symbol}
          onChange={(e) => {
            reset();
            set(e.target.value as Asset);
          }}
        >
          <option>XAUUSD</option>
          <option>BTCUSD</option>
        </select>
        {initial !== "sniper" && (
          <select
            aria-label="Modo do histórico"
            value={kind}
            onChange={(e) => {
              reset();
              filter(e.target.value);
            }}
          >
            <option value="all">Todos os modos</option>
            <option value="auto">Auto 30 min</option>
            <option value="manual">Manual</option>
          </select>
        )}
      </div>
      <Excel mode={kind} />
      {error ? (
        <p role="alert">Histórico indisponível. Nova tentativa em um minuto.</p>
      ) : !log ? (
        <p>Carregando…</p>
      ) : (
        <>
          {kind === "sniper" ? (
            <div className="score">
              <div>
                Seu Sniper
                <SniperScore s={log.stats.find((s) => s.mode === "sniper")} />
              </div>
            </div>
          ) : (
            <div className="score">
              <div>
                Acerto do terminal · Auto
                <Score s={log.stats.find((s) => s.mode === "auto")} />
              </div>
              <div>
                Seus alvos observados
                <Score s={log.stats.find((s) => s.mode === "manual")} />
              </div>
            </div>
          )}
          <details>
            <summary>Como contamos</summary>
            <p>
              Auto · todas as projeções deste ativo com fechamento verificável.
              Conta como acerto a última cotação nos 90 segundos anteriores ao
              prazo dentro da faixa de ±0,1% da mediana.
            </p>
            <p>
              Manual · seus alvos encontrados nas amostras de um minuto até o
              prazo. O tempo é aproximado. Para velas do BTC usamos o horário de
              fechamento do minuto. Toques entre amostras podem escapar.
              Hipóteses, pendências e casos sem dados suficientes ficam fora das
              taxas.
            </p>
          </details>
          <p>
            Este navegador · {log.count}{" "}
            {log.count === 1 ? "registro" : "registros"} · Brasília
          </p>
          {log.items.map((r, i) => {
            const auto = r.mode === "auto";
            const label = !auto
              ? status(r, now)
              : {
                  hit: auto ? "Acerto" : "Alvo observado",
                  miss: auto ? "Fora da faixa" : "Não observado",
                  unknown: "Sem dados",
                  pending: "Pendente",
                  hypothesis: "Hipótese",
                }[r.state];
            return (
              <details className="record" key={r.time + "-" + i}>
                <summary>
                  <span>
                    {auto
                      ? "Auto 30 min"
                      : r.mode === "sniper"
                        ? "Sniper " +
                          (r.tf ?? "") +
                          " · " +
                          (r.decision ?? "") +
                          (r.grade ? " · nota " + r.grade : "")
                        : "Manual"}{" "}
                    · {stamp(r.time)}
                    <b>
                      {usd(r.goal)} ·{" "}
                      {r.take_first != null
                        ? percent(r.take_first) + " de take"
                        : auto && r.touch == null
                          ? percent(r.probability) + " na faixa"
                          : percent(r.touch ?? r.probability) + " de toque"}
                    </b>
                    {r.stop != null && <small>Stop {usd(r.stop)}</small>}
                  </span>
                  <span className={r.state}>
                    {label}
                    {r.r != null && <small>{signed(r.r)}</small>}
                    {!auto && r.first_hit_at && (
                      <small>
                        Em ≈ {duration(Date.parse(r.first_hit_at) - r.time)}
                      </small>
                    )}
                  </span>
                </summary>
                {auto ? (
                  <small>
                    Início {usd(r.start)} · Até {stamp(r.ends_at)}
                  </small>
                ) : (
                  <Timing r={r} />
                )}
                {auto && (
                  <small>
                    {percent(r.probability)} de fechar entre {usd(r.low)} e{" "}
                    {usd(r.high)}
                  </small>
                )}
                {auto && r.observed_price != null && (
                  <small>
                    Última amostra {usd(r.observed_price)} ·{" "}
                    {stamp(r.observed_at)}
                  </small>
                )}
              </details>
            );
          })}
          {log.count > 12 && (
            <div className="pager">
              <button
                disabled={!page}
                onClick={() => {
                  show(null);
                  move(page - 1);
                }}
              >
                Anterior
              </button>
              {page + 1} / {Math.ceil(log.count / 12)}
              <button
                disabled={(page + 1) * 12 >= log.count}
                onClick={() => {
                  show(null);
                  move(page + 1);
                }}
              >
                Próxima
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
