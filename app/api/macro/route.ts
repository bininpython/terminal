import { reports } from "../../../lib/data";
export const dynamic = "force-dynamic";
export async function GET() {
  return Response.json(await reports(), {
    headers: { "Cache-Control": "public, max-age=0, s-maxage=60" },
  });
}
