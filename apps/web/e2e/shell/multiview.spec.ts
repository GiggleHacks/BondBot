import { expect, test } from "@playwright/test";
import {
  activeBotId,
  captureScreenshot,
  completeOnboarding,
  createNamedBot,
  openBotPanel,
  rpc,
  signup,
} from "../helpers/helpers";

test("Multiview resizes its chats and offers chat columns without reloading screens", async ({
  page,
}, testInfo) => {
  await signup(page, `multiview-${Date.now()}@rakazo.test`, "password12", "Multi View");
  await completeOnboarding(page);
  const chiefId = activeBotId(page);
  await createNamedBot(page, "Scout", { computerMode: "dedicated" });
  await rpc(page, "computer/boot", { botId: chiefId });
  await page.goto(`/app/${chiefId}`);

  // A sleeping bot is marked in the sidebar; one with its computer on is not.
  const rows = page.getByTestId("bots-sidebar");
  await expect(rows.locator("[data-roster-bot-id]").filter({ hasText: "Scout" })).toContainText(
    "Scout",
  );
  await expect(rows.getByTestId("bot-asleep")).toHaveCount(1);

  // The bot panel reads the running computer's usage faintly under the name.
  await openBotPanel(page);
  await expect(page.getByTestId("bot-usage")).toHaveText("RAM1.2 GBCPU8%");
  await captureScreenshot(page, testInfo, "bot-panel-usage-and-sleeping-bot");
  await page.getByTestId("bot-settings-trigger").click();

  await page.getByTestId("multiview-toggle").click();
  const workspace = page.getByTestId("multiview-workspace");
  const screen = workspace.getByTestId(`multiview-screen-${chiefId}`);
  const frame = screen.locator("iframe");
  await expect(frame).toBeVisible({ timeout: 30_000 });
  await frame.evaluate((node) => node.setAttribute("data-same-frame", "yes"));
  await captureScreenshot(page, testInfo, "multiview-screens");

  const height = async () => (await screen.boundingBox())!.height;
  const before = await height();
  const divider = workspace.getByTestId(`multiview-divider-${chiefId}`);
  await divider.hover();
  await page.mouse.wheel(0, -200);
  await expect.poll(height).toBeLessThan(before - 100);

  const grip = divider.getByRole("separator");
  const box = (await grip.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y - 600, { steps: 8 });
  await page.mouse.up();
  // The screen keeps a usable height however far the divider is pulled.
  await expect.poll(height).toBeLessThan(120);
  expect(await height()).toBeGreaterThanOrEqual(96);
  await expect(workspace.getByRole("textbox", { name: "Message Chief" })).toBeInViewport();
  await captureScreenshot(page, testInfo, "multiview-screens-chat-tall");

  await workspace.getByRole("button", { name: "Large chats" }).click();
  await expect(frame).toHaveAttribute("data-same-frame", "yes");
  const small = (await screen.boundingBox())!;
  const tile = (await workspace.getByTestId(`multiview-tile-${chiefId}`).boundingBox())!;
  expect(small.width).toBeLessThan(tile.width / 2);
  expect(tile.x + tile.width - (small.x + small.width)).toBeLessThan(20);
  await expect(workspace.getByRole("separator")).toHaveCount(0);
  await captureScreenshot(page, testInfo, "multiview-chats");

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(screen).toBeVisible();
  await captureScreenshot(page, testInfo, "multiview-chats-phone");

  // Text only closes every screen and leaves the chats.
  await workspace.getByRole("button", { name: "Text only" }).click();
  await expect(workspace.locator("iframe")).toHaveCount(0);
  await expect(workspace.getByRole("textbox", { name: "Message Chief" })).toBeInViewport();
  await captureScreenshot(page, testInfo, "multiview-text-phone");
  await page.setViewportSize({ width: 1280, height: 800 });
  await captureScreenshot(page, testInfo, "multiview-text");

  // One screen can also be closed on its own, and stays closed.
  await workspace.getByRole("button", { name: "Large screens" }).click();
  await expect(frame).toBeVisible({ timeout: 30_000 });
  await workspace.getByRole("button", { name: "Close screen of Chief" }).click();
  await expect(screen).toHaveCount(0);
  await expect(workspace.getByTestId(`multiview-divider-${chiefId}`)).toHaveCount(0);
  await captureScreenshot(page, testInfo, "multiview-one-screen-closed");
  await page.reload();
  await expect(workspace.getByRole("textbox", { name: "Message Chief" })).toBeVisible();
  await expect(screen).toHaveCount(0);
  await workspace.getByRole("button", { name: "Show screen of Chief" }).click();
  await expect(frame).toBeVisible({ timeout: 30_000 });
});

test("four large screens sit in columns, each above a chat that sets how much screen shows", async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await signup(page, `multiview-columns-${Date.now()}@rakazo.test`, "password12", "Multi View");
  await completeOnboarding(page);
  const chiefId = activeBotId(page);
  for (const name of ["Scout", "Pilot", "Atlas"]) await createNamedBot(page, name);
  await rpc(page, "computer/boot", { botId: chiefId });
  await page.goto(`/app/${chiefId}`);

  await page.getByTestId("multiview-toggle").click();
  const workspace = page.getByTestId("multiview-workspace");
  await workspace.getByRole("button", { name: "4", exact: true }).click();
  await workspace.getByRole("button", { name: "Switch to 4 columns" }).click();

  const tile = workspace.getByTestId(`multiview-tile-${chiefId}`);
  const screen = workspace.getByTestId(`multiview-screen-${chiefId}`);
  await expect(screen.locator("iframe")).toBeVisible({ timeout: 30_000 });
  const tileBox = (await tile.boundingBox())!;
  const screenBox = (await screen.boundingBox())!;
  // Four across, the screen spans its column at the top at the screen's own shape.
  expect(tileBox.width).toBeLessThan(1600 / 3);
  expect(Math.abs(screenBox.width - tileBox.width)).toBeLessThan(4);
  expect(Math.abs(screenBox.height - screenBox.width / 1.6)).toBeLessThan(4);
  await expect(workspace.getByRole("textbox", { name: "Message Chief" })).toBeInViewport();
  await captureScreenshot(page, testInfo, "multiview-four-columns");

  // Pulling the divider up leaves less screen and more chat.
  const grip = workspace.getByTestId(`multiview-divider-${chiefId}`).getByRole("separator");
  const box = (await grip.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y - 120, { steps: 6 });
  await page.mouse.up();
  await expect
    .poll(async () => (await screen.boundingBox())!.height)
    .toBeLessThan(screenBox.height - 80);
  await captureScreenshot(page, testInfo, "multiview-four-columns-small-screens");

  // Let go a few pixels short of a neighbour's divider and it clicks into line with it.
  const neighbor = workspace.locator("[data-multiview-divider]").nth(1);
  const line = (await neighbor.boundingBox())!.y;
  const pulled = (await grip.boundingBox())!;
  const divider = workspace.getByTestId(`multiview-divider-${chiefId}`);
  const offset = pulled.y - (await divider.boundingBox())!.y;
  await page.mouse.move(pulled.x + pulled.width / 2, pulled.y + pulled.height / 2);
  await page.mouse.down();
  await page.mouse.move(pulled.x + pulled.width / 2, line + offset + pulled.height / 2 - 7, {
    steps: 6,
  });
  await page.mouse.up();
  await expect
    .poll(async () => Math.abs((await divider.boundingBox())!.y - line))
    .toBeLessThan(1.5);
  await captureScreenshot(page, testInfo, "multiview-snapped-level");

  // Clicked onto a neighbour that sizes itself, it stays level when the window changes.
  const gap = async () =>
    Math.abs((await divider.boundingBox())!.y - (await neighbor.boundingBox())!.y);
  await page.setViewportSize({ width: 1300, height: 900 });
  await expect.poll(gap).toBeLessThan(1.5);

  // A divider left elsewhere goes back to sizing itself on a double-click.
  await grip.press("ArrowUp");
  await grip.press("ArrowUp");
  await expect.poll(gap).toBeGreaterThan(20);
  await grip.dblclick();
  await expect.poll(gap).toBeLessThan(1.5);
  await page.setViewportSize({ width: 1600, height: 900 });

  // It is remembered with the Space's layout.
  const stored = await page.evaluate(() =>
    Object.keys(localStorage)
      .filter((key) => key.startsWith("bondbot.multiview:"))
      .map((key) => JSON.parse(localStorage.getItem(key)!).fourLayout),
  );
  expect(stored).toContain("columns");
});

test("Multiview acts on the bot each tile shows, even with four over plain HTTP", async ({
  page,
}) => {
  await signup(page, `multiview-tiles-${Date.now()}@rakazo.test`, "password12", "Multi View");
  await completeOnboarding(page);
  const chiefId = activeBotId(page);
  const scoutId = await createNamedBot(page, "Scout");
  for (const name of ["Pilot", "Atlas"]) await createNamedBot(page, name);
  await rpc(page, "computer/boot", { botId: scoutId });
  await page.goto(`/app/${chiefId}`);
  const composer = page.locator('textarea[name="chat-message"]');
  await composer.fill("keep working until I stop you");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Stop", exact: true })).toBeVisible({
    timeout: 30_000,
  });
  await page.getByTestId("multiview-toggle").click();
  const workspace = page.getByTestId("multiview-workspace");
  await workspace.getByRole("button", { name: "4", exact: true }).click();

  // A reply arrives live in its tile, and watching it there reads it.
  const read = page.waitForRequest(
    (request) =>
      request.url().includes("/rpc/threads/markRead") &&
      Boolean(request.postData()?.includes(scoutId)),
    { timeout: 30_000 },
  );
  const box = workspace.getByRole("textbox", { name: "Message Scout" });
  await box.fill("hello there");
  await box.press("Enter");
  const tile = workspace.getByTestId(`multiview-tile-${scoutId}`);
  await expect(tile.getByText("done. i handled: hello there")).toBeVisible({ timeout: 30_000 });
  await read;
  const row = page.getByTestId("bots-sidebar").locator("[data-roster-bot-id]");
  await expect(row.filter({ hasText: "Scout" })).not.toContainText("(unread)");

  // Four live tiles leave the browser a connection for everything else.
  expect(await page.evaluate(async () => (await fetch("/", { cache: "no-store" })).ok)).toBe(true);

  // An unsent message is still there after leaving.
  await box.fill("not sent yet");
  await workspace.getByTestId("exit-multiview").click();
  await page.getByTestId("multiview-toggle").click();
  await expect(box).toHaveValue("not sent yet");

  // Full screen from an idle bot's tile offers no Stop for the chat behind it.
  await workspace.getByRole("button", { name: "Maximize Scout" }).click();
  await expect(page.getByTestId("computer-viewport")).toBeVisible();
  const stop = page.getByTestId("computer-overlay-stop");
  await expect(stop).toHaveCount(0);
  await page.getByRole("button", { name: "Close computer" }).click();

  // Once that bot works, its Stop stops it and not the chat behind.
  await box.fill("keep working until I stop you");
  await box.press("Enter");
  await workspace.getByRole("button", { name: "Maximize Scout" }).click();
  const stopping = page.waitForRequest((request) => request.url().includes("/rpc/threads/stop"));
  await stop.click({ timeout: 30_000 });
  expect((await stopping).postData()).toContain(scoutId);
});
