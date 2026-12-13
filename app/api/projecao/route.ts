import { archive, draft, viewer } from "../../../lib/archive";
import { horizon, type RequestMode } from "../../../lib/forecast";
import {
  distribution,
  MODEL_VERSION,
  type Asset,
} from "../../../lib/quant/model";
import { trade } from "../../../lib/quant/barrier";
import { inputsOf, loadContext, runModel } from "../../../lib/engine";
import { readJson, valid } from "../../../lib/request";
export const dynamic = "force-dynamic";
function error(message: string, status = 400) {
  return Response.json({ error: message }, { status });
}
export async function POST(request: Request) {
  if (
    !request.headers.get("content-type")?.startsWith("application/json") ||
    request.headers.get("sec-fetch-site") === "cross-site"
  )
    return error("Pedido inválido");
  const input = await readJson(request);
  if (!input || typeof input !== "object") return error("Dados inválidos");
  const mode: RequestMode = input.mode;
  let minutes: number;
  try {
    minutes = horizon(mode, input.n, input.unit);
  } catch {
    return error("Use um prazo inteiro entre 1 minuto e 365 dias.");
  }
  const auto = mode === "auto";
  const asset: Asset = input.asset ?? "XAUUSD";
  if (!["XAUUSD", "BTCUSD"].includes(asset)) return error("Ativo inválido");
  if (!auto && !valid(input.target)) return error("Informe um alvo positivo.");
  const stop: number | null =
    !auto && input.stop != null && input.stop !== "" ? input.stop : null;
  if (stop !== null && !valid(stop)) return error("Informe um stop positivo.");
  const ctx = await loadContext(asset);
  if (!ctx) return error("Cotação indisponível. Tente novamente.", 503);
  const start = ctx.quote.price;
  if (!auto && Math.abs(input.target - start) < 0.000001)
    return error("O alvo precisa ser diferente do preço inicial.");
  if (stop !== null && (stop - start) * (input.target - start) >= 0)
    return error(
      "O stop precisa ficar do lado oposto do take em relação ao preço atual (" +
        start.toFixed(2) +
        ").",
    );
  const { m, active, reason, session, factors } = runModel(ctx, minutes);
  if (!m)
    return error(
      "Histórico recente insuficiente para estimar a volatilidade.",
      503,
    );
  const target: number | null = auto ? null : input.target;
  const out = {
    ...distribution(start, target, m.sigma, m.m, m.nu),
    trade:
      stop !== null && target !== null
        ? trade(start, target, stop, m.sigma, m.m)
        : null,
  };
  const result = {
    version: MODEL_VERSION,
    asset,
    mode,
    time: ctx.time,
    minutes,
    start,
    target,
    stop,
    quote: ctx.quote,
    reason,
    session,
    hypothetical: !!reason,
    active,
    model: m,
    sigma: m.sigma,
    drift: m.drift,
    out,
    history: m.direct ? ctx.source : "diário",
  };
  const inputs = inputsOf(ctx, factors);
  const id = await viewer();
  const saved = auto && (await archive(inputs, result, id));
  const draftId = auto ? null : await draft(inputs, result, id);
  return Response.json(
    { ...result, saved, draftId },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
