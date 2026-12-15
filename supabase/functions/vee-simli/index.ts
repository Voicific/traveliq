const last = new Map<string, number>();
export async function handle(req: Request, env = Deno.env, request = fetch) {
  const headers = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers":
      "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Cache-Control": "no-store",
  };
  const reply = (status: number, body: object = {}) =>
    Response.json(body, { status, headers });
  if (req.method === "OPTIONS") return new Response(null, { headers });
  if (req.method !== "POST") return reply(405);
  const authorization = req.headers.get("authorization");
  if (!authorization?.startsWith("Bearer ")) return reply(401);
  const url = env.get("SUPABASE_URL"), apikey = env.get("SUPABASE_ANON_KEY");
  if (!url || !apikey) return reply(503);
  try {
    const read = (path: string) =>
      request(url + path, {
        headers: { authorization, apikey },
        signal: AbortSignal.timeout(8000),
      });
    const user = await read("/auth/v1/user");
    if (!user.ok) return reply(401);
    const { id } = await user.json();
    if (!id) return reply(403);
    const profile = await read(
      "/rest/v1/profiles?select=role&id=eq." + encodeURIComponent(id),
    );
    if (!profile.ok || (await profile.json())[0]?.role !== "admin") {
      return reply(403);
    }
    const key = env.get("SIMLI_API_KEY");
    if (!key) return reply(503, { code: "missing_key" });
    // Per warm instance only. Keep this limited to trusted admins.
    if (Date.now() - (last.get(id) ?? 0) < 15000) return reply(429);
    last.set(id, Date.now());
    const r = await request("https://api.simli.ai/compose/token", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-simli-api-key": key },
      signal: AbortSignal.timeout(12000),
      body: JSON.stringify({
        faceId: "870c93ae-f40a-48e8-ad84-4c64c998721c",
        maxSessionLength: 90,
        handleSilence: true,
      }),
    });
    if (!r.ok) {
      return reply(r.status === 429 ? 429 : 502, {
        code: r.status === 401 || r.status === 403
          ? "key_rejected"
          : "simli_rejected",
      });
    }
    const { session_token } = await r.json();
    if (typeof session_token !== "string" || !session_token) return reply(502);
    return reply(200, { session_token });
  } catch {
    return reply(502);
  }
}
if (import.meta.main) Deno.serve((req) => handle(req));
