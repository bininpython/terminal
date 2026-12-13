import { memo, useEffect, useRef, useState, type ReactNode } from "react";
import { ExternalLink, ChartCandlestick } from "lucide-react";
import { chart, zone } from "../lib/config";

import type { Asset, Panel } from "../lib/display";
export default memo(function Chart({
  show,
  asset,
  choose,
  overlay,
}: {
  show: (v: Panel) => void;
  asset: Asset;
  choose: (a: Asset) => void;
  /** Operação Sniper ativa: substitui a visão da TradingView. */
  overlay?: ReactNode;
}) {
  const btc = asset === "BTCUSD";
  const symbol = btc ? "COINBASE:BTCUSD" : chart.symbol;
  const host = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const root = host.current!;
    const box = document.createElement("div");
    box.className = "tradingview-widget-container__widget";
    const script = document.createElement("script");
    script.src = chart.script;
    script.async = true;
    script.textContent = JSON.stringify({
      autosize: true,
      symbol,
      interval: chart.interval,
      timezone: zone,
      theme: "dark",
      style: "1",
      locale: "br",
      allow_symbol_change: false,
      hide_side_toolbar: true,
      backgroundColor: "#101318",
      gridColor: "rgba(119,130,150,.09)",
    });
    script.onerror = () => setFailed(true);
    root.replaceChildren(box, script);
    const timer = setTimeout(() => {
      if (!root.querySelector("iframe")) setFailed(true);
    }, 15000);
    return () => {
      clearTimeout(timer);
      root.replaceChildren();
    };
  }, [symbol]);
  return (
    <>
      <h2>
        <ChartCandlestick />
        <select
          className="instrument"
          aria-label="Ativo"
          value={asset}
          onChange={(e) => choose(e.target.value as Asset)}
        >
          <option>XAUUSD</option>
          <option>BTCUSD</option>
        </select>
        <button className="openForecast" onClick={() => show("manual")}>
          Manual
        </button>
        <button className="autoForecast" onClick={() => show("auto")}>
          Auto · 30 min
        </button>
        <button className="sniperButton" onClick={() => show("sniper")}>
          Sniper
        </button>
        <button className="book" onClick={() => show("log")}>
          Histórico
        </button>
      </h2>
      {failed && !overlay ? (
        <div className="empty">
          Não foi possível carregar o gráfico.{" "}
          <a
            href={
              btc
                ? "https://www.tradingview.com/chart/?symbol=COINBASE%3ABTCUSD&interval=15"
                : chart.url
            }
            target="_blank"
            rel="noreferrer"
          >
            Abrir na TradingView ↗
          </a>
        </div>
      ) : (
        <div
          className="tradingview-widget-container"
          ref={host}
          style={overlay ? { display: "none" } : undefined}
        />
      )}
      {overlay}
      <div className="credit">
        <a
          href={
            btc
              ? "https://www.tradingview.com/chart/?symbol=COINBASE%3ABTCUSD&interval=15"
              : chart.url
          }
          target="_blank"
          rel="noreferrer"
        >
          {btc ? "Coinbase" : "OANDA"} · TradingView <ExternalLink />
        </a>
        <span>Latência não verificada</span>
      </div>
    </>
  );
});
