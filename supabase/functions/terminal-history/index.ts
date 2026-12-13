import { createRemoteJWKSet, jwtVerify, decodeJwt } from "npm:jose@6";
const team = "abnerlucas571-5728s-projects";
const issuers = ["https://oidc.vercel.com", "https://oidc.vercel.com/" + team];
const keys = issuers.map((i) =>
  createRemoteJWKSet(new URL(i + "/.well-known/jwks")),
);
const subjects = ["terminal", "terminal-oktz", "terminal-xau"].map(
  (p) => "owner:" + team + ":project:" + p + ":environment:production",
);
const reply = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { "cache-control": "no-store" } });
async function db(path: string, body?: unknown) {
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const r = await fetch(Deno.env.get("SUPABASE_URL") + "/rest/v1/" + path, {
    method: body ? "POST" : "GET",
    headers: {
      apikey: key,
      authorization: "Bearer " + key,
      "content-type": "application/json",
      Prefer: "resolution=ignore-duplicates,return=minimal",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!r.ok) throw Error("database " + r.status);
  return body && !path.startsWith("rpc/") ? true : r.json();
}
Deno.serve(async (req) => {
  if (req.method !== "POST") return reply({}, 405);
  try {
    const token =
      req.headers.get("authorization")?.replace(/^Bearer /, "") || "";
    const idx = issuers.indexOf(decodeJwt(token).iss || "");
    if (idx < 0) {
      console.warn("issuer mismatch");
      return reply({}, 401);
    }
    const { payload } = await jwtVerify(token, keys[idx], {
      algorithms: ["RS256"],
      issuer: issuers[idx],
      audience: "https://vercel.com/" + team,
      requiredClaims: ["exp", "sub"],
    });
    if (!subjects.includes(payload.sub || "")) {
      console.warn("subject mismatch");
      return reply({}, 403);
    }
  } catch {
    return reply({}, 401);
  }
  try {
    const { action, inputs, result, viewer, symbol, kind, pg, draftId } =
      await req.json();
    if (action === "confirm") {
      if (
        !/^[a-f0-9]{64}$/.test(viewer) ||
        typeof draftId !== "string" ||
        !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(draftId)
      )
        return reply({}, 400);
      return reply(
        await db("rpc/terminal_confirm", { who: viewer, draft_id: draftId }),
      );
    }
    if (action === "board") return reply(await db("rpc/terminal_board", {}));
    if (action === "sniper_board")
      return reply(await db("rpc/terminal_sniper_board", {}));
    if (action === "log") {
      if (
        !/^[a-f0-9]{64}$/.test(viewer) ||
        !Number.isInteger(pg) ||
        pg < 0 ||
        pg > 100000
      )
        return reply({}, 400);
      return reply(
        await db("rpc/terminal_log_page", { who: viewer, symbol, kind, pg }),
      );
    }
    if (action === "market") {
      if (!["XAUUSD", "BTCUSD"].includes(symbol)) return reply({}, 400);
      return reply(await db("rpc/terminal_market", { symbol }));
    }
    if (action === "history")
      return reply(
        await db(
          "terminal_quotes?select=observed_at,price&order=observed_at.desc&limit=500",
        ),
      );
    if (!["draft", "save"].includes(action) || !inputs || !result)
      return reply({}, 400);
    const bytes = new TextEncoder().encode(JSON.stringify(inputs));
    if (bytes.length > 200000) return reply({}, 413);
    const id = Array.from(
      new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
      (b) => b.toString(16).padStart(2, "0"),
    ).join("");
    if (action === "draft") {
      if (result.mode !== "manual" || !/^[a-f0-9]{64}$/.test(viewer))
        return reply({}, 400);
      const idDraft = crypto.randomUUID();
      await db("terminal_drafts", {
        id: idDraft,
        viewer,
        expires_at: new Date(
          result.time + result.minutes * 60000,
        ).toISOString(),
        payload: inputs,
        inputs_id: id,
        result,
      });
      return reply({ draftId: idDraft });
    }
    if (viewer != null && !/^[a-f0-9]{64}$/.test(viewer)) return reply({}, 400);
    // Grava entradas e execução numa transação; o Auto é único por ativo e minuto.
    return reply(
      await db("rpc/terminal_save", {
        who: viewer ?? null,
        hash: id,
        inputs,
        res: result,
      }),
    );
  } catch {
    return reply({}, 502);
  }
});
