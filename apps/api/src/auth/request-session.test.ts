import { Hono } from "hono";
import { expect, it } from "vitest";
import { preventSessionResponseCaching } from "./request-session.js";

function app() {
  const hono = new Hono();
  preventSessionResponseCaching(hono);
  hono.get("/api/fleet/overview", (c) => c.json({ ok: true }));
  hono.get("/api/fleet/computers/:botId/preview", (c) =>
    c.body("img", 200, { "cache-control": "private, max-age=1" }),
  );
  hono.get("/api/voice-notes", (c) => c.json([]));
  hono.get("/api/voice-notes/:id", (c) => c.json({}));
  hono.get("/rpc/x", (c) => c.json({}, 200, { "cache-control": "max-age=60" }));
  hono.get("/public", (c) => c.text("hi"));
  return hono;
}

it("keeps per-member BondBot routes out of shared caches", async () => {
  const hono = app();
  for (const path of ["/api/fleet/overview", "/api/voice-notes", "/api/voice-notes/n1"]) {
    const res = await hono.request(path);
    expect(res.headers.get("cache-control"), path).toBe("no-store");
  }
});

it("leaves a route's own private caching and unrelated routes alone", async () => {
  const hono = app();
  expect((await hono.request("/api/fleet/computers/b1/preview")).headers.get("cache-control")).toBe(
    "private, max-age=1",
  );
  expect((await hono.request("/public")).headers.get("cache-control")).toBeNull();
  // Session routes are always no-store, whatever the handler set.
  expect((await hono.request("/rpc/x")).headers.get("cache-control")).toBe("no-store");
});
