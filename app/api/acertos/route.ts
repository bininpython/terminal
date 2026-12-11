import { scoreboard } from "../../../lib/archive";
export const dynamic = "force-dynamic";
export async function GET() {
  const rows = await scoreboard();
  return Array.isArray(rows)
    ? Response.json(rows, {
        headers: { "Cache-Control": "public, max-age=0, s-maxage=10" },
      })
    : Response.json({ error: "Sem conexão com o histórico" }, { status: 503 });
}
