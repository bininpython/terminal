import { fomc } from "./events";

/** Fator macro coletado pelo Supabase (cron horário). */
export type Factor = {
  value: number;
  /** Data de referência da fonte (ms). */
  time: number;
  /** Percentil do valor atual nos últimos ~252 registros, de 0 a 1. */
  pct?: number | null;
};
export type Factors = Partial<
  Record<
    | "EFFR"
    | "SOFR"
    | "FF_LO"
    | "FF_HI"
    | "UST3M"
    | "UST2Y"
    | "UST10Y"
    | "TIPS10Y"
    | "VIX"
    | "GVZ"
    | "DVOL",
    Factor
  >
>;
const DAY = 86400000;
/** Aceita um fator se a data de referência tiver até `days` dias. */
export function fresh(f: Factor | undefined, now: number, days = 7) {
  return f && Number.isFinite(f.value) && now - f.time <= days * DAY
    ? f
    : undefined;
}

/**
 * Custo de carregamento anual (custo de oportunidade do dinheiro):
 * SOFR, depois EFFR, depois T-bill de 3 meses. Sem fonte, zero.
 * Para o ouro supõe-se taxa de aluguel (lease) zero.
 */
export function carry(f: Factors, now: number) {
  for (const name of ["SOFR", "EFFR", "UST3M"] as const) {
    const x = fresh(f[name], now);
    if (x) return { rate: x.value / 100, source: name };
  }
  return { rate: 0, source: "nenhuma" as const };
}

export type Macro = {
  fedLow?: number;
  fedHigh?: number;
  effr?: number;
  sofr?: number;
  bill3m?: number;
  y2?: number;
  y10?: number;
  real10?: number;
  breakeven10?: number;
  curve2s10s?: number;
  vix?: Factor;
  gvz?: Factor;
  dvol?: Factor;
  nextFomc?: number;
};
/** Resumo para a interface. Valores em % ao ano (taxas) ou pontos (índices). */
export function macro(f: Factors, now: number): Macro {
  const v = (n: keyof Factors, days = 10) => fresh(f[n], now, days)?.value;
  const y2 = v("UST2Y"),
    y10 = v("UST10Y"),
    real10 = v("TIPS10Y");
  return {
    fedLow: v("FF_LO"),
    fedHigh: v("FF_HI"),
    effr: v("EFFR"),
    sofr: v("SOFR"),
    bill3m: v("UST3M"),
    y2,
    y10,
    real10,
    breakeven10:
      y10 !== undefined && real10 !== undefined ? y10 - real10 : undefined,
    curve2s10s: y2 !== undefined && y10 !== undefined ? y10 - y2 : undefined,
    vix: fresh(f.VIX, now),
    gvz: fresh(f.GVZ, now),
    dvol: fresh(f.DVOL, now, 3),
    nextFomc: fomc.find((t) => t > now),
  };
}
