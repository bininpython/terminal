export type Point = { date: string; value: number };
export function align(
  gold: { data: string; cena: number }[],
  fx: { code: string; rates: { effectiveDate: string; mid: number }[] },
) {
  if (!Array.isArray(gold) || fx.code !== "USD" || !Array.isArray(fx.rates))
    throw Error("Série inválida");
  const rate = new Map(fx.rates.map((r) => [r.effectiveDate, r.mid]));
  const values = new Map<string, number>();
  for (const { data, cena } of gold) {
    const mid = rate.get(data);
    if (
      /^\d{4}-\d{2}-\d{2}$/.test(data) &&
      Number.isFinite(Date.parse(data)) &&
      Number.isFinite(cena) &&
      cena > 0 &&
      mid &&
      Number.isFinite(mid) &&
      mid > 0
    )
      values.set(data, cena / mid);
  }
  return [...values]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, value]) => ({ date, value }));
}
export function frequencies(points: Point[], size: number, after: number) {
  const moves = points
    .slice(1)
    .map((p, i) => Math.sign(p.value - points[i].value));
  const sample = moves
    .map((move, i) => ({ move, previous: moves[i - 1] }))
    .slice(-size)
    .filter((x) => !after || x.previous === after);
  const count = (n: number) => sample.filter((x) => x.move === n).length;
  return {
    total: sample.length,
    up: count(1),
    down: count(-1),
    flat: count(0),
  };
}
