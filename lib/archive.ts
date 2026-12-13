import { getVercelOidcToken } from "@vercel/oidc";
import { cookies } from "next/headers";
import { createHash, randomBytes } from "node:crypto";
const endpoint =
  "https://gxmnvcnsegbysfqzwdgv.supabase.co/functions/v1/terminal-history";
async function invoke(body: unknown) {
  if (process.env.VERCEL_ENV !== "production") return null;
  const token = await getVercelOidcToken();
  const res = await fetch(endpoint, {
    method: "POST",
    cache: "no-store",
    redirect: "error",
    headers: {
      authorization: "Bearer " + token,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(7000),
  });
  if (!res.ok) {
    console.warn("Terminal history", res.status);
    return null;
  }
  return res.json();
}
export type Market = {
  bars: [number, number, number, number][];
  range: boolean;
  factors: Record<string, { value: number; time: number; pct: number | null }>;
  profile: { hour: number; v: number; n: number }[];
  days: number;
};
/** Velas de 1 min (26 h), fatores macro e perfil intradiário do Supabase. */
export async function market(
  symbol: "XAUUSD" | "BTCUSD",
): Promise<Market | null> {
  const r = await invoke({ action: "market", symbol }).catch(() => null);
  return r && Array.isArray(r.bars) && r.factors ? (r as Market) : null;
}
export async function archive(
  inputs: unknown,
  result: unknown,
  viewer: string,
) {
  const r = await invoke({ action: "save", inputs, result, viewer }).catch(
    () => null,
  );
  return r?.saved === true;
}
export async function draft(inputs: unknown, result: unknown, viewer: string) {
  const r = await invoke({ action: "draft", inputs, result, viewer }).catch(
    () => null,
  );
  return r?.draftId ?? null;
}
export async function confirmDraft(draftId: string, viewer: string) {
  const r = await invoke({ action: "confirm", draftId, viewer }).catch(
    () => null,
  );
  return r?.saved;
}
export async function viewer() {
  const jar = await cookies();
  let value = jar.get("aurum_id")?.value;
  if (!value || !/^[a-f0-9]{64}$/.test(value)) {
    value = randomBytes(32).toString("hex");
    jar.set("aurum_id", value, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.VERCEL === "1",
      path: "/",
      maxAge: 31536000,
    });
  }
  return createHash("sha256").update(value).digest("hex");
}
export async function logPage(
  viewer: string,
  symbol: string,
  kind: string,
  pg: number,
) {
  return invoke({ action: "log", viewer, symbol, kind, pg }).catch(() => null);
}
export async function scoreboard() {
  return invoke({ action: "board" }).catch(() => null);
}
export async function sniperBoard() {
  return invoke({ action: "sniper_board" }).catch(() => null);
}
