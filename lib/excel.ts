import type { Row as RecordRow } from "../components/History";
import type { Row } from "write-excel-file/browser";
import { DateTime } from "luxon";

export async function allRecords(
  mode: string,
  read: (page: number) => Promise<{ count: number; items: RecordRow[] }>,
) {
  const rows: RecordRow[] = [];
  let expected = 0;
  for (let page = 0; ; page++) {
    const batch = await read(page);
    if (
      !Number.isSafeInteger(batch.count) ||
      !Array.isArray(batch.items) ||
      batch.items.some(
        (r) =>
          !["XAUUSD", "BTCUSD"].includes(r.asset) ||
          (mode !== "all" && r.mode !== mode),
      )
    )
      throw Error();
    if (!page && !batch.count) return [];
    if (!batch.items.length || (page > 0 && batch.count !== expected))
      throw Error();
    if (!page) expected = batch.count;
    rows.push(...batch.items);
    if (rows.length === expected) return rows;
    if (rows.length > expected) throw Error();
  }
}
const headers = [
  "Início (Brasília)",
  "Modo",
  "Alvo (USD)",
  "Chance de toque",
  "Resultado",
  "Prazo (min)",
  "Limite (Brasília)",
  "Primeiro toque (Brasília)",
  "Tempo até toque (aprox.)",
  "Inicial (USD)",
  "Observado (USD)",
  "Amostra (Brasília)",
  "Faixa mín. (USD)",
  "Faixa máx. (USD)",
  "Chance na faixa",
];
function date(t: string | number | null) {
  if (t == null) return null;
  const br = DateTime.fromMillis(typeof t === "string" ? Date.parse(t) : t, {
    zone: "America/Sao_Paulo",
  });
  if (!br.isValid) throw Error();
  return {
    value: br.toUTC(0, { keepLocalTime: true }).toMillis() / 86400000 + 25569,
    format: "dd/mm/yyyy hh:mm:ss",
  };
}
function num(n: number | null | undefined, format = "#,##0.00") {
  return n == null ? null : { value: n, format };
}
export function sheetRows(rows: RecordRow[]) {
  return (["XAUUSD", "BTCUSD"] as const).map((asset) => {
    const data: Row[] = [
      headers.map((value) => ({
        value,
        fontWeight: "bold" as const,
        textColor: "#FFFFFF",
        backgroundColor: "#263344",
      })),
    ];
    for (const r of rows) {
      if (r.asset !== asset) continue;
      const auto = r.mode === "auto";
      const hit = r.first_hit_at;
      const result = {
        pending: "Pendente",
        unknown: "Sem dados suficientes",
        hypothesis: "Hipótese",
        hit: auto
          ? "Fechou na faixa"
          : !hit
            ? "Alvo observado"
            : Date.parse(hit) < Date.parse(r.ends_at)
              ? "Alcançado antes do prazo"
              : "Alcançado no prazo",
        miss: auto
          ? "Fechou fora da faixa"
          : "Falha de previsão · prazo excedido",
      }[r.state];
      data.push([
        date(r.time),
        auto ? "Auto 30 min" : "Manual",
        num(r.goal),
        num(auto ? r.touch : r.probability, "0.0%"),
        {
          value: result,
          textColor:
            r.state === "hit"
              ? "#11634D"
              : r.state === "miss"
                ? "#A52323"
                : "#344458",
        },
        r.minutes,
        date(r.ends_at),
        date(hit),
        hit
          ? num(
              Math.round((Date.parse(hit) - r.time) / 1000) / 86400,
              "[h]:mm:ss",
            )
          : null,
        num(r.start),
        num(r.observed_price),
        date(r.observed_at),
        auto ? num(r.low) : null,
        auto ? num(r.high) : null,
        auto ? num(r.probability, "0.0%") : null,
      ]);
    }
    return {
      sheet: asset === "BTCUSD" ? "Bitcoin - BTCUSD" : "Ouro - XAUUSD",
      data,
      autoFilter:
        data.length > 1
          ? {
              from: { row: 1, column: 1 },
              to: { row: data.length, column: headers.length },
            }
          : false,
      stickyRowsCount: 1,
      columns: [25, 17, 18, 22, 40, 17, 25, 30, 30, 18, 22, 25, 22, 22, 22].map(
        (width) => ({ width }),
      ),
    };
  });
}
