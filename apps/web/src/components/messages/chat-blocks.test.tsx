// @vitest-environment jsdom

import type { ReactNode } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@lingui/react/macro", () => ({
  Trans: ({ children }: { children: ReactNode }) => children,
  Plural: () => null,
  useLingui: () => ({
    t: (strings: TemplateStringsArray, ...values: unknown[]) => String.raw(strings, ...values),
  }),
}));
vi.mock("@rakazo/chat-ui/web", () => ({
  ChatMarkdown: ({ children }: { children: string }) => <p>{children}</p>,
  useExternalLinkOpener: () => ({ open: vi.fn(), dialog: null }),
  useLinkFavicon: () => ({ icon: null, unusable: () => undefined }),
}));
vi.mock("../vault/use-vault-contacts", () => ({ useVaultContacts: () => [] }));
vi.mock("@tanstack/react-query", async (original) => ({
  ...(await original<typeof import("@tanstack/react-query")>()),
  useQuery: () => ({ data: undefined }),
}));
vi.mock("../../lib/query/query", () => ({
  useSave: () => ({ pending: false, error: null, input: undefined, send: vi.fn() }),
  useSpaceQueries: () => ({ connections: { list: { queryOptions: () => ({}) } } }),
  queryClient: {},
}));

import { chatPalettePreference } from "../../lib/preferences/chat-style-prefs";
import { AppConnectCard } from "../../pages/shell/chat/message-cards";
import { CloudAgentCard } from "./CloudAgentCard";
import { SecretAskCard } from "./SecretAskCard";
import { SubagentCard } from "./SubagentCard";
import { ToolActivityDisclosure } from "./ToolActivityDisclosure";
import { ToolQuestionCard } from "./ToolQuestionCard";

const cleanups: (() => void)[] = [];

function mount(node: ReactNode) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  flushSync(() => root.render(node));
  cleanups.push(() => {
    root.unmount();
    container.remove();
  });
  return container;
}

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
  chatPalettePreference.set("off");
});

const step = (label: string, failed = false) => ({
  label,
  count: 1,
  ...(failed ? { outcomes: { failed: 1 } } : {}),
});

function dots(live: boolean, steps: ReturnType<typeof step>[]) {
  const container = mount(
    <ToolActivityDisclosure live={live} stepCount={steps.length} steps={steps}>
      <span />
    </ToolActivityDisclosure>,
  );
  return [...container.querySelectorAll("[data-tool-dot]")].map((dot) =>
    dot.getAttribute("data-tool-dot"),
  );
}

describe("a folded tool run in Spectrum", () => {
  const steps = [step("bash"), step("shell"), step("terminal"), step("web search")];

  it("shows one named dot for each kind of tool it used", () => {
    chatPalettePreference.set("spectrum");
    expect(dots(false, steps)).toEqual(["shell", "web"]);
    expect(document.querySelector("[data-tool-dot]")?.getAttribute("aria-label")).toBeTruthy();
  });

  it("adds a failed dot when a step failed", () => {
    chatPalettePreference.set("spectrum");
    expect(dots(false, [step("bash", true)])).toEqual(["shell", "failed"]);
  });

  it("shows no dots while the run is live", () => {
    chatPalettePreference.set("spectrum");
    expect(dots(true, steps)).toEqual([]);
  });

  it("shows dots for other Spectrum variations", () => {
    chatPalettePreference.set("spectrum-neon");
    expect(dots(false, steps)).toEqual(["shell", "web"]);
  });

  it("shows no dots when chat colors are off", () => {
    chatPalettePreference.set("off");
    expect(dots(false, steps)).toEqual([]);
  });
});

const blockOf = (container: HTMLElement, testId: string) =>
  container.querySelector(`[data-testid="${testId}"]`)?.getAttribute("data-chat-block");

describe("what a chat card says it is", () => {
  const helper = { kind: "subagent" as const, agentId: "a", name: "Helper", task: "Look" };

  it("marks a running helper as a helper and a failed one as failed", () => {
    const running = mount(<SubagentCard block={{ ...helper, status: "running" }} />);
    expect(blockOf(running, "subagent-card")).toBe("helper");
    const failed = mount(<SubagentCard block={{ ...helper, status: "failed" }} />);
    expect(blockOf(failed, "subagent-card")).toBe("failed");
  });

  const question = (status: "pending" | "expired") => (
    <ToolQuestionCard
      block={{
        kind: "tool_question",
        question: { source: "Tool", message: "Continue?", fields: [] },
        status,
        expiresAt: "2030-01-01T00:00:00.000Z",
        publicKey: "",
      }}
      messageId="m"
      target={{ botId: "b" }}
      canAnswer
    />
  );

  it("marks a question as needing you only while it waits", () => {
    expect(blockOf(mount(question("pending")), "tool-question-card")).toBe("needs");
    expect(blockOf(mount(question("expired")), "tool-question-card")).toBeNull();
  });
});

describe("cards the person may not be able to act on", () => {
  const secret = (canDismiss: boolean) => (
    <SecretAskCard
      block={{
        kind: "ask",
        text: "API key",
        input: "secret",
        purpose: "api_key",
        credential: { name: "k", origin: "https://api.example.test", auth: { type: "bearer" } },
        status: "pending",
      }}
      canAnswer
      canDismiss={canDismiss}
      onAnswer={async () => undefined}
      onDismiss={async () => undefined}
    />
  );

  it("marks a secret request only for the person who can fill it in", () => {
    expect(blockOf(mount(secret(true)), "secret-ask-card")).toBe("needs");
    expect(blockOf(mount(secret(false)), "secret-ask-card")).toBeNull();
  });

  const connect = (organizationConnectionId?: string) => (
    <AppConnectCard
      botId="b"
      threadId="t"
      block={{
        kind: "app_connect",
        organizationConnectionId,
        provider: "p",
        name: "App",
        description: "",
        logo: null,
        status: "pending",
      }}
    />
  );

  it("marks an app sign-in only when the person can authorize it", () => {
    const own = mount(connect()).querySelector('[role="group"]');
    expect(own?.getAttribute("data-chat-block")).toBe("needs");
    const shared = mount(connect("org-1")).querySelector('[role="group"]');
    expect(shared?.getAttribute("data-chat-block")).toBeNull();
  });
});

describe("a cloud agent card", () => {
  const agent = (status: "running" | "failed") => (
    <CloudAgentCard
      block={
        { kind: "cloud_agent", title: "Fix it", status } as Parameters<
          typeof CloudAgentCard
        >[0]["block"]
      }
    />
  );

  it("is a helper, and red once it failed", () => {
    expect(blockOf(mount(agent("running")), "cloud-agent-card")).toBe("helper");
    expect(blockOf(mount(agent("failed")), "cloud-agent-card")).toBe("failed");
  });
});
