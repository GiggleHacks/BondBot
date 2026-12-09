// @vitest-environment jsdom
import type { DesktopUpdateState, WorkspaceAppDescriptor } from "@rakazo/contracts";
import { CHANGELOG_URL, WORKSPACE_APPS } from "@rakazo/contracts";
import { Toaster } from "@rakazo/ui-web";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DesktopUpdatesProvider } from "../../../components/DesktopUpdates";
import { SidebarFooter } from "./sidebar-footer";

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  vi.stubGlobal("fetch", async () => new Response(null, { status: 404 }));
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue(
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
  );
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  delete window.rakazoDesktop;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
async function render(
  name = "Demo User",
  image?: string,
  workspaceApps?: readonly WorkspaceAppDescriptor[],
) {
  const email = "account@rakazo.test";
  await act(async () =>
    root.render(
      <QueryClientProvider client={new QueryClient()}>
        <DesktopUpdatesProvider>
          <SidebarFooter
            name={name}
            initials={name
              .split(" ")
              .map((part) => part[0])
              .join("")
              .slice(0, 2)
              .toUpperCase()}
            image={image}
            email={email}
            open
            onOpenChange={() => {}}
            onSkills={vi.fn()}
            workspaceApps={workspaceApps}
            onWorkspaceApp={workspaceApps ? vi.fn() : undefined}
            onArtifacts={() => {}}
            onSettings={() => {}}
            onLogOut={() => {}}
            signingOut={false}
            logOutError={null}
          />
          <Toaster />
        </DesktopUpdatesProvider>
      </QueryClientProvider>,
    ),
  );
}
function bridge(phase: DesktopUpdateState["phase"]) {
  const state: DesktopUpdateState = {
    phase,
    currentVersion: "0.1.0",
    availableVersion: "0.2.0",
    percent: null,
    message: null,
    checkedAt: null,
  };
  const install = vi.fn(async () => state);
  window.rakazoDesktop = {
    platform: "darwin",
    window: {
      close: async () => {},
      minimize: async () => {},
      toggleMaximize: async () => {},
      state: async () => ({ minimized: false, maximized: false, fullScreen: false }),
    },
    oauth: { onCallback: () => () => {} },
    update: {
      state: async () => state,
      install,
      download: async () => state,
      check: async () => state,
    },
  };
  return install;
}
it("hides update controls without a desktop bridge", async () => {
  await render();
  expect(document.querySelector('[aria-label="Install update"]')).toBeNull();
  expect(document.body.textContent).not.toContain("New update available");
});
it.each(["unsupported", "idle", "available", "downloading", "checking", "error"] as const)(
  "hides install controls in phase %s",
  async (phase) => {
    bridge(phase);
    await render();
    expect(document.querySelector('[aria-label="Install update"]')).toBeNull();
    expect(document.body.textContent).not.toContain("New update available");
  },
);
it("installs the ready update only through the footer button", async () => {
  const install = bridge("ready");
  await render("Ada Lovelace");
  const icon = document.querySelector<HTMLButtonElement>('[aria-label="Install update"]')!;
  expect(icon).not.toBeNull();
  expect(document.body.textContent).not.toContain("New update available");
  await act(async () => icon.click());
  expect(install).toHaveBeenCalledTimes(1);
  expect(
    [...document.querySelectorAll("button")].some((button) => button.textContent === "Install"),
  ).toBe(false);
});
it("shows the account image and falls back to the initial after a load error", async () => {
  await render("Ada Lovelace", "https://example.test/avatar.png");
  const trigger = host.querySelector('[data-testid="user-menu-trigger"]')!;
  const image = trigger.querySelector("img")!;
  expect(image.src).toBe("https://example.test/avatar.png");
  await act(async () => image.dispatchEvent(new Event("error")));
  expect(trigger.querySelector("img")).toBeNull();
  expect(trigger.textContent).toBe("AL");
});

it("keeps the account actions and links, with no apps pill beside them", async () => {
  await render("Demo User", undefined, WORKSPACE_APPS);
  expect(host.textContent).not.toContain("Connect apps");
  const menu = document.querySelector('[data-slot="popover-content"]')!;
  expect([...menu.querySelectorAll("button, a")].map((row) => row.textContent)).toEqual([
    "DUDemo Useraccount@rakazo.test",
    "Settings",
    "Skills",
    "Artifacts",
    "Mail",
    "Calendar",
    "Board",
    "Collections",
    "Download Windows app",
    "Docs",
    "Changelog",
    "Log out",
  ]);
  const changelog = [...menu.querySelectorAll("a")].find(
    (link) => link.textContent === "Changelog",
  );
  expect(changelog?.getAttribute("href")).toBe(CHANGELOG_URL);
  expect(host.querySelector('[data-testid="user-menu-trigger"]')?.getAttribute("aria-label")).toBe(
    "Account menu for Demo User",
  );
});
it("omits Board when unavailable", async () => {
  await render();
  expect(document.querySelector('[data-slot="popover-content"]')?.textContent).not.toContain(
    "Board",
  );
});

it("links to the standalone Windows BondBot.exe download outside the desktop app", async () => {
  await render();
  const winLink = [...document.querySelectorAll("a")].find(
    (link) => link.textContent === "Download Windows app",
  )!;
  expect(winLink.getAttribute("href")).toBe("/api/desktop/windows");
  expect(winLink.getAttribute("download")).toBe("BondBot.exe");
});

it.each(["throw", "state"] as const)(
  "reveals a %s install failure after Later",
  async (failure) => {
    const install = bridge("ready");
    if (failure === "throw") install.mockRejectedValueOnce(new Error("offline"));
    else
      install.mockResolvedValueOnce({
        ...(await window.rakazoDesktop!.update.state()),
        phase: "error",
        message: "Update could not be installed",
      });
    await render();
    // The notice is a toast, which mounts and leaves on the toaster's own timers.
    const notice = () => document.querySelector('[aria-label="Desktop update"]');
    const later = () =>
      [...notice()!.querySelectorAll("button")].find((button) => button.textContent === "Later")!;
    await vi.waitFor(() => expect(notice()).not.toBeNull());
    await act(async () => later().click());
    await vi.waitFor(() => expect(notice()).toBeNull());
    await act(async () =>
      document.querySelector<HTMLButtonElement>('[aria-label="Install update"]')!.click(),
    );
    await vi.waitFor(() =>
      expect(notice()?.querySelector('[role="status"]')?.textContent).toBe(
        failure === "throw"
          ? "Could not complete the update. Try again."
          : "Update could not be installed",
      ),
    );
    await act(async () => later().click());
    await vi.waitFor(() => expect(notice()).toBeNull());
  },
);

const personal = {
  id: "org-personal",
  name: "Personal",
  defaultSpaceId: "s1",
  spaceIds: ["s1"],
  canManage: true,
  role: "owner" as const,
  memberCount: 1,
};
const work = {
  id: "org-work",
  name: "Work",
  defaultSpaceId: "s2",
  spaceIds: ["s2"],
  canManage: true,
  role: "owner" as const,
  memberCount: 1,
};

async function renderOrganizations(
  organizations: (typeof personal)[],
  onSwitchOrganization = vi.fn(),
  onCreateOrganization = vi.fn(),
) {
  await act(async () =>
    root.render(
      <DesktopUpdatesProvider>
        <QueryClientProvider client={new QueryClient()}>
          <SidebarFooter
            name="Demo User"
            initials="DU"
            email="account@rakazo.test"
            open
            onOpenChange={() => {}}
            onSkills={() => {}}
            onArtifacts={() => {}}
            onSettings={() => {}}
            onLogOut={() => {}}
            signingOut={false}
            logOutError={null}
            organizations={organizations}
            activeOrganizationId="org-personal"
            onSwitchOrganization={onSwitchOrganization}
            onCreateOrganization={onCreateOrganization}
          />
        </QueryClientProvider>
      </DesktopUpdatesProvider>,
    ),
  );
  return [...document.querySelector('[data-slot="popover-content"]')!.querySelectorAll("button")];
}

async function openOrganizations() {
  await act(async () =>
    (document.querySelector('[data-testid="organization-menu-trigger"]') as HTMLElement).click(),
  );
  const menus = document.querySelectorAll('[data-slot="popover-content"]');
  return [...menus[menus.length - 1]!.querySelectorAll("button")];
}

it("shows the active organization as one row, even when it is the only one", async () => {
  const rows = await renderOrganizations([personal]);
  // The profile header comes first, then the organization row.
  expect(rows.map((row) => row.textContent).slice(1, 3)).toEqual(["Personal", "Settings"]);
});

it("lists organizations in a submenu with the active one checked, then New organization", async () => {
  const onSwitch = vi.fn();
  const onCreate = vi.fn();
  const rows = await renderOrganizations([personal, work], onSwitch, onCreate);
  // The profile header comes first, then the organization row.
  expect(rows.map((row) => row.textContent).slice(1, 3)).toEqual(["Personal", "Settings"]);
  const items = await openOrganizations();
  expect(items.map((item) => item.textContent)).toEqual(["Personal", "Work", "New organization"]);
  expect(items[0]!.getAttribute("aria-current")).toBe("true");
  expect(items[0]!.querySelector("svg")).not.toBeNull();
  expect(items[1]!.hasAttribute("aria-current")).toBe(false);
  expect(items[1]!.querySelector("svg")).toBeNull();
  await act(async () => items[1]!.click());
  expect(onSwitch).toHaveBeenCalledWith(work);
  await act(async () => items[2]!.click());
  expect(onCreate).toHaveBeenCalled();
});

it("shows the other servers as avatars beside the account avatar and switches on click", async () => {
  const list = vi.fn(async () => [
    {
      id: "https://one.example.com",
      serverUrl: "https://one.example.com",
      label: "one.example.com",
      shortLabel: "One",
      initials: "ON",
      accentColor: "#EF4444",
      mode: "existing" as const,
      active: true,
      warm: false,
    },
    {
      id: "https://two.example.com",
      serverUrl: "https://two.example.com",
      label: "two.example.com",
      shortLabel: "Two",
      initials: "TW",
      accentColor: "#3B82F6",
      mode: "existing" as const,
      active: false,
      warm: true,
      face: { name: "Ada", initials: "AD", image: null },
    },
  ]);
  const switchTo = vi.fn(async () => ({ ok: true }));
  const change = vi.fn(async () => {});
  const setFace = vi.fn(async () => {});
  bridge("idle");
  window.rakazoDesktop = {
    ...window.rakazoDesktop!,
    server: {
      change,
      list,
      switchTo,
      setFace,
      onTransition: () => () => {},
      onListChanged: () => () => {},
    },
  };

  await render("Demo User");
  expect(list).toHaveBeenCalledTimes(1);
  expect(setFace).toHaveBeenCalledWith({ name: "Demo User", initials: "DU", image: null });

  const avatars = document.querySelectorAll<HTMLButtonElement>('[data-testid="server-avatar"]');
  expect(avatars).toHaveLength(1);
  expect(avatars[0]!.getAttribute("aria-label")).toBe("Switch to Ada on Two");
  expect(avatars[0]!.textContent).toContain("AD");
  expect(document.querySelector('[data-testid="sidebar-footer"]')!.contains(avatars[0]!)).toBe(
    true,
  );

  await act(async () => avatars[0]!.click());
  expect(switchTo).toHaveBeenCalledWith("https://two.example.com");
});

it("switches to another signed-in account or adds one from the account row", async () => {
  const other = { id: "user-other", name: "Other", email: "other@rakazo.test", image: null };
  const onSwitchAccount = vi.fn();
  const onAddAccount = vi.fn();
  await act(async () =>
    root.render(
      <QueryClientProvider client={new QueryClient()}>
        <DesktopUpdatesProvider>
          <SidebarFooter
            name="Demo User"
            initials="DU"
            email="account@rakazo.test"
            open
            onOpenChange={() => {}}
            onIntegrations={() => {}}
            onSkills={() => {}}
            onArtifacts={() => {}}
            onSettings={() => {}}
            onLogOut={() => {}}
            signingOut={false}
            logOutError={null}
            accounts={[other]}
            onSwitchAccount={onSwitchAccount}
            onAddAccount={onAddAccount}
          />
        </DesktopUpdatesProvider>
      </QueryClientProvider>,
    ),
  );
  expect(document.body.textContent).toContain("Log out of all accounts");
  await act(async () =>
    (document.querySelector('[data-testid="account-menu-header"]') as HTMLElement).click(),
  );
  const menus = document.querySelectorAll('[data-slot="popover-content"]');
  const items = [...menus[menus.length - 1]!.querySelectorAll("button")];
  expect(items.map((item) => item.textContent)).toEqual([
    "Demo Useraccount@rakazo.test",
    "Otherother@rakazo.test",
    "Add another account",
  ]);
  expect(items[0]!.getAttribute("aria-current")).toBe("true");
  await act(async () => items[1]!.click());
  expect(onSwitchAccount).toHaveBeenCalledWith(other);
  await act(async () => items[2]!.click());
  expect(onAddAccount).toHaveBeenCalled();
});

it("lists the desktop app's other servers even where accounts cannot be switched", async () => {
  const onSwitchServer = vi.fn();
  await act(async () =>
    root.render(
      <QueryClientProvider client={new QueryClient()}>
        <DesktopUpdatesProvider>
          <SidebarFooter
            name="Demo User"
            initials="DU"
            email="account@rakazo.test"
            open
            onOpenChange={() => {}}
            onIntegrations={() => {}}
            onSkills={() => {}}
            onArtifacts={() => {}}
            onSettings={() => {}}
            onLogOut={() => {}}
            signingOut={false}
            logOutError={null}
            servers={["https://rakazo.example.test"]}
            onSwitchServer={onSwitchServer}
          />
        </DesktopUpdatesProvider>
      </QueryClientProvider>,
    ),
  );
  await act(async () =>
    (document.querySelector('[data-testid="account-menu-header"]') as HTMLElement).click(),
  );
  const menus = document.querySelectorAll('[data-slot="popover-content"]');
  const items = [...menus[menus.length - 1]!.querySelectorAll("button")];
  expect(items.map((item) => item.textContent)).toEqual([
    "Demo Useraccount@rakazo.test",
    "rakazo.example.test",
  ]);
  await act(async () => items[1]!.click());
  expect(onSwitchServer).toHaveBeenCalledWith("https://rakazo.example.test");
});

it("ends with Quit and stop bots where the desktop app offers it", async () => {
  const onQuitAndStopBots = vi.fn();
  await act(async () =>
    root.render(
      <QueryClientProvider client={new QueryClient()}>
        <DesktopUpdatesProvider>
          <SidebarFooter
            name="Demo User"
            initials="DU"
            open
            onOpenChange={() => {}}
            onIntegrations={() => {}}
            onSkills={() => {}}
            onArtifacts={() => {}}
            onSettings={() => {}}
            onLogOut={() => {}}
            signingOut={false}
            logOutError={null}
            onQuitAndStopBots={onQuitAndStopBots}
          />
        </DesktopUpdatesProvider>
      </QueryClientProvider>,
    ),
  );
  const items = [...document.querySelectorAll('[data-slot="popover-content"] button')];
  expect(items.slice(-2).map((item) => item.textContent)).toEqual([
    "Log out",
    "Quit and stop bots",
  ]);
  await act(async () => (items.at(-1) as HTMLElement).click());
  expect(onQuitAndStopBots).toHaveBeenCalledOnce();
});
