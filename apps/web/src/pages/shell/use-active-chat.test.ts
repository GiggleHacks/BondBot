// @vitest-environment jsdom
import type { Bot, Group } from "@rakazo/contracts";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { bondbotFeatures } from "../../lib/preferences/bondbot-features";
import { FIXED_USER_BUBBLE, useActiveChat } from "./use-active-chat";

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  localStorage.clear();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

function probeActiveChat(props: {
  botId?: string;
  groupId?: string;
  bots: Bot[];
  groups: Group[];
}) {
  let result: ReturnType<typeof useActiveChat> | undefined;
  function Probe() {
    result = useActiveChat({
      botId: props.botId,
      groupId: props.groupId,
      startChat: undefined,
      bots: props.bots,
      groups: props.groups,
      now: 0,
    });
    return null;
  }
  act(() => root.render(createElement(Probe)));
  return result!;
}

const makeBot = (id: string, color: string) =>
  ({
    id,
    name: id,
    color,
    status: "idle",
    unread: false,
    updatedAt: new Date(0).toISOString(),
  }) as unknown as Bot;

it("uses the same universal user bubble color regardless of bot color or group chat", () => {
  expect(bondbotFeatures.botTintedBubbles.get()).toBe(false);
  const orange = makeBot("bot-orange", "#FF781C");
  const green = makeBot("bot-green", "#22C55E");
  const group = {
    id: "group-1",
    name: "Team",
    members: [],
    unread: false,
    updatedAt: new Date(0).toISOString(),
  } as unknown as Group;

  expect(
    probeActiveChat({ botId: orange.id, bots: [orange, green], groups: [group] }).userBubble,
  ).toEqual(FIXED_USER_BUBBLE);
  expect(
    probeActiveChat({ botId: green.id, bots: [orange, green], groups: [group] }).userBubble,
  ).toEqual(FIXED_USER_BUBBLE);
  expect(
    probeActiveChat({ groupId: group.id, bots: [orange, green], groups: [group] }).userBubble,
  ).toEqual(FIXED_USER_BUBBLE);
  expect(probeActiveChat({ bots: [], groups: [] }).userBubble).toBeUndefined();
});
