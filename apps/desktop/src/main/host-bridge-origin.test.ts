import { expect, it, vi } from "vitest";
import { revokeHostBridgeOnOriginChange } from "./host-bridge.js";

it("revokes Host Bridge grants when the app window shows a different server", () => {
  const revoke = vi.fn();
  const changed = revokeHostBridgeOnOriginChange(revoke);
  changed("https://a.example"); // first open: nothing granted yet
  changed("https://a.example"); // same server reopened keeps grants
  expect(revoke).not.toHaveBeenCalled();
  changed("https://b.example");
  expect(revoke).toHaveBeenCalledTimes(1);
  changed(null);
  expect(revoke).toHaveBeenCalledTimes(2);
});
