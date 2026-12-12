import { DateTime } from "luxon";
import type { Entry, Reports } from "../types";
import type { DailyReturn } from "./vol";

/**
 * Decisões do FOMC (segundo dia da reunião, 14h de Nova York).
 * Fonte: federalreserve.gov, calendário revisado de 12/11/2026.
 * A reunião de 26–27/10/2027 é só de estratégia e não tem decisão.
 */
export const fomc = [
  "2027-01-27",
  "2027-03-17",
  "2027-04-28",
  "2027-06-09",
  "2027-07-28",
  "2027-09-15",
  "2027-11-17",
  "2028-01-26",
].map((d) =>
  DateTime.fromISO(d + "T14:00", { zone: "America/New_York" }).toMillis(),
);

export type Kind = "FOMC" | "CPI" | "Emprego" | "PCE" | "PPI" | "PIB";
/**
 * Desvio padrão a priori do log-retorno no dia do evento, além da difusão
 * normal. São pontos de partida conservadores, atualizados pelos dados.
 */
export const priors: Record<"XAUUSD" | "BTCUSD", Record<Kind, number>> = {
  XAUUSD: {
    FOMC: 0.007,
    CPI: 0.006,
    Emprego: 0.007,
    PCE: 0.003,
    PPI: 0.003,
    PIB: 0.003,
  },
  BTCUSD: {
    FOMC: 0.012,
    CPI: 0.01,
    Emprego: 0.008,
    PCE: 0.005,
    PPI: 0.005,
    PIB: 0.004,
  },
};
/** Peso da priori, em número de eventos equivalentes. */
const PRIOR_WEIGHT = 6;

export function kindOf(e: Entry): Kind | null {
  if (e.agency === "Fed")
    return /FOMC statement|federal open market committee statement/i.test(
      e.title,
    )
      ? "FOMC"
      : null;
  return (
    (["CPI", "Emprego", "PCE", "PPI", "PIB"] as const).find(
      (k) => k === e.tag,
    ) ?? null
  );
}

export type Shock = {
  time: number;
  kind: Kind;
  title: string;
  sd: number;
  n: number;
};

/**
 * Variância de salto por tipo de evento. Para cada retorno diário que contém
 * eventos do tipo, mede o excesso r² − difusão·horas e combina com a priori:
 * v = (Σ excesso + k·priori²) / (n + k).
 */
export function jumpVariances(
  asset: "XAUUSD" | "BTCUSD",
  returns: DailyReturn[],
  past: { time: number; kind: Kind }[],
  hourVar: number | null,
) {
  const out = {} as Record<Kind, { sd: number; n: number }>;
  for (const kind of Object.keys(priors[asset]) as Kind[]) {
    const prior = priors[asset][kind];
    let sum = 0,
      n = 0;
    if (hourVar)
      for (const x of returns) {
        if (
          !past.some(
            (e) => e.kind === kind && e.time > x.from && e.time <= x.to,
          )
        )
          continue;
        sum += x.r * x.r - hourVar * x.hours;
        n++;
      }
    const v = (sum + PRIOR_WEIGHT * prior * prior) / (n + PRIOR_WEIGHT);
    out[kind] = { sd: Math.sqrt(Math.max(v, 0.25 * prior * prior)), n };
  }
  return out;
}

/** Eventos já ocorridos nas fontes válidas, usados para calibrar os saltos. */
export function pastEvents(data: Reports | null, now: number) {
  const list: { time: number; kind: Kind }[] = [];
  for (const report of Object.values(data || {}))
    if (report.state !== "offline")
      for (const e of report.items) {
        const kind = kindOf(e);
        if (kind && e.time < now) list.push({ time: e.time, kind });
      }
  return list;
}

/** Eventos agendados dentro do horizonte. */
export function upcoming(
  data: Reports | null,
  now: number,
  end: number,
  jumps: Record<Kind, { sd: number; n: number }>,
): Shock[] {
  const seen = new Set<string>();
  const out: Shock[] = [];
  const add = (time: number, kind: Kind, title: string) => {
    const key =
      kind + ":" + DateTime.fromMillis(time, { zone: "UTC" }).toISODate();
    if (time <= now || time > end || seen.has(key)) return;
    seen.add(key);
    out.push({ time, kind, title, sd: jumps[kind].sd, n: jumps[kind].n });
  };
  for (const t of fomc) add(t, "FOMC", "Decisão do FOMC");
  for (const a of ["BLS", "BEA"] as const)
    if (data?.[a] && data[a].state !== "offline")
      for (const e of data[a].items) {
        const kind = kindOf(e);
        if (kind) add(e.time, kind, e.title);
      }
  return out.sort((a, b) => a.time - b.time);
}
