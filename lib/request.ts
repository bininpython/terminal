/** Lê JSON com limite real de bytes (o cabeçalho Content-Length pode faltar). */
export async function readJson(request: Request, limit = 512) {
  const reader = request.body?.getReader();
  if (!reader) return null;
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    return null;
  }
}
export function valid(x: unknown): x is number {
  return (
    typeof x === "number" && Number.isFinite(x) && x >= 0.01 && x <= 1000000
  );
}
