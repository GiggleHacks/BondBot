import { expect, test } from "@playwright/test";
import {
  captureScreenshot,
  completeOnboarding,
  createBotFromPicker,
  rpc,
  signup,
} from "../helpers/helpers";

test("Stop all ends every bot's run at once", async ({ page }, testInfo) => {
  await signup(page, `stop-all-${Date.now()}@rakazo.test`, "password12", "Stop All");
  await completeOnboarding(page);
  await createBotFromPicker(page, { name: "Second Bot" });
  await expect(page.getByTestId("stop-all")).toHaveCount(0);

  const bots = await rpc<{ id: string; status: string }[]>(page, "bots/list", {});
  for (const bot of bots) {
    await rpc(page, "threads/send", {
      botId: bot.id,
      clientNonce: `stop-all-${bot.id}`,
      text: "keep working until I stop you",
    });
  }
  const working = async () =>
    (await rpc<{ status: string }[]>(page, "bots/list", {})).filter((bot) => bot.status !== "idle")
      .length;
  await expect.poll(working, { timeout: 30_000 }).toBe(bots.length);

  const stopAll = page.getByTestId("stop-all");
  await expect(stopAll).toBeVisible();
  await captureScreenshot(page, testInfo, "stop-all");
  await stopAll.click();
  await expect(stopAll).toHaveCount(0, { timeout: 30_000 });
  await expect.poll(working, { timeout: 30_000 }).toBe(0);
});
