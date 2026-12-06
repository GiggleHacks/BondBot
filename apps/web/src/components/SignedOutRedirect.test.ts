import { expect, it } from "vitest";
import { signedOutDestination } from "./SignedOutRedirect";

const hidden = { signUpPage: false, signedOutRedirectUrl: "https://example.test/" };

it("leaves the destination alone by default", () => {
  expect(signedOutDestination("/sign-up?next=/app", {}, false)).toEqual({
    to: "/sign-up?next=/app",
  });
});

it("rewrites sign-up to sign-in when the sign-up page is off, keeping next", () => {
  const caps = { signUpPage: false };
  expect(signedOutDestination("/sign-up?next=/app", caps, false).to).toBe("/sign-in?next=/app");
  expect(signedOutDestination("/sign-up/email?next=/app", caps, false).to).toBe(
    "/sign-in?next=/app",
  );
  for (const path of ["/sign-up/", "/sign-up/email/?next=/app", "/SIGN-UP"]) {
    expect(signedOutDestination(path, caps, false).to).toMatch(/^\/sign-in/);
  }
  expect(signedOutDestination("/sign-up", caps, true).to).toBe("/sign-up");
  expect(signedOutDestination("/sign-in?next=/sign-up", caps, false).to).toBe(
    "/sign-in?next=/sign-up",
  );
});

it("leaves the app for the redirect URL, except on desktop", () => {
  expect(signedOutDestination("/sign-in?next=/app", hidden, false).external).toBe(
    "https://example.test/",
  );
  expect(signedOutDestination("/sign-in?next=/app", hidden, true)).toEqual({
    to: "/sign-in?next=/app",
  });
  expect(signedOutDestination("/sign-up", hidden, true).to).toBe("/sign-up");
});
