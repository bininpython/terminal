import { ohlc } from "./btc";
import { FRAMES, resample, type Frame } from "./quant/sniper";
import type { Asset } from "./quant/model";
import type { Candle } from "./quant/vol";

/** Velas do tempo gráfico: Coinbase para BTC; ouro a partir das amostras do Supabase. */
export async function candles(
  asset: Asset,
  frame: Frame,
  oneMinute: { time: number; close: number; high: number; low: number }[],
): Promise<Candle[]> {
  const seconds = FRAMES[frame];
  if (asset === "BTCUSD") {
    try {
      if (frame === "4h") return resample(await ohlc(3600), 14400, 4);
      return await ohlc(seconds as 60 | 300 | 900 | 3600);
    } catch {
      /* cai para as velas do Supabase */
    }
  }
  if (seconds > 900) return [];
  const minute: Candle[] = oneMinute.map((b, i) => ({
    time: b.time,
    open: i ? oneMinute[i - 1].close : b.close,
    close: b.close,
    high: Math.max(b.high, i ? oneMinute[i - 1].close : b.close),
    low: Math.min(b.low, i ? oneMinute[i - 1].close : b.close),
  }));
  return seconds === 60
    ? minute
    : resample(minute, seconds, Math.ceil((seconds / 60) * 0.6));
}
