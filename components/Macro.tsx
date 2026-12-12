import { useEffect, useState } from "react";
import type { Macro as Data } from "../lib/quant/rates";
import { stamp } from "../lib/display";

const pct = (v?: number, digits = 2) =>
  v === undefined ? "—" : v.toFixed(digits).replace(".", ",") + "%";
const pts = (v?: number) =>
  v === undefined ? "—" : v.toFixed(1).replace(".", ",");
const rank = (p?: number | null) =>
  p === undefined || p === null ? "" : " · p" + Math.round(p * 100);

/** Painel de juros, Fed e volatilidade implícita usados pelo motor. */
export default function Macro() {
  const [data, setData] = useState<Data | null>(null),
    [offline, fail] = useState(false);
  useEffect(() => {
    let live = true;
    async function refresh() {
      try {
        const r = await fetch("/api/fatores", {
          signal: AbortSignal.timeout(12000),
        });
        if (!r.ok) throw Error();
        const json = await r.json();
        if (live) {
          setData(json);
          fail(false);
        }
      } catch {
        if (live) fail(true);
      }
    }
    refresh();
    const id = setInterval(refresh, 15 * 60000);
    return () => {
      live = false;
      clearInterval(id);
    };
  }, []);
  if (!data)
    return (
      <div className="macro">
        <div className="autoTitle">Juros e volatilidade</div>
        <small>
          {offline ? "Fatores indisponíveis" : "Consultando fatores…"}
        </small>
      </div>
    );
  return (
    <div className="macro">
      <div className="autoTitle">Juros e volatilidade</div>
      <dl>
        <dt title="Banda-alvo dos Fed funds (NY Fed)">Fed funds</dt>
        <dd>
          {data.fedLow !== undefined
            ? pct(data.fedLow) + "–" + pct(data.fedHigh)
            : "—"}
        </dd>
        <dt title="Taxa efetiva e SOFR">EFFR · SOFR</dt>
        <dd>
          {pct(data.effr)} · {pct(data.sofr)}
        </dd>
        <dt title="Treasuries 3 meses, 2 e 10 anos">UST 3M · 2A · 10A</dt>
        <dd>
          {pct(data.bill3m)} · {pct(data.y2)} · {pct(data.y10)}
        </dd>
        <dt title="Juro real (TIPS) e inflação implícita de 10 anos">
          Real 10A · inflação
        </dt>
        <dd>
          {pct(data.real10)} · {pct(data.breakeven10)}
        </dd>
        <dt title="Inclinação 10 anos menos 2 anos">Curva 2–10</dt>
        <dd>
          {data.curve2s10s === undefined
            ? "—"
            : (data.curve2s10s * 100).toFixed(0) + " bps"}
        </dd>
        <dt title="Volatilidade implícita de 30 dias; p = percentil em 1 ano">
          VIX · GVZ · DVOL
        </dt>
        <dd>
          {pts(data.vix?.value)}
          {rank(data.vix?.pct)} · {pts(data.gvz?.value)}
          {rank(data.gvz?.pct)} · {pts(data.dvol?.value)}
          {rank(data.dvol?.pct)}
        </dd>
        <dt>Próximo FOMC</dt>
        <dd>{data.nextFomc ? stamp(data.nextFomc) + " BRT" : "—"}</dd>
      </dl>
    </div>
  );
}
