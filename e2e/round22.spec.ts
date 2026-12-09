import { expect, test, type Page } from "@playwright/test";

import { openMore } from "./support/open-more";
import { ORIGIN, STUBBED_PLAN } from "./support/stub-plan";

/**
 * Round 22 behaviours on a phone: a swipe moves between tabs (but not from the map), tapping a stop shows it on the map,
 * and a map popup says how far the place is from you (only when the app knows where you are).
 */
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

async function swipe(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [from] });
  const steps = 6;
  for (let i = 1; i <= steps; i++) {
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps }],
    });
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

async function buildRoute(page: Page, here = false) {
  await page.route("**/api/walk-plan", (route) => route.fulfill({ json: STUBBED_PLAN }));
  await page.route("**/api/nearby", (route) => route.fulfill({ json: { places: [] } }));
  await page.goto("/app?view=plan");
  // Opening "More" before the page has hydrated does not stick: retry until the start fields show.
  await expect(async () => {
    await openMore(page);
    await expect(page.getByPlaceholder("Latitude")).toBeVisible({ timeout: 1_500 });
  }).toPass({ timeout: 60_000 });
  if (here) {
    // The phone's own location as the start: the app now knows where the walker is.
    await page.getByRole("button", { name: "Use my current location" }).click();
    await expect(page.getByPlaceholder("Latitude")).not.toHaveValue("");
  } else {
    await page.getByPlaceholder("Latitude").fill(ORIGIN.lat);
    await page.getByPlaceholder("Longitude").fill(ORIGIN.lng);
  }
  await page.getByRole("button", { name: "Build walking route" }).click();
  await expect(page.getByRole("heading", { name: "Your Walk Plan" })).toBeVisible({ timeout: 15_000 });
}

test("a swipe left on Home goes to Plan; a swipe that starts on the map does not change the tab", async ({ page }) => {
  await page.goto("/app");
  await expect(page.locator("[data-view=home]")).toBeAttached();
  // A swipe before the page has hydrated has no handler yet: retry until it lands.
  await expect(async () => {
    await swipe(page, { x: 330, y: 600 }, { x: 80, y: 604 });
    await expect(page.locator("[data-view=plan]")).toBeAttached({ timeout: 1_500 });
  }).toPass({ timeout: 60_000 });

  await buildRoute(page);
  const box = await page.locator(".tk-plan-map .leaflet-container").boundingBox();
  if (!box) throw new Error("the map is not on screen");
  await swipe(page, { x: box.x + box.width - 30, y: box.y + box.height / 2 }, { x: box.x + 30, y: box.y + box.height / 2 + 4 });
  await expect(page.locator("[data-view=plan]")).toBeAttached();
});

test("tapping a stop picks its row and opens that stop's popup on the map", async ({ page }) => {
  await buildRoute(page);
  const row = page.getByRole("button", { name: /Bauhaus Center/ });
  await expect(row).toHaveAttribute("aria-pressed", "false");
  await row.click();
  await expect(row).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".leaflet-popup")).toContainText("Bauhaus Center");
  // Tapping the same row again unpicks it.
  await row.click();
  await expect(row).toHaveAttribute("aria-pressed", "false");
});

test.describe("with a known position", () => {
  test.use({ geolocation: { latitude: 32.0779, longitude: 34.7742 }, permissions: ["geolocation"] });
  test("an open popup says how far the place is from you", async ({ page }) => {
    await buildRoute(page, true);
    await page.getByRole("button", { name: /Bauhaus Center/ }).click();
    await expect(page.locator(".leaflet-popup").getByTestId("distance-from-you")).toContainText(/\d+ m from you|\d\.\d km from you/);
  });
});

test.describe("without a known position", () => {
  test("an open popup has no distance line", async ({ page }) => {
    await buildRoute(page);
    await page.getByRole("button", { name: /Bauhaus Center/ }).click();
    await expect(page.locator(".leaflet-popup")).toContainText("Bauhaus Center");
    await expect(page.locator(".leaflet-popup").getByTestId("distance-from-you")).toHaveCount(0);
  });
});
