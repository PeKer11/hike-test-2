import { expect, test } from "@playwright/test";

/**
 * Home (round 34 look): no hero photo any more. The greeting, the plan strip and the tab bar fit the phone widths
 * without sideways scroll, and the plan strip is the one action block.
 */
for (const width of [390, 360]) {
  test.describe(`phone ${width}`, () => {
    test.use({ viewport: { width, height: 800 }, deviceScaleFactor: 2 });

    test("shows the greeting and the plan strip, no sideways scroll", async ({ page }) => {
      await page.goto("/app");
      await page.locator("[data-view=home] .r33-hello").waitFor();
      await expect(page.locator("[data-view=home] section.r33-strip button").first()).toBeVisible();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow).toBeLessThanOrEqual(0);
    });
  });
}
