import { GET as market } from "../cotacao/route";
import { GET as daily } from "../ouro/route";
import { reports } from "../../../lib/data";
import { history, archive } from "../../../lib/archive";
import {
  estimate,
  horizon,
  hour,
  simulate,
  tradingHours,
  warning,
  type Quote,
  type RequestMode,
} from "../../../lib/forecast";
import type { Point } from "../../../lib/gold";
export const dynamic = "force-dynamic";
function error(message: string, status = 400) {
  return Response.json({ error: message }, { status });
}
function valid(x: unknown): x is number {
  return (
    typeof x === "number" && Number.isFinite(x) && x >= 0.01 && x <= 1000000
  );
}
export async function POST(request: Request) {
  if (
    !request.headers.get("content-type")?.startsWith("application/json") ||
    Number(request.headers.get("content-length")) > 512 ||
    request.headers.get("sec-fetch-site") === "cross-site"
  )
    return error("Pedido inválido");
  const body = await request.json().catch(() => null);
  if (!body) return error("Dados inválidos");
  const mode: RequestMode = body.mode;
  let minutes: number;
  try {
    minutes = horizon(mode, body.n, body.unit);
  } catch {
    return error("Use um prazo inteiro entre 1 minuto e 365 dias.");
  }
  const auto = mode === "auto";
  const manual = !auto && body.start != null;
  if (manual && !valid(body.start)) return error("Preço inicial inválido.");
  if (!auto && !valid(body.target)) return error("Informe um alvo positivo.");
  const [raw, nbp, data, stored] = await Promise.all([
    market().then((r) => r.json()),
    daily().then((r) => r.json()),
    reports(),
    history(),
  ]);
  const time = Date.now();
  const q: Quote | undefined = raw.current;
  if (!manual && !q)
    return error(
      "Gold API indisponível. Use o modo manual com preço inicial.",
      503,
    );
  const start: number = manual ? body.start : q!.price;
  if (!auto && Math.abs(body.target - start) < 0.000001)
    return error("O alvo precisa ser diferente do preço inicial.");
  const active = tradingHours(time, minutes);
  const reason = !q
    ? "Sem referência externa"
    : raw.stale
      ? "Cotação desatualizada"
      : warning(q, time, minutes);
  const points: Point[] = nbp.points || [];
  const stale =
    nbp.stale ||
    !points.length ||
    time - Date.parse(points.at(-1)!.date) > 7 * 24 * hour;
  const ticks: Quote[] = reason
    ? []
    : stored.length >= 37 && stored.at(-1)!.time >= time - 390000
      ? stored
      : raw.history || [];
  const model = estimate(stale ? [] : points, ticks, data, time, minutes);
  if (!model)
    return error(
      "Histórico recente insuficiente para estimar a volatilidade.",
      503,
    );
  const hours = active || minutes / 60;
  const sigma = model.sigma * Math.sqrt(hours);
  const drift = auto ? model.drift * hours : 0;
  const target: number = auto ? start * 1.001 : body.target;
  const out = simulate(start, target, sigma, drift);
  const result = {
    version: 2,
    mode,
    time,
    minutes,
    start,
    target: auto ? null : target,
    quote: q || null,
    reason,
    hypothetical: !!reason || manual || !active,
    active,
    model,
    sigma,
    drift,
    out,
    history: !ticks.length ? "diário" : ticks === stored ? "Supabase" : "cache",
  };
  const saved = await archive({ data, points, ticks, stale: !!stale }, result);
  return Response.json(
    { ...result, saved },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
