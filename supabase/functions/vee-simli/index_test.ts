import { handle } from "./index.ts";
Deno.test("Admin-only token exchange, fixed face and duration, no key disclosure and repeat limit", async () => {
  const env = {
    get: (name: string) =>
      name === "SUPABASE_URL"
        ? "https://test.invalid"
        : name === "SIMLI_API_KEY" && !saved
        ? undefined
        : "placeholder",
  } as typeof Deno.env;
  let saved = false;
  let role = "supplier", calls = 0;
  const request = (async (url, opts) => {
    if (String(url).includes("/auth/")) return Response.json({ id: "test" });
    if (String(url).includes("/rest/")) return Response.json([{ role }]);
    calls++;
    const config = JSON.parse(String(opts?.body));
    if (
      config.faceId !== "870c93ae-f40a-48e8-ad84-4c64c998721c" ||
      config.maxSessionLength !== 90
    ) throw Error("Configuration");
    return Response.json({ session_token: "test", extra: "omit" });
  }) as typeof fetch;
  const run = (auth = true) =>
    handle(
      new Request("https://test.invalid", {
        method: "POST",
        headers: auth ? { authorization: "Bearer mock" } : {},
      }),
      env,
      request,
    );
  if (
    (await run(false)).status !== 401 || (await run()).status !== 403 || calls
  ) throw Error("Access");
  role = "admin";
  if ((await run()).status !== 503) throw Error("Missing key");
  saved = true;
  if (
    await (await run()).text() !== JSON.stringify({ session_token: "test" }) ||
    (await run()).status !== 429 || Number(calls) !== 1
  ) throw Error("Exchange");
});
