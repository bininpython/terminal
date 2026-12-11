export const dynamic = "force-dynamic";
export function GET() {
  return Response.json(
    { utc: Date.now() },
    { headers: { "Cache-Control": "private, no-store, max-age=0" } },
  );
}
