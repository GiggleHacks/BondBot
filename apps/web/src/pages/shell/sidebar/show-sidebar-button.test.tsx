// @vitest-environment jsdom
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ShowSidebarButton } from "./show-sidebar-button";
import { BotsSidebarLayout } from "./sidebar-layout";
import type { SidebarView } from "./use-sidebar-view";

vi.mock("@lingui/react/macro", () => ({
  useLingui: () => ({
    t: (strings: TemplateStringsArray, ...values: unknown[]) =>
      strings.reduce((text, part, index) => text + part + (values[index] ?? ""), ""),
  }),
  Trans: ({ children }: { children: ReactNode }) => children,
}));

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  window.matchMedia = vi.fn(() => ({
    matches: true,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })) as unknown as typeof window.matchMedia;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  Reflect.deleteProperty(window, "matchMedia");
});

async function renderLayout(hidden: boolean) {
  const sidebar = {
    collapsed: false,
    setCollapsed: vi.fn(),
    setCollapsedPref: vi.fn(),
    hidden,
    setHiddenPref: vi.fn(),
  } as unknown as SidebarView;
  await act(async () =>
    root.render(
      <BotsSidebarLayout userId="user-1" sidebar={sidebar} computerOpen={false}>
        <ShowSidebarButton />
      </BotsSidebarLayout>,
    ),
  );
  return sidebar;
}

const showButton = () => host.querySelector<HTMLButtonElement>('[data-testid="sidebar-show"]');
const edge = () => host.querySelector('[data-testid="bots-sidebar-edge"]');

it("offers the hidden sidebar back and drops its resize edge", async () => {
  const sidebar = await renderLayout(true);
  expect(edge()).toBeNull();
  await act(async () => showButton()?.click());
  expect(sidebar.setHiddenPref).toHaveBeenCalledWith(false);
});

it("shows no button while the sidebar is on screen", async () => {
  await renderLayout(false);
  expect(showButton()).toBeNull();
  expect(edge()).not.toBeNull();
});
