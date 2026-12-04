import { expect, test } from "@playwright/test";
import {
  captureScreenshot,
  completeOnboarding,
  openUserSettings,
  signup,
} from "../helpers/helpers";

test("bot style stays available when bootstrap omits the saved preference", async ({
  page,
}, testInfo) => {
  await page.route("**/rpc/bootstrap", async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    delete body.json.me.botAvatarSet;
    await route.fulfill({ response, json: body });
  });
  await signup(page, `bot-style-${Date.now()}@rakazo.test`, "password12", "Tester");
  await completeOnboarding(page);
  const settings = await openUserSettings(page);
  const picker = settings.getByTestId("bot-style-select");
  const gallery = page.getByTestId("bot-style-gallery");
  const choose = async (name: string) => {
    await picker.click();
    await gallery.getByRole("button", { name, exact: true }).click();
    await expect(gallery).toBeHidden();
    await expect(picker).toContainText(name);
  };
  await expect(picker).toContainText("Original");
  await picker.click();
  await captureScreenshot(page, testInfo, "bot-style-gallery");
  await page.keyboard.press("Escape");
  await expect(gallery).toBeHidden();
  await expect(settings).toBeVisible();
  await choose("BondBot");
  await choose("Original");
  await captureScreenshot(page, testInfo, "bot-style-original");
  await page.unroute("**/rpc/bootstrap");
  await page.reload();
  await openUserSettings(page);
  await expect(page.getByTestId("bot-style-select")).toContainText("Original");
});
