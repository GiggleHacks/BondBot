import { expect, test } from "@playwright/test";
import { CHARACTER_BOT_AVATAR_SETS } from "@rakazo/contracts";
import { captureScreenshot } from "../helpers/helpers";

test.use({ viewport: { width: 1240, height: 900 } });

test("draws every character set in each pose and picks one from the style grid", async ({
  page,
}, testInfo) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  for (const theme of ["dark", "light"]) {
    await page.goto(`/e2e/fixtures/pixel-avatars.html?theme=${theme}`);
    const sets = page.getByRole("region", { name: "Character sets" });
    const avatars = sets.locator(".rakazo-character-avatar");
    const avatarCount = CHARACTER_BOT_AVATAR_SETS.length * 4;
    await expect(avatars).toHaveCount(avatarCount);
    // The clip rectangle in <defs> is not drawn. Check the visible art inside each pose.
    await expect(
      avatars.filter({ has: page.locator(".char-pose :is(path, rect, circle, ellipse):visible") }),
    ).toHaveCount(avatarCount);
    // At 24px+ full sets animate unless reduced motion is active; working avatars expose data-working.
    await expect(
      sets.locator('.rakazo-character-avatar[data-motion="true"][data-working="true"]'),
    ).toHaveCount(CHARACTER_BOT_AVATAR_SETS.length);
    await captureScreenshot(page, testInfo, `character-avatars-${theme}`);
  }
  const picker = page.getByRole("region", { name: "Style picker" });
  await picker.getByRole("button", { name: "Cipher" }).click();
  await expect(picker.getByRole("button", { name: "Cipher" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(picker.locator('.rakazo-character-avatar[data-set="hoodie"]').first()).toBeVisible();
  await picker.getByRole("button", { name: "Flamingo" }).click();
  await expect(picker.locator('.rakazo-character-avatar[data-set="lounge"]').first()).toBeVisible();
  expect(errors).toEqual([]);
});
