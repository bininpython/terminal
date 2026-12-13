import { useEffect, useRef } from "react";

type Props = {
  candles: [number, number, number, number, number][];
  entry: number;
  take: number | null;
  stop: number | null;
  /** Fim do prazo (ms), marcado como linha vertical tracejada. */
  until: number;
};
/**
 * Gráfico próprio (Lightweight Charts, Apache-2.0) com as velas do tempo
 * gráfico e as linhas de entrada, take e stop projetadas pelo Sniper.
 */
export default function SniperChart({
  candles,
  entry,
  take,
  stop,
  until,
}: Props) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = host.current;
    if (!el || !candles.length) return;
    let disposed = false;
    let cleanup = () => {};
    import("lightweight-charts").then(
      ({ createChart, CandlestickSeries, LineSeries, LineStyle }) => {
        if (disposed) return;
        const chart = createChart(el, {
          autoSize: true,
          layout: {
            background: { color: "#101318" },
            textColor: "#a1aab6",
            fontFamily: "Consolas, monospace",
          },
          grid: {
            vertLines: { color: "rgba(119,130,150,.09)" },
            horzLines: { color: "rgba(119,130,150,.09)" },
          },
          timeScale: {
            timeVisible: true,
            secondsVisible: false,
            rightOffset: 18,
          },
          localization: {
            locale: "pt-BR",
            timeFormatter: (t: number) =>
              new Intl.DateTimeFormat("pt-BR", {
                timeZone: "America/Sao_Paulo",
                hour: "2-digit",
                minute: "2-digit",
              }).format(t * 1000),
          },
        });
        const series = chart.addSeries(CandlestickSeries, {
          upColor: "#70ceb1",
          downColor: "#e0656b",
          borderVisible: false,
          wickUpColor: "#70ceb1",
          wickDownColor: "#e0656b",
        });
        // A vela é exibida pelo início (o servidor envia o fechamento).
        const step = candles.length > 1 ? candles[1][0] - candles[0][0] : 60000;
        series.setData(
          candles.map(([t, open, high, low, close]) => ({
            time: ((t - step) / 1000) as never,
            open,
            high,
            low,
            close,
          })),
        );
        const line = (
          price: number,
          color: string,
          title: string,
          style = LineStyle.Solid,
        ) =>
          series.createPriceLine({
            price,
            color,
            lineWidth: 2,
            lineStyle: style,
            axisLabelVisible: true,
            title,
          });
        line(entry, "#f4bd5a", "Entrada", LineStyle.Dashed);
        if (take !== null) line(take, "#70ceb1", "Take");
        if (stop !== null) line(stop, "#e0656b", "Stop");
        // Prazo: segmento horizontal até o vencimento no preço de entrada.
        const last = candles.at(-1)![0];
        if (until > last) {
          const horizon = chart.addSeries(LineSeries, {
            color: "rgba(244,189,90,.5)",
            lineWidth: 1,
            lineStyle: LineStyle.Dotted,
            priceLineVisible: false,
            lastValueVisible: false,
          });
          horizon.setData([
            { time: (last / 1000) as never, value: entry },
            { time: (until / 1000) as never, value: entry },
          ]);
        }
        chart.timeScale().fitContent();
        cleanup = () => chart.remove();
      },
    );
    return () => {
      disposed = true;
      cleanup();
    };
  }, [candles, entry, take, stop, until]);
  return (
    <div
      className="sniperChart"
      ref={host}
      aria-label="Gráfico com entrada, take e stop"
    />
  );
}
