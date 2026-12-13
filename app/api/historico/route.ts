import { cookies } from "next/headers";
import { logPage, viewer } from "../../../lib/archive";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const symbol = params.get("asset") || "all",
    kind = params.get("mode") || "all",
    pg = Number(params.get("page") || 0);
  if (
    !["BTCUSD", "XAUUSD", "all"].includes(symbol) ||
    !["auto", "manual", "sniper", "all"].includes(kind) ||
    !Number.isInteger(pg) ||
    pg < 0 ||
    pg > 100000
  )
    return Response.json({}, { status: 400 });
  if ((kind === "manual" || kind === "sniper") && !(await cookies()).has("aurum_id"))
    return Response.json(
      { count: 0, items: [], stats: [] },
      { headers: { "Cache-Control": "private,no-store" } },
    );
  const result = await logPage(await viewer(), symbol, kind, pg);
  return Response.json(result || { error: "Histórico indisponível" }, {
    status: result ? 200 : 503,
    headers: { "Cache-Control": "private,no-store" },
  });
}
