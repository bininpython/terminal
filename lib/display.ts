export type Asset = "XAUUSD" | "BTCUSD";
export type Panel = "manual" | "auto" | "log" | "sniper";
export const usd = (v: number) =>
  "US$ " +
  v.toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
export const percent = (v: number) =>
  v < 0.001
    ? "< 0,1%"
    : v > 0.999
      ? "> 99,9%"
      : (100 * v).toFixed(1).replace(".", ",") + "%";
export const stamp = (t: number | string) =>
  new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(t));
export function numberInput(input: string) {
  const value = input.trim();
  if (/^\d+(\.\d{1,2})?$/.test(value)) return Number(value);
  if (!/^(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d{1,2})?$/.test(value)) return NaN;
  return Number(value.replaceAll(".", "").replace(",", "."));
}
