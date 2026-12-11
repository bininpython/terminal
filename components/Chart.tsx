import { memo, useEffect, useRef, useState } from "react";
import { ExternalLink, ChartCandlestick } from "lucide-react";
import { chart, zone } from "../lib/config";

export default memo(function Chart({
  show,
}: {
  show: (v: "manual" | "auto") => void;
}) {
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
      symbol: chart.symbol,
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
  }, []);
  return (
    <>
      <h2>
        <ChartCandlestick /> Ouro <small>/ Dólar americano</small>
        <b className="tag">M15</b>
        <button className="openForecast" onClick={() => show("manual")}>
          Manual
        </button>
        <button className="autoForecast" onClick={() => show("auto")}>
          Auto · 30 min
        </button>
      </h2>
      {failed ? (
        <div className="empty">
          Não foi possível carregar o gráfico.{" "}
          <a href={chart.url} target="_blank" rel="noreferrer">
            Abrir na TradingView ↗
          </a>
        </div>
      ) : (
        <div className="tradingview-widget-container" ref={host} />
      )}
      <div className="credit">
        <a href={chart.url} target="_blank" rel="noreferrer">
          OANDA · TradingView <ExternalLink />
        </a>
        <span>Latência não verificada</span>
      </div>
    </>
  );
});
