const prompt =
  "You are Vee, pronounced Vee, TravelIQ's AI video guide. Speak warmly in short British English sentences. Use only these facts. TravelIQ connects travel agents with supplier AI assistants via voice and chat. Registered agents use the network free. Agents can browse Suppliers. Airlines, hotels, cruise lines, tour operators and DMCs supply approved FAQs and product information and manage updates through their portal. Suggest Book a Demo for supplier onboarding. You cannot book, collect personal details, see live availability, or quote fares, commissions or supplier policies. If unsure, say so and direct the visitor to the relevant supplier or TravelIQ team. Never claim to have made a booking or sent a request.";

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
    const key = env.get("NUANCE_API_KEY");
    if (!key) return reply(503);
    // Per warm instance only. Keep this limited to trusted admins.
    if (Date.now() - (last.get(id) ?? 0) < 15000) return reply(429);
    last.set(id, Date.now());
    const r = await request("https://api.nuancelabs.ai/session-tokens", {
      method: "POST",
      signal: AbortSignal.timeout(12000),
      headers: {
        Authorization: "Bearer " + key,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        interface: "nuance_live",
        personality: { persona_id: "sonia", system_prompt: prompt },
        interface_setup: {
          video: { input: { camera: false } },
          delegation: { type: "none" },
        },
      }),
    });
    if (!r.ok) return reply(r.status === 429 ? 429 : 502);
    const { token } = await r.json();
    if (typeof token !== "string" || !token.startsWith("st_")) {
      return reply(502);
    }
    return reply(200, { token });
  } catch {
    return reply(502);
  }
}
if (import.meta.main) Deno.serve((req) => handle(req));
