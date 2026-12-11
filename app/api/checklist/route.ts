import { confirmDraft, viewer } from "../../../lib/archive";
export async function POST(request: Request) {
  if (
    !request.headers.get("content-type")?.startsWith("application/json") ||
    Number(request.headers.get("content-length")) > 128 ||
    request.headers.get("sec-fetch-site") === "cross-site"
  )
    return Response.json({}, { status: 400 });
  const id = (await request.json().catch(() => null))?.draftId;
  if (
    typeof id !== "string" ||
    !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id)
  )
    return Response.json({}, { status: 400 });
  const saved = await confirmDraft(id, await viewer());
  return Response.json(
    { saved: saved === true },
    {
      status: saved === true ? 200 : saved === false ? 410 : 503,
      headers: { "Cache-Control": "private,no-store" },
    },
  );
}
