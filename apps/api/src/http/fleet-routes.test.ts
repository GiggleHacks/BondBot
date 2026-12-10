import { ORPCError } from "@orpc/server";
import { ClientError } from "@rakazo/core";
import { expect, it } from "vitest";
import { fleetResolveError } from "./fleet-routes.js";

it("shows this route's own refusals for an inbox item that could not be resolved", () => {
  expect(fleetResolveError(new Error("VPN switch prompt is no longer pending"))).toBe(
    "VPN switch prompt is no longer pending",
  );
  expect(fleetResolveError(new ClientError("FORBIDDEN", "Not yours"))).toBe("Not yours");
  expect(fleetResolveError(new ORPCError("BAD_REQUEST", { message: "Pick a VPN" }))).toBe(
    "Pick a VPN",
  );
});

it("hides database, network and server failure details", () => {
  class PrismaLikeError extends Error {}
  const hidden = "Could not resolve this item. Try again.";
  expect(
    fleetResolveError(new PrismaLikeError("Invalid `prisma.computer.update()` invocation in /app")),
  ).toBe(hidden);
  expect(fleetResolveError(new TypeError("fetch failed"))).toBe(hidden);
  expect(fleetResolveError(new ORPCError("INTERNAL_SERVER_ERROR", { message: "stderr" }))).toBe(
    hidden,
  );
  expect(fleetResolveError("boom")).toBe(hidden);
});
