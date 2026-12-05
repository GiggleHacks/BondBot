// @vitest-environment jsdom

import type { Bot, Group, Space } from "@rakazo/contracts";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatMenuState } from "../chat/chat-context-menu";
import type { DirectFileTarget } from "../composer/use-composer-actions";
import { SidebarRoster } from "./sidebar-roster";
import { sidebarGroupsForSpaces } from "./space-sidebar";

vi.mock("@lingui/react/macro", () => ({
  Trans: ({ children }: { children: ReactNode }) => <>{children}</>,
  useLingui: () => ({
    t: (parts: TemplateStringsArray, ...vals: unknown[]) =>
      parts.reduce((acc, part, idx) => acc + part + (vals[idx] ?? ""), ""),
  }),
}));

vi.mock("@lingui/core/macro", () => ({
  t: (parts: TemplateStringsArray, ...vals: unknown[]) =>
    parts.reduce((acc, part, idx) => acc + part + (vals[idx] ?? ""), ""),
  plural: (count: number, forms: { one?: string; other: string }) =>
    (count === 1 && forms.one ? forms.one : forms.other).replace("#", String(count)),
}));

vi.mock("@rakazo/ui-web", () => ({
  BotAvatar: ({ identity }: { identity: string }) => <span data-avatar={identity} />,
  GroupAvatar: () => <span data-group-avatar="true" />,
  Button: ({ children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button type="button" {...props}>
      {children}
    </button>
  ),
  Collapsible: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  CollapsibleContent: ({ children, className }: { children: ReactNode; className?: string }) => (
    <div className={className}>{children}</div>
  ),
  CollapsibleTrigger: ({ children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button type="button" {...props}>
      {children}
    </button>
  ),
  ContextMenu: ({ children }: { children: ReactNode }) => <>{children}</>,
  ContextMenuContent: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  ContextMenuItem: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  ContextMenuTrigger: ({
    children,
    render: _render,
    ...props
  }: React.ButtonHTMLAttributes<HTMLButtonElement> & { render?: ReactNode }) => (
    <button type="button" {...props}>
      {children}
    </button>
  ),
  Tooltip: ({ children }: { children: ReactNode }) => <>{children}</>,
  TooltipContent: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  TooltipTrigger: ({ render }: { render: ReactNode }) => <>{render}</>,
}));

vi.mock("../chat/chat-context-menu", () => ({
  ChatMenu: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

vi.mock("./stop-all-button", () => ({
  StopAllButton: () => null,
}));

function makeBot(id: string, name: string, pinned = false): Bot {
  return {
    id,
    spaceId: "space-1",
    name,
    color: "blue",
    pinned,
    sectionId: null,
    unread: false,
    unreadCount: 0,
    status: "idle",
    modelProvider: "anthropic",
    modelId: "claude-sonnet-4-5",
    notifyOnFinish: true,
    archivedAt: null,
  } as unknown as Bot;
}

function makeGroup(id: string, name: string): Group {
  return {
    id,
    spaceId: "space-1",
    name,
    pinned: false,
    sectionId: null,
    unread: false,
    unreadCount: 0,
    members: [],
    archivedAt: null,
  } as unknown as Group;
}

function dispatchDrag(
  target: EventTarget,
  type: string,
  dataTransfer?: Omit<Partial<DataTransfer>, "files" | "items"> & {
    files?: File[];
    items?: never[];
  },
  relatedTarget?: EventTarget | null,
) {
  const event = new Event(type, { bubbles: true, cancelable: true });
  if (dataTransfer) {
    Object.defineProperty(event, "dataTransfer", {
      value: {
        types: dataTransfer.types ?? [],
        dropEffect: "none",
        ...dataTransfer,
        items: (dataTransfer.items ?? []) as unknown as DataTransferItemList,
        files: (dataTransfer.files ?? []) as unknown as FileList,
      },
    });
  } else {
    Object.defineProperty(event, "dataTransfer", { value: null });
  }
  if (relatedTarget !== undefined) {
    Object.defineProperty(event, "relatedTarget", { value: relatedTarget });
  }
  act(() => {
    target.dispatchEvent(event);
  });
  return event;
}

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    media: "",
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  }));
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

function renderRoster({
  draggedBotId = null,
  applyRosterDrop = vi.fn(),
  onDropFilesOnChat = vi.fn(),
}: {
  draggedBotId?: string | null;
  applyRosterDrop?: ReturnType<typeof vi.fn>;
  onDropFilesOnChat?: (target: DirectFileTarget, files: FileList) => void;
} = {}) {
  const bots = [makeBot("b1", "Alpha", true), makeBot("b2", "Beta"), makeBot("b3", "Gamma")];
  const groups = [makeGroup("g1", "Team Room")];
  const spaces: Space[] = [
    {
      id: "space-1",
      name: "Main",
      bots,
      groups,
      botSections: [],
    } as unknown as Space,
  ];
  const sidebarGroups = sidebarGroupsForSpaces(spaces, "");
  act(() => {
    root.render(
      <SidebarRoster
        sidebarGroups={sidebarGroups}
        collapsedSidebarSections={new Set()}
        bootstrapMe={{ spaceId: "space-1" }}
        botSections={[]}
        spaces={spaces}
        rosterDropKey={null}
        setRosterDropKey={vi.fn()}
        rosterDropAction={() => (draggedBotId ? { action: "reorder", targetBotId: "b3" } : null)}
        applyRosterDrop={applyRosterDrop as never}
        openSpaceChat={vi.fn()}
        openSpaceSettings={vi.fn()}
        setRenameSectionTarget={vi.fn()}
        setDeleteSectionTarget={vi.fn()}
        toggleSidebarSection={vi.fn()}
        inGroup={false}
        active={bots[0]}
        selectedBotIds={new Set(["b1"])}
        activeGroup={undefined}
        botsSidebarDensity="comfortable"
        dismissedRunErrorIds={new Set()}
        displayedRunError={null}
        draggedBotId={draggedBotId}
        setDraggedBotId={vi.fn()}
        chatMenu={{} as ChatMenuState}
        reorderRosterBot={vi.fn()}
        activeSnapshot={null}
        onDropFilesOnChat={onDropFilesOnChat}
      />,
    );
  });
}

describe("SidebarRoster file drop", () => {
  it("highlights a bot row on external file drag and sends dropped files immediately", () => {
    const onDropFilesOnChat = vi.fn();
    renderRoster({ onDropFilesOnChat });

    const betaButton = container.querySelector<HTMLButtonElement>('[data-roster-bot-id="b2"]')!;
    const betaName = betaButton.querySelector("[data-roster-bot-name]")!;
    const file = new File(["hello"], "notes.txt", { type: "text/plain" });
    const fileDrag = { types: ["Files"], items: [], files: [file] };

    const overEvent = dispatchDrag(betaButton, "dragover", fileDrag);
    expect(overEvent.defaultPrevented).toBe(true);
    expect(
      (overEvent as unknown as { dataTransfer: { dropEffect: string } }).dataTransfer.dropEffect,
    ).toBe("copy");
    expect(betaButton.getAttribute("data-file-drop")).toBe("true");

    // Moving onto a child inside the same row does not drop the highlight.
    dispatchDrag(betaButton, "dragleave", fileDrag, betaName);
    expect(betaButton.getAttribute("data-file-drop")).toBe("true");

    // Moving to a sibling bot keeps the new bot highlighted even in the same tick.
    const gammaButton = container.querySelector<HTMLButtonElement>('[data-roster-bot-id="b3"]')!;
    dispatchDrag(gammaButton, "dragenter", fileDrag);
    dispatchDrag(betaButton, "dragleave", fileDrag, gammaButton);
    expect(betaButton.getAttribute("data-file-drop")).toBeNull();
    expect(gammaButton.getAttribute("data-file-drop")).toBe("true");

    // Dropping a text file on Gamma triggers auto-send and clears the highlight.
    const dropEvent = dispatchDrag(gammaButton, "drop", fileDrag);
    expect(dropEvent.defaultPrevented).toBe(true);
    expect(gammaButton.getAttribute("data-file-drop")).toBeNull();
    expect(onDropFilesOnChat).toHaveBeenCalledTimes(1);
    expect(onDropFilesOnChat).toHaveBeenCalledWith(
      {
        kind: "bot",
        id: "b3",
        spaceId: "space-1",
        name: "Gamma",
        notifyOnFinish: true,
      },
      [file],
    );
  });

  it("supports dropping files onto pinned bot tiles and group rows", () => {
    const onDropFilesOnChat = vi.fn();
    renderRoster({ onDropFilesOnChat });

    const pinnedBot = container.querySelector<HTMLButtonElement>('[data-roster-bot-id="b1"]')!;
    const groupRow = container.querySelector<HTMLButtonElement>('[data-roster-group-row="g1"]')!;
    const file = new File(["hi"], "readme.txt", { type: "text/plain" });
    const fileDrag = { types: ["Files"], items: [], files: [file] };

    dispatchDrag(pinnedBot, "drop", fileDrag);
    dispatchDrag(groupRow, "drop", fileDrag);

    expect(onDropFilesOnChat).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ kind: "bot", id: "b1", name: "Alpha" }),
      [file],
    );
    expect(onDropFilesOnChat).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ kind: "group", id: "g1", name: "Team Room" }),
      [file],
    );
  });

  it("ignores in-page drags and keeps bot reordering working", () => {
    const onDropFilesOnChat = vi.fn();
    const applyRosterDrop = vi.fn();
    renderRoster({ draggedBotId: null, applyRosterDrop, onDropFilesOnChat });

    const betaButton = container.querySelector<HTMLButtonElement>('[data-roster-bot-id="b2"]')!;
    const img = document.createElement("img");
    container.append(img);
    const file = new File(["img"], "pic.png", { type: "image/png" });
    const dragData = { types: ["Files"], items: [], files: [file] };

    dispatchDrag(img, "dragstart", dragData);
    dispatchDrag(betaButton, "dragenter", dragData);
    expect(betaButton.getAttribute("data-file-drop")).toBeNull();
    dispatchDrag(betaButton, "drop", dragData);
    expect(onDropFilesOnChat).not.toHaveBeenCalled();

    dispatchDrag(img, "dragend", dragData);
    applyRosterDrop.mockClear();

    renderRoster({ draggedBotId: "b2", applyRosterDrop, onDropFilesOnChat });
    const gammaButton = container.querySelector<HTMLButtonElement>('[data-roster-bot-id="b3"]')!;
    dispatchDrag(gammaButton, "drop", dragData);
    expect(onDropFilesOnChat).not.toHaveBeenCalled();
    expect(applyRosterDrop).toHaveBeenCalledTimes(1);
  });
});
