import { expect, test, type Page } from "@playwright/test";

import { appErrors, watchConsole } from "./support/console-watch";
import { openMore } from "./support/open-more";
import { openWalkDetails } from "./support/open-walk-details";
import { STUBBED_PLAN } from "./support/stub-plan";

/**
 * Phone feedback 2026-11-25 (docs/WALK-SHEET-COLLAPSE-PLAN-2026-11-25.md): with the chat open the sheet took most of the
 * screen and could not be dragged down. The sheet has three states: peek (deck, numbers, credits: the map keeps the
 * screen), half (Ask, End walk, coming up, at most 45% of the map section), full (the same, as tall as it goes).
 * The chat is separate from the sheet: it covers the screen or it is closed.
 */

async function startWalk(page: Page) {
  await page.route("**/api/walk-plan", (route) => route.fulfill({ json: STUBBED_PLAN }));
  await page.route("**/api/nearby", (route) => route.fulfill({ json: { places: [] } }));
  await page.goto("/app?view=plan");
  await openMore(page);
  await page.getByPlaceholder("Latitude").fill("32.0779");
  await page.getByPlaceholder("Longitude").fill("34.7742");
  await page.getByRole("button", { name: "Build walking route" }).click();
  await expect(page.getByRole("heading", { name: "Your Walk Plan" })).toBeVisible({ timeout: 15_000 });
  await page.getByLabel(/Simulate this walk/).check();
  await page.getByRole("button", { name: "Start Walk" }).click();
  await expect(page.getByTestId("walk-hud")).toBeVisible();
}

/** The sheet's height as a share of the walk section it sits in. */
async function share(page: Page) {
  return page.getByTestId("walk-hud").evaluate((el) => {
    const section = el.closest("section")!;
    return { sheet: el.getBoundingClientRect().height, section: section.getBoundingClientRect().height };
  });
}

const handle = (page: Page) => page.getByRole("button", { name: "Expand or collapse" });

for (const viewport of [
  { width: 390, height: 844 },
  { width: 600, height: 980 },
]) {
  test(`the sheet gives the map the screen at peek and stays within its caps (${viewport.width}x${viewport.height})`, async ({ page }) => {
    // From 768px the sheet floats and keeps its own sizes; these are phone widths.
    await page.setViewportSize(viewport);
    const watch = watchConsole(page);
    await startWalk(page);
    const hud = page.getByTestId("walk-hud");

    await expect(hud).toHaveAttribute("data-sheet", "peek");
    const peek = await share(page);
    expect(peek.sheet / peek.section).toBeLessThanOrEqual(0.32);
    await expect(page.getByRole("button", { name: "End walk" })).toHaveCount(0);

    await handle(page).click();
    await expect(hud).toHaveAttribute("data-sheet", "half");
    const half = await share(page);
    expect(half.sheet / half.section).toBeLessThanOrEqual(0.45 + 0.01);
    expect(half.sheet).toBeGreaterThan(peek.sheet);

    await page.getByRole("button", { name: /^Ask/ }).click();
    const screenBox = (await page.getByTestId("walk-chat-screen").boundingBox())!;
    expect(Math.abs(screenBox.height - viewport.height)).toBeLessThanOrEqual(2);
    expect(Math.abs(screenBox.width - viewport.width)).toBeLessThanOrEqual(2);
    // The phone's Back returns to the walk's map, not to an earlier page.
    await page.goBack();
    await expect(page.getByTestId("walk-chat")).toHaveCount(0);
    await expect(hud).toBeVisible();

    await openWalkDetails(page);
    await expect(page.getByRole("button", { name: "Back to walk" })).toBeVisible();
    await page.goBack();
    await expect(page.getByRole("button", { name: "Back to walk" })).toBeHidden();
    await expect(hud).toBeVisible();

    console.log(`MEASURE ${viewport.width}x${viewport.height} section=${Math.round(half.section)} peek=${Math.round((100 * peek.sheet) / peek.section)}% half=${Math.round((100 * half.sheet) / half.section)}%`);
    expect(appErrors(watch)).toEqual([]);
  });
}

test.describe("touch", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  test("a finger on the header or on the numbers drags the sheet between peek, half and full", async ({ page }) => {
    await startWalk(page);
    const hud = page.getByTestId("walk-hud");
    const cdp = await page.context().newCDPSession(page);

    /** One finger down on the given part of the sheet, moved `dy` px slowly, lifted. */
    async function swipe(testId: string, dy: number) {
      const box = (await page.getByTestId(testId).boundingBox())!;
      const x = box.x + box.width / 2;
      const y = box.y + box.height / 2;
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
      for (let i = 1; i <= 10; i += 1) {
        await page.waitForTimeout(60);
        await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y + (dy * i) / 10 }] });
      }
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await page.waitForTimeout(400);
    }

    const section = (await share(page)).section;
    const peek = (await share(page)).sheet;
    const toHalf = Math.round(section * 0.45 - peek);

    // The numbers were a dead zone: an upward drag from them did nothing.
    await swipe("walk-stats", -toHalf);
    await expect(hud).toHaveAttribute("data-sheet", "half");
    await swipe("walk-turn-deck", -Math.round(section * 0.4));
    await expect(hud).toHaveAttribute("data-sheet", "full");
    await swipe("walk-turn-deck", Math.round(section * 0.4));
    await expect(hud).toHaveAttribute("data-sheet", "half");
    await swipe("walk-turn-deck", Math.round(section * 0.35));
    await expect(hud).toHaveAttribute("data-sheet", "peek");
  });
});
