import { useEffect, useRef } from "react";
import type { IChartApi, ISeriesApi } from "lightweight-charts";

type Candles = [number, number, number, number, number][];
type Props = {
  candles: Candles;
  entry: number;
  take: number | null;
  stop: number | null;
  /** Fim do prazo (ms), marcado por um segmento pontilhado. */
  until: number;
  /** Preço ao vivo: move a vela atual. */
  live?: number | null;
  tall?: boolean;
};
type Bar = {
  time: number;
  open: number;
  high: number;
  low: number;
  step: number;
};
const stepOf = (c: Candles) => (c.length > 1 ? c[1][0] - c[0][0] : 60000);
const brt = (t: number, withDay = false) =>
  new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    ...(withDay ? { day: "2-digit" } : {}),
    hour: "2-digit",
    minute: "2-digit",
  }).format(t * 1000);

/**
 * Gráfico próprio (Lightweight Charts, Apache-2.0) com as velas do tempo
 * gráfico e as linhas de entrada, take e stop projetadas pelo Sniper.
 * As velas chegam pela prop `candles` (atualizada periodicamente) e o preço
 * ao vivo move a vela em formação.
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
  const bar = useRef<Bar | null>(null);
  const dataRef = useRef<Candles>(candles);
  const liveRef = useRef<number | null | undefined>(null);
  // Cria o gráfico e as linhas da operação.
  useEffect(() => {
    const el = host.current;
    if (!el) return;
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
            tickMarkFormatter: (t: number) => brt(t),
          },
          localization: {
            locale: "pt-BR",
            timeFormatter: (t: number) => brt(t, true),
          },
        });
        const s = chart.addSeries(CandlestickSeries, {
          upColor: "#70ceb1",
          downColor: "#e0656b",
          borderVisible: false,
          wickUpColor: "#70ceb1",
          wickDownColor: "#e0656b",
          title: "Agora",
        });
        series.current = s;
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
        load(s, bar, dataRef.current, liveRef.current);
        // Prazo: segmento pontilhado no preço de entrada até o vencimento.
        const data = dataRef.current;
        if (data.length) {
          const last = data.at(-1)![0] - stepOf(data);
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
        }
        chart.timeScale().fitContent();
      },
    );
    return () => {
      disposed = true;
      series.current = null;
      bar.current = null;
      chart?.remove();
    };
  }, [entry, take, stop, until]);
  // Velas novas: troca os dados sem recriar o gráfico.
  useEffect(() => {
    dataRef.current = candles;
    load(series.current, bar, candles, liveRef.current);
  }, [candles]);
  // Preço ao vivo: move a vela em formação.
  useEffect(() => {
    liveRef.current = live;
    if (live) applyLive(series.current, bar.current, live);
  }, [live]);
  return (
    <div
      className={"sniperChart" + (tall ? " tall" : "")}
      ref={host}
      aria-label="Gráfico com entrada, take e stop"
    />
  );
}

/** Carrega as velas (exibidas pelo horário de abertura) e reaplica o preço atual. */
function load(
  s: ISeriesApi<"Candlestick"> | null,
  bar: { current: Bar | null },
  data: Candles,
  live: number | null | undefined,
) {
  if (!s || !data.length) return;
  const step = stepOf(data);
  s.setData(
    data.map(([t, open, high, low, close]) => ({
      time: ((t - step) / 1000) as never,
      open,
      high,
      low,
      close,
    })),
  );
  const [t, open, high, low] = data.at(-1)!;
  bar.current = { time: t - step, open, high, low, step };
  if (live) applyLive(s, bar.current, live);
}

function applyLive(
  s: ISeriesApi<"Candlestick"> | null,
  b: Bar | null,
  live: number,
) {
  if (!s || !b) return;
  // Passou o fim da vela: abre a próxima a partir do preço atual.
  while (Date.now() >= b.time + b.step && b.step > 0) {
    b.time += b.step;
    b.open = b.high = b.low = live;
  }
  b.high = Math.max(b.high, live);
  b.low = Math.min(b.low, live);
  s.update({
    time: (b.time / 1000) as never,
    open: b.open,
    high: b.high,
    low: b.low,
    close: live,
  });
}
