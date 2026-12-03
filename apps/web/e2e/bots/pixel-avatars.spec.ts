import { expect, test } from "@playwright/test";
import { PIXEL_BOT_AVATAR_SETS } from "@rakazo/contracts";
import { captureScreenshot } from "../helpers/helpers";

test.use({ viewport: { width: 1240, height: 900 } });

test("draws every pixel set in each pose and picks one from the style grid", async ({
  page,
}, testInfo) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  for (const theme of ["dark", "light"]) {
    await page.goto(`/e2e/fixtures/pixel-avatars.html?theme=${theme}`);
    const sets = page.getByRole("region", { name: "Pixel sets" });
    await expect(
      sets.locator(".rakazo-pixel-avatar path, .rakazo-pixel-avatar text").first(),
    ).toBeVisible();
    await expect(sets.locator(".rakazo-pixel-avatar")).toHaveCount(
      PIXEL_BOT_AVATAR_SETS.length * 4,
    );
    // Under 24 px nothing moves; full-size working avatars run their loops.
    await expect(
      sets.locator('.rakazo-pixel-avatar[data-motion="true"][data-pose="work"]'),
    ).toHaveCount(PIXEL_BOT_AVATAR_SETS.length);
    await captureScreenshot(page, testInfo, `pixel-avatars-${theme}`);
  }
  const picker = page.getByRole("region", { name: "Style picker" });
  await picker.getByRole("button", { name: "Wraith" }).click();
  await expect(picker.getByRole("button", { name: "Wraith" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(picker.locator(".pxa-wraith").first()).toBeVisible();
  await picker.getByRole("button", { name: "Grin" }).click();
  await expect(
    picker.locator('canvas.rakazo-operator-avatar[data-set="grin"]').first(),
  ).toBeVisible();
  expect(errors).toEqual([]);
});
