import type { Trade } from "../lib/quant/barrier";
import { usd, percent } from "../lib/display";

/** Chances de take, stop e saída no prazo, relação ganho/perda e expectativa. */
export default function TradeBox({
  t,
  cost = 0,
  start,
}: {
  t: Trade;
  cost?: number;
  start: number;
}) {
  const net = t.expected - cost * start;
  return (
    <div className="tradeBox">
      <div className="tradeBars" aria-hidden>
        <i className="take" style={{ flex: t.takeFirst }} />
        <i className="neither" style={{ flex: t.neither }} />
        <i className="stop" style={{ flex: t.stopFirst }} />
      </div>
      <dl>
        <dt>Take antes do stop</dt>
        <dd className="hit">{percent(t.takeFirst)}</dd>
        <dt>Stop antes do take</dt>
        <dd className="miss">{percent(t.stopFirst)}</dd>
        <dt>Nenhum até o prazo</dt>
        <dd>{percent(t.neither)}</dd>
        <dt>Sair no lucro (take ou prazo)</dt>
        <dd>{percent(t.profit)}</dd>
        <dt>Ganho · perda</dt>
        <dd>
          {usd(t.gain)} · {usd(t.loss)} (1 :{" "}
          {(1 / t.reward).toFixed(2).replace(".", ",")})
        </dd>
        <dt>Take mínimo para empatar</dt>
        <dd>{percent(t.breakeven)}</dd>
        <dt>Expectativa{cost ? " líquida" : ""}</dt>
        <dd className={net > 0 ? "hit" : "miss"}>
          {(net >= 0 ? "+" : "−") + usd(Math.abs(net)).replace("US$ ", "US$ ")}{" "}
          (
          {(net / t.loss >= 0 ? "+" : "") +
            (net / t.loss).toFixed(2).replace(".", ",")}{" "}
          R)
        </dd>
      </dl>
    </div>
  );
}
