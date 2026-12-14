import { handle } from "./index.ts";
Deno.test("Admin-only token exchange, camera off, no key disclosure and repeat limit", async () => {
  const env = {
    get: (name: string) =>
      name === "SUPABASE_URL" ? "https://test.invalid" : "placeholder",
  } as typeof Deno.env;
  let role = "supplier", calls = 0;
  const request = (async (url, opts) => {
    if (String(url).includes("/auth/")) return Response.json({ id: "test" });
    if (String(url).includes("/rest/")) return Response.json([{ role }]);
    calls++;
    if (
      JSON.parse(String(opts?.body)).interface_setup.video.input.camera !==
        false
    ) throw Error("Camera");
    return Response.json({ token: "st_example", extra: "omit" });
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
  if (
    await (await run()).text() !== JSON.stringify({ token: "st_example" }) ||
    (await run()).status !== 429 || Number(calls) !== 1
  ) throw Error("Exchange");
});
