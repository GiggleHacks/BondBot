// @vitest-environment jsdom
import { act, createRef } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("../../../components/call/CallCard", () => ({
  CallReturnBar: () => null,
}));
vi.mock("../../../components/theme-backdrop/ThemeBackdrop", () => ({
  ThemeBackdrop: () => null,
}));
vi.mock("./chat-find-bar", () => ({
  ChatFindBar: () => null,
}));
vi.mock("./message-pins", () => ({
  MessagePinsProvider: ({ children }: { children: React.ReactNode }) => children,
}));

import { ChatColumn } from "./chat-column";

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

it("keeps min-w-0 on the chat column so wide chat content cannot push the computer preview off screen", () => {
  const findInputRef = createRef<HTMLInputElement>();
  act(() => {
    root.render(
      <ChatColumn
        drawerOpen={false}
        covered={false}
        findOpen={false}
        findInputRef={findInputRef}
        onCloseFind={() => undefined}
        header={<div data-testid="header" />}
        composer={<div data-testid="composer" />}
      >
        <div data-testid="transcript-host">chat</div>
      </ChatColumn>,
    );
  });

  const main = container.querySelector<HTMLElement>('main[data-space-switch="main"]');
  expect(main).not.toBeNull();
  expect(main?.className.split(/\s+/)).toEqual(
    expect.arrayContaining(["flex", "flex-1", "min-w-0", "min-h-0"]),
  );

  const innerColumn = container.querySelector<HTMLElement>(
    '[data-testid="chat-top-fade"]',
  )?.parentElement;
  expect(innerColumn?.className.split(/\s+/)).toEqual(
    expect.arrayContaining(["flex", "flex-1", "min-w-0", "min-h-0"]),
  );
});
