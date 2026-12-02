// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";

const stopAll = vi.hoisted(() => vi.fn(async (..._args: unknown[]) => ({ ok: true })));

vi.mock("@lingui/react/macro", () => {
  const t = (parts: TemplateStringsArray) => parts.join("");
  return { useLingui: () => ({ t }), Trans: ({ children }: { children: ReactNode }) => children };
});
vi.mock("../../../lib/query/rpc", async (importOriginal) => {
  const client = { threads: { stopAll } };
  return {
    ...(await importOriginal<object>()),
    selectedSpaceId: () => "space-1",
    rpcForSpace: () => client,
    createSpaceRpc: () => client,
  };
});

import { StopAllButton } from "./stop-all-button";

describe("StopAllButton", () => {
  it("stays away while idle, then stops each Space that has a bot working", async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const container = document.createElement("div");
    const root = createRoot(container);
    const queryClient = new QueryClient();
    const render = (bots: { spaceId: string; status: string }[]) =>
      act(async () => {
        root.render(
          <QueryClientProvider client={queryClient}>
            <StopAllButton bots={bots} />
          </QueryClientProvider>,
        );
      });
    await render([{ spaceId: "space-1", status: "idle" }]);
    expect(container.querySelector("button")).toBeNull();
    await render([
      { spaceId: "space-1", status: "running" },
      { spaceId: "space-1", status: "queued" },
      { spaceId: "space-2", status: "waiting_input" },
      { spaceId: "space-3", status: "idle" },
    ]);
    await act(async () => container.querySelector("button")!.click());
    expect(stopAll.mock.calls.map((call) => call[1])).toEqual([
      { context: { spaceId: "space-1" } },
      { context: { spaceId: "space-2" } },
    ]);
    act(() => root.unmount());
  });
});
