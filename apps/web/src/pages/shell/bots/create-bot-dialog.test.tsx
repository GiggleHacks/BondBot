// @vitest-environment jsdom

import type {
  BotAvatarSet,
  ModelCatalogEntry,
  ModelCredential,
  Space,
  VpnProfileInfo,
} from "@rakazo/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot as createReactRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { spaceQueries } from "../../../lib/query/query";
import type { ComputerVpnController } from "../use-computer-vpn";
import type { CreateBotDialogInput } from "./create-bot-dialog";

const rpcMocks = vi.hoisted(() => ({
  credentials: [] as ModelCredential[],
  catalog: [] as ModelCatalogEntry[],
  me: null as { defaultProvider: string | null; defaultModel: string | null } | null,
}));

vi.mock("../../../lib/query/rpc", () => {
  const rpc = {
    models: {
      credentials: vi.fn(async () => rpcMocks.credentials),
      list: vi.fn(async () => rpcMocks.catalog),
    },
    me: vi.fn(async () => rpcMocks.me),
    spacePolicy: {
      get: vi.fn(() => new Promise(() => undefined)),
    },
  };
  return {
    rpc,
    rpcForSpace: () => rpc,
    createSpaceRpc: () => rpc,
    selectedSpaceId: () => null,
  };
});

import { CreateBotDialog } from "./create-bot-dialog";

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  rpcMocks.credentials = [];
  rpcMocks.catalog = [];
  rpcMocks.me = null;
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  Element.prototype.scrollIntoView ??= () => undefined;
  window.matchMedia ??= ((query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function render(
  onCreate: (
    inputs: CreateBotDialogInput[],
    client: unknown,
    onItemCreated?: (index: number) => void,
  ) => Promise<void>,
  avatarSet: BotAvatarSet = "organic",
  vpn?: ComputerVpnController,
  spaces: Space[] = [],
  currentSpaceId: string | null = spaces[0]?.id ?? null,
) {
  await act(async () => {
    root.render(
      <CreateBotDialog
        avatarSet={avatarSet}
        vpn={vpn}
        spaces={spaces}
        currentSpaceId={currentSpaceId}
        onCancel={() => undefined}
        onCreate={onCreate}
      />,
    );
  });
}

function vpnWith(profiles: VpnProfileInfo[]): ComputerVpnController {
  return {
    overview: {
      supported: true,
      killSwitchAvailable: true,
      hostIp: null,
      hostCountry: "US",
      profiles,
      bots: {},
    },
    pendingBotId: null,
    refreshVpn: async () => undefined,
    setBotVpn: async () => null,
  };
}

const twoSpaces = [
  { id: "space-a", name: "Alpha" },
  { id: "space-b", name: "Beta" },
] as Space[];

function button(name: string) {
  const found = [...document.querySelectorAll("button")].find(
    (element) => element.getAttribute("aria-label") === name || element.textContent === name,
  );
  if (!found) throw new Error(`No button ${name}`);
  return found;
}

async function typeInput(input: HTMLInputElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function typeName(value: string) {
  const input = document.querySelector<HTMLInputElement>('input[placeholder="Name your Bot"]')!;
  await typeInput(input, value);
}

async function click(element: HTMLElement) {
  await act(async () => {
    element.click();
  });
}

describe("CreateBotDialog", () => {
  it("renders VPN options and selected trigger with country flags, and auto-enables Own Computer", async () => {
    const onCreate = vi.fn(async (_inputs: CreateBotDialogInput[]) => undefined);
    await render(
      onCreate,
      "organic",
      vpnWith([
        {
          id: "vpn-0123456789ab",
          name: "wg-JP-412",
          countryCode: "JP",
          countryName: "Japan",
          serverLabel: "JP#412",
          up: true,
          handshakeAgeSec: 5,
          shared: false,
        },
      ]),
    );
    await typeName("Scout");
    const ownComputer = document.querySelector<HTMLElement>(
      '[data-testid="create-bot-own-computer"]',
    )!;
    expect(ownComputer.getAttribute("aria-checked")).toBe("false");

    const comboboxes = [...document.querySelectorAll<HTMLElement>('[role="combobox"]')];
    const vpnTrigger = comboboxes.find((el) => el.textContent === "No VPN")!;
    // Closed trigger includes the host CountryFlag SVG.
    expect(vpnTrigger.querySelector("svg")).not.toBeNull();
    await act(async () => vpnTrigger.click());
    const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
      (element) => element.textContent === "Japan (JP#412)",
    )!;
    // Dropdown option includes the Japan CountryFlag SVG.
    expect(option.querySelector("svg")).not.toBeNull();
    await act(async () => option.click());

    // Selecting a VPN turns Own Computer ON automatically.
    expect(ownComputer.getAttribute("aria-checked")).toBe("true");

    await click(button("Create"));
    expect(onCreate.mock.calls[0]?.[0][0]).toMatchObject({
      computerMode: "dedicated",
      vpn: { profile: "vpn-0123456789ab", locked: true },
    });
  });

  it("resets VPN to No VPN when Own Computer is turned back off", async () => {
    const onCreate = vi.fn(async (_inputs: CreateBotDialogInput[]) => undefined);
    await render(
      onCreate,
      "organic",
      vpnWith([
        {
          id: "vpn-0123456789ab",
          name: "wg-JP-412",
          countryCode: "JP",
          countryName: "Japan",
          serverLabel: "JP#412",
          up: true,
          handshakeAgeSec: 5,
          shared: false,
        },
      ]),
    );
    await typeName("Scout");
    const vpnTrigger = [...document.querySelectorAll<HTMLElement>('[role="combobox"]')].find(
      (el) => el.textContent === "No VPN",
    )!;
    await act(async () => vpnTrigger.click());
    const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
      (element) => element.textContent === "Japan (JP#412)",
    )!;
    await act(async () => option.click());

    const ownComputer = document.querySelector<HTMLElement>(
      '[data-testid="create-bot-own-computer"]',
    )!;
    expect(ownComputer.getAttribute("aria-checked")).toBe("true");
    await click(ownComputer);
    expect(ownComputer.getAttribute("aria-checked")).toBe("false");
    expect(vpnTrigger.textContent).toBe("No VPN");

    await click(button("Create"));
    expect(onCreate.mock.calls[0]?.[0][0]).toMatchObject({ computerMode: "team" });
    expect(onCreate.mock.calls[0]?.[0][0]?.vpn).toBeUndefined();
  });

  it("offers an upload with instructions when there is no VPN file yet", async () => {
    await render(async () => undefined, "organic", vpnWith([]));
    expect(document.body.textContent).toContain("Connect through a VPN");
  });

  it("keeps a member from creating a bot in a Space where only its owner can", async () => {
    queryClient.setQueryData(spaceQueries(null, "space-b").spacePolicy.get.queryKey(), {
      model: null,
      membersCreateBots: false,
      allowedTools: null,
      canEdit: false,
    });
    await render(async () => undefined, "organic", undefined, twoSpaces, "space-b");
    await typeName("Scout");
    expect(button("Create").disabled).toBe(true);
  });

  it("creates only once the name is not blank", async () => {
    const onCreate = vi.fn(async () => undefined);
    await render(onCreate);
    expect(button("Create").disabled).toBe(true);
    await typeName("   ");
    expect(button("Create").disabled).toBe(true);
    await typeName("  Scout  ");
    expect(button("Create").disabled).toBe(false);
  });

  it("picks style via the compact Style dropdown instead of a sprawling style grid", async () => {
    const onCreate = vi.fn(async (_inputs: CreateBotDialogInput[]) => undefined);
    await render(onCreate);
    expect(document.querySelector('[data-testid="bot-style-picker"]')).toBeNull();
    const styleTrigger = document.querySelector<HTMLElement>(
      '[data-testid="create-bot-style-select"]',
    )!;
    expect(styleTrigger.textContent).toBe("Original");
    await act(async () => styleTrigger.click());
    const cipherOption = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
      (el) => el.textContent === "Cipher",
    )!;
    await act(async () => cipherOption.click());
    await click(button("Color #00C972"));
    await typeName("Scout");
    await click(button("Create"));
    const input = onCreate.mock.lastCall![0][0]!;
    expect(input).toMatchObject({
      chosenAvatarSet: "hoodie",
      color: "#00C972",
      computerMode: "team",
    });
    expect(input.id).toMatch(/^c[a-z0-9]{24}$/);
    expect(input).not.toHaveProperty("avatarFamily");
  });

  it("draws the account's set and leaves it to the server until another is picked", async () => {
    const onCreate = vi.fn(async (_inputs: CreateBotDialogInput[]) => undefined);
    await render(onCreate);
    const family = Number(
      document.querySelector(".rakazo-organic-avatar")?.getAttribute("data-shape-family"),
    );
    await typeName("Scout");
    await click(button("Create"));
    expect(onCreate.mock.lastCall?.[0][0]).toMatchObject({
      name: "Scout",
      avatarFamily: family,
      computerMode: "team",
    });
    expect(onCreate.mock.lastCall?.[0][0]).not.toHaveProperty("chosenAvatarSet");
    expect(onCreate.mock.lastCall?.[0][0]).not.toHaveProperty("id");
  });

  it("sends the Rakazo preview id without an organic family", async () => {
    const onCreate = vi.fn(async (_inputs: CreateBotDialogInput[]) => undefined);
    await render(onCreate, "rakazo");
    await typeName("Scout");
    await click(button("Create"));
    const input = onCreate.mock.lastCall![0][0]!;
    const preview = document.querySelector(".rakazo-logo-avatar")!;
    expect(input).toMatchObject({ name: "Scout" });
    expect(input).not.toHaveProperty("avatarFamily");
    expect(input.id).toMatch(/^c[a-z0-9]{24}$/);
    expect(input.color?.toUpperCase()).toBe(preview.getAttribute("data-color")?.toUpperCase());
  });

  it("preserves an explicitly chosen Rakazo colour through a failed create and retry", async () => {
    const onCreate = vi
      .fn(async (_inputs: CreateBotDialogInput[]) => undefined)
      .mockRejectedValueOnce(new Error("Try again"));
    await render(onCreate, "rakazo");
    await click(button("Color #00C972"));
    await typeName("Scout");
    await click(button("Create"));
    expect(onCreate.mock.lastCall?.[0][0]).toMatchObject({ color: "#00C972" });
    await click(button("Create"));
    expect(onCreate.mock.lastCall?.[0][0]).toMatchObject({ color: "#00C972" });
  });

  it("auto-increments names 1..4 with distinct random colors and allows individual name edits", async () => {
    const onCreate = vi.fn(async (_inputs: CreateBotDialogInput[]) => undefined);
    await render(onCreate);
    await typeName("John");
    await click(document.querySelector<HTMLElement>('[data-testid="create-bot-quantity-4"]')!);

    const rowInputs = [0, 1, 2, 3].map(
      (idx) => document.querySelector<HTMLInputElement>(`[data-testid="create-bot-name-${idx}"]`)!,
    );
    expect(rowInputs.map((el) => el.value)).toEqual(["John 1", "John 2", "John 3", "John 4"]);

    // Edit Bot 3 manually; then update base name and confirm Bot 3 stays custom while others update.
    await typeInput(rowInputs[2]!, "Johnny");
    await typeName("Alex");
    expect(rowInputs.map((el) => el.value)).toEqual(["Alex 1", "Alex 2", "Johnny", "Alex 4"]);

    await click(button("Create 4"));
    const submitted = onCreate.mock.lastCall![0];
    expect(submitted).toHaveLength(4);
    expect(submitted.map((item) => item.name)).toEqual(["Alex 1", "Alex 2", "Johnny", "Alex 4"]);
    const distinctColors = new Set(submitted.map((item) => item.color.toLowerCase()));
    expect(distinctColors.size).toBe(4);
  });

  it("includes selected Model and Effort Level when configured", async () => {
    rpcMocks.credentials = [
      {
        id: "cred-1",
        provider: "anthropic",
        label: "Anthropic",
        hasKey: true,
        isDefault: true,
        modelId: "claude-sonnet-4-6",
      },
    ];
    rpcMocks.catalog = [
      {
        provider: "anthropic",
        providerName: "Anthropic",
        id: "claude-sonnet-4-6",
        label: "Claude Sonnet 4.6",
        billing: "",
        reasoning: true,
        thinkingLevels: ["off", "low", "medium", "high"],
      },
      {
        provider: "anthropic",
        providerName: "Anthropic",
        id: "claude-opus-4-6",
        label: "Claude Opus 4.6",
        billing: "",
        reasoning: true,
        thinkingLevels: ["low", "medium", "high", "xhigh"],
      },
    ];
    rpcMocks.me = { defaultProvider: "anthropic", defaultModel: "claude-sonnet-4-6" };

    const onCreate = vi.fn(async (_inputs: CreateBotDialogInput[]) => undefined);
    await render(onCreate);
    // Wait for async queries to settle.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    const modelTrigger = document.querySelector<HTMLElement>("#create-bot-model")!;
    expect(modelTrigger).not.toBeNull();
    await act(async () => modelTrigger.click());
    const opusOption = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((el) =>
      el.textContent?.includes("Claude Opus 4.6"),
    )!;
    await act(async () => opusOption.click());

    const effortTrigger = document.querySelector<HTMLElement>(
      '[data-testid="create-bot-effort-select"]',
    )!;
    await act(async () => effortTrigger.click());
    const xhighOption =
      [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
        (el) => el.textContent === "Max",
      ) ?? [...document.querySelectorAll<HTMLElement>('[role="option"]')].at(-1)!;
    await act(async () => xhighOption.click());

    await typeName("Scout");
    await click(button("Create"));
    expect(onCreate.mock.lastCall![0][0]).toMatchObject({
      name: "Scout",
      modelProvider: "anthropic",
      modelId: "claude-opus-4-6",
      thinkingLevel: "xhigh",
    });
  });

  it("constrains grid columns and wrappers when a long model name is shown", async () => {
    rpcMocks.credentials = [
      {
        id: "cred-1",
        provider: "openai-compatible",
        label: "OpenAI-compatible",
        hasKey: true,
        isDefault: true,
        modelId: "deepseek-v4-1-flash-1017-uncensored",
      },
    ];
    rpcMocks.catalog = [
      {
        provider: "openai-compatible",
        providerName: "OpenAI-compatible",
        id: "deepseek-v4-1-flash-1017-uncensored",
        label: "deepseek-v4-1-flash-1017-uncensored",
        billing: "",
        reasoning: false,
      },
    ];
    rpcMocks.me = {
      defaultProvider: "openai-compatible",
      defaultModel: "deepseek-v4-1-flash-1017-uncensored",
    };

    await render(async () => undefined);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    const dialog = document.querySelector<HTMLElement>('[data-testid="create-bot-dialog"]')!;
    const modelTrigger = document.querySelector<HTMLElement>("#create-bot-model")!;
    const modelWrapper = modelTrigger.parentElement!;
    expect(dialog.classList.contains("grid-cols-1")).toBe(true);
    expect(modelTrigger.classList.contains("min-w-0")).toBe(true);
    expect(modelWrapper.classList.contains("min-w-0")).toBe(true);
    expect(modelWrapper.parentElement?.classList.contains("min-w-0")).toBe(true);
    expect(modelTrigger.querySelector(".min-w-0.truncate")?.textContent).toContain(
      "deepseek-v4-1-flash-1017-uncensored",
    );
  });

  it("only retries uncreated rows after a partial batch failure", async () => {
    const onCreate = vi
      .fn(
        async (
          _inputs: CreateBotDialogInput[],
          _client: unknown,
          _onItemCreated?: (index: number) => void,
        ): Promise<void> => undefined,
      )
      .mockImplementationOnce(async (_inputs, _client, onItemCreated) => {
        onItemCreated?.(0);
        throw new Error("Bot limit reached");
      });

    await render(onCreate);
    await typeName("John");
    await click(document.querySelector<HTMLElement>('[data-testid="create-bot-quantity-3"]')!);
    await click(button("Create 3"));

    expect(document.querySelector('[data-testid="create-bot-error"]')?.textContent).toBe(
      "Bot limit reached",
    );
    expect(
      document.querySelector<HTMLInputElement>('[data-testid="create-bot-name-0"]')?.disabled,
    ).toBe(true);
    await click(button("Create 2"));
    expect(onCreate.mock.calls[1]?.[0].map((item) => item.name)).toEqual(["John 2", "John 3"]);
  });

  it("hides the space selector when the account has one space", async () => {
    await render(async () => undefined, "organic", undefined, [twoSpaces[0]!]);
    expect(document.querySelector('[data-testid="create-bot-space"]')).toBeNull();
  });

  it("offers a space selector and creates in the current space by default", async () => {
    const onCreate = vi.fn(async (_inputs: CreateBotDialogInput[]) => undefined);
    await render(onCreate, "organic", undefined, twoSpaces, "space-b");
    expect(document.querySelector('[data-testid="create-bot-space"]')?.textContent).toBe("Beta");
    await typeName("Scout");
    await click(button("Create"));
    expect(onCreate.mock.lastCall?.[0][0]).not.toHaveProperty("spaceId");
  });

  it("shows the error and stays open when creating fails", async () => {
    await render(async () => {
      throw new Error("Bot limit reached");
    });
    await typeName("Scout");
    await click(button("Create"));
    expect(document.querySelector('[data-testid="create-bot-error"]')?.textContent).toBe(
      "Bot limit reached",
    );
    expect(document.querySelector('[data-testid="create-bot-dialog"]')).not.toBeNull();
  });
});

it("retains the preview identity and colour through rerenders and a retry", async () => {
  const onCreate = vi
    .fn(async (_inputs: CreateBotDialogInput[]) => undefined)
    .mockRejectedValueOnce(new Error("Try again"));
  await render(onCreate, "rakazo");
  const colour = document.querySelector(".rakazo-logo-avatar")!.getAttribute("data-color");
  await typeName("First name");
  await render(onCreate, "rakazo");
  expect(document.querySelector(".rakazo-logo-avatar")!.getAttribute("data-color")).toBe(colour);
  await click(button("Create"));
  const first = onCreate.mock.lastCall![0][0]!;
  await typeName("Retry name");
  await click(button("Create"));
  const second = onCreate.mock.lastCall![0][0]!;
  expect(first.id).toMatch(/^c[a-z0-9]{24}$/);
  expect(second.id).toBe(first.id);
  expect(second.color).toBe(first.color);
  expect(second.color?.toUpperCase()).toBe(colour?.toUpperCase());
});

let queryClient: QueryClient;

/** Saves need a query client; each root gets its own. */
function createRoot(container: Element) {
  const root = createReactRoot(container);
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return {
    render: (node: ReactNode) =>
      root.render(<QueryClientProvider client={queryClient}>{node}</QueryClientProvider>),
    unmount: () => root.unmount(),
  };
}
