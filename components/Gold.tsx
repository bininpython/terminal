import { memo, useEffect, useState } from "react";
import { frequencies, type Point } from "../lib/gold";
export default memo(function Gold() {
  const [report, set] = useState<{ points: Point[]; stale?: boolean } | null>(
    null,
  );
  const [size, windowSize] = useState(60),
    [after, condition] = useState(0);
  useEffect(() => {
    let active = true;
    async function read() {
      try {
        const r = await fetch("/api/ouro", {
          signal: AbortSignal.timeout(14000),
        });
        if (!r.ok) throw Error();
        const data = await r.json();
        if (active) set(data);
      } catch {
        if (active)
          set((prev) => ({ points: prev?.points || [], stale: true }));
      }
    }
    read();
    const timer = setInterval(read, 1800000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);
  const points = report?.points || [];
  const { total, up, down, flat } = frequencies(points, size, after);
  const pct = (n: number) =>
    (n / total).toLocaleString("pt-BR", {
      style: "percent",
      minimumFractionDigits: 1,
    });
  return (
    <div className="gold">
      <div className="goldTop">
        <strong>Ouro em USD · histórico diário</strong>
        <select
          aria-label="Janela diária"
          value={size}
          onChange={(e) => windowSize(+e.target.value)}
        >
          {[30, 60, 120].map((n) => (
            <option key={n} value={n}>
              {n} variações
            </option>
          ))}
        </select>
        <select
          aria-label="Variação anterior"
          value={after}
          onChange={(e) => condition(+e.target.value)}
        >
          <option value={0}>Todos os dias</option>
          <option value={1}>Após alta</option>
          <option value={-1}>Após queda</option>
        </select>
      </div>
      {total >= 10 ? (
        <>
          <div className="rates">
            <b>↑ Alta {pct(up)}</b>
            <b>↓ Queda {pct(down)}</b>
            <span>Igual {pct(flat)}</span>
          </div>
          <div className="bar">
            <i style={{ width: (100 * up) / total + "%" }} />
            <i style={{ width: (100 * down) / total + "%" }} />
          </div>
        </>
      ) : (
        <p>
          {!report
            ? "Consultando histórico…"
            : !points.length
              ? "Histórico indisponível"
              : "Amostra insuficiente (mínimo de 10)"}
        </p>
      )}
      <small>
        <a href="https://api.nbp.pl/" target="_blank" rel="noreferrer">
          NBP ↗
        </a>{" "}
        ·{" "}
        {points.length > 0 && (
          <>
            {report?.stale ? "Desatualizado · " : ""}
            {total} observações até{" "}
            {points.at(-1)?.date.split("-").reverse().join("/")} ·{" "}
          </>
        )}
        Frequência histórica, sem previsão para M15.
      </small>
    </div>
  );
});
