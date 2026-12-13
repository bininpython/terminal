import { DateTime } from "luxon";
import { zone } from "./config";
import type { Entry } from "./types";
export const commands = [
  "ouro",
  "btc",
  "btcusd",
  "bitcoin",
  "histórico",
  "historico",
  "xauusd",
  "simular",
  "sniper",
  "auto",
  "acertos",
  "juros",
  "fatores",
  "previsao",
  "previsão",
  "agenda hoje",
  "agenda semana",
  "feed fed",
  "notícias",
  "noticias",
  "evento cpi",
  "evento pce",
  "ajuda",
  "limpar",
] as const;
export function parse(input: string) {
  const value = input.trim().toLowerCase().replace(/\s+/g, " ");
  return commands.find((c) => c === value);
}
export function suggest(input: string) {
  const value = input.trimStart().toLowerCase();
  const matches = commands.filter((c) => c.startsWith(value));
  return matches.length
    ? matches
    : commands
        .filter((c) => c.startsWith(value[0] || ""))
        .concat("ajuda")
        .slice(0, 3);
}
export type Filter = "Todos" | "Hoje" | "Semana";
export function period(items: Entry[], now: number, filter: Filter) {
  const day = DateTime.fromMillis(now, { zone }).startOf("day");
  const start = filter === "Semana" ? day.startOf("week") : day;
  const end =
    filter === "Todos"
      ? Infinity
      : start.plus({ days: filter === "Semana" ? 7 : 1 }).toMillis();
  return items.filter((e) => e.time >= +start && e.time < end);
}
export function status(e: Entry, now: number) {
  return e.agency === "Fed"
    ? "Publicado pela fonte"
    : e.time < now
      ? "Horário previsto passou"
      : "Previsto";
}
