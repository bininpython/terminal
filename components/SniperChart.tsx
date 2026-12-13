import { useEffect, useRef } from "react";
import type { IChartApi, IPriceLine, ISeriesApi } from "lightweight-charts";

type Props = {
  candles: [number, number, number, number, number][];
  entry: number;
  take: number | null;
  stop: number | null;
  /** Fim do prazo (ms), marcado por um segmento pontilhado. */
  until: number;
  /** Preço ao vivo (linha "Agora"). */
  live?: number | null;
  tall?: boolean;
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
  live,
  tall,
}: Props) {
  const host = useRef<HTMLDivElement>(null);
  const series = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const liveLine = useRef<IPriceLine | null>(null);
  const livePrice = useRef<number | null | undefined>(live);
  livePrice.current = live;
  useEffect(() => {
    const el = host.current;
    if (!el || !candles.length) return;
    let disposed = false;
    let chart: IChartApi | null = null;
    import("lightweight-charts").then(
      ({ createChart, CandlestickSeries, LineSeries, LineStyle }) => {
        if (disposed) return;
        chart = createChart(el, {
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
            // Marcas do eixo em horário de Brasília.
            tickMarkFormatter: (t: number) =>
              new Intl.DateTimeFormat("pt-BR", {
                timeZone: "America/Sao_Paulo",
                hour: "2-digit",
                minute: "2-digit",
              }).format(t * 1000),
          },
          localization: {
            locale: "pt-BR",
            timeFormatter: (t: number) =>
              new Intl.DateTimeFormat("pt-BR", {
                timeZone: "America/Sao_Paulo",
                day: "2-digit",
                hour: "2-digit",
                minute: "2-digit",
              }).format(t * 1000),
          },
        });
        const s = chart.addSeries(CandlestickSeries, {
          upColor: "#70ceb1",
          downColor: "#e0656b",
          borderVisible: false,
          wickUpColor: "#70ceb1",
          wickDownColor: "#e0656b",
        });
        series.current = s;
        // A vela é exibida pelo início (o servidor envia o fechamento).
        const step = candles.length > 1 ? candles[1][0] - candles[0][0] : 60000;
        s.setData(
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
          s.createPriceLine({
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
            { time: ((last - step) / 1000) as never, value: entry },
            { time: (until / 1000) as never, value: entry },
          ]);
        }
        chart.timeScale().fitContent();
        if (livePrice.current)
          liveLine.current = s.createPriceLine({
            price: livePrice.current,
            color: "#e7eaf0",
            lineWidth: 1,
            lineStyle: LineStyle.Dotted,
            axisLabelVisible: true,
            title: "Agora",
          });
      },
    );
    return () => {
      disposed = true;
      series.current = null;
      liveLine.current = null;
      chart?.remove();
    };
  }, [candles, entry, take, stop, until]);
  // Atualiza só a linha do preço ao vivo, sem recriar o gráfico.
  useEffect(() => {
    const s = series.current;
    if (!s || !live) return;
    if (liveLine.current) liveLine.current.applyOptions({ price: live });
    else
      liveLine.current = s.createPriceLine({
        price: live,
        color: "#e7eaf0",
        lineWidth: 1,
        lineStyle: 1,
        axisLabelVisible: true,
        title: "Agora",
      });
  }, [live]);
  return (
    <div
      className={"sniperChart" + (tall ? " tall" : "")}
      ref={host}
      aria-label="Gráfico com entrada, take e stop"
    />
  );
}
