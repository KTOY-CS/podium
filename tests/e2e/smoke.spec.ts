/**
 * End-to-end smoke test for Podium (demo mode on http://localhost:4173).
 *
 * Run with Playwright once installed:
 *   npx playwright test tests/e2e/smoke.spec.ts
 *
 * Expects the server/preview running in demo mode on port 4173.
 */
// @ts-ignore — @playwright/test is an optional e2e runner dependency
import { test, expect } from "@playwright/test";

interface ConsoleMessageLike {
  type(): string;
  text(): string;
}

interface LocatorLike {
  first(): LocatorLike;
  count(): Promise<number>;
  isVisible(): Promise<boolean>;
  click(options?: { timeout?: number }): Promise<void>;
  waitFor(options?: { state?: string; timeout?: number }): Promise<void>;
}

interface PageLike {
  on(event: "console", listener: (msg: ConsoleMessageLike) => void): void;
  on(event: "pageerror", listener: (err: Error) => void): void;
  goto(url: string, options?: { waitUntil?: string }): Promise<unknown>;
  getByRole(
    role: string,
    options?: { name?: string | RegExp }
  ): LocatorLike;
  locator(selector: string): LocatorLike;
  waitForTimeout(ms: number): Promise<void>;
}

const BASE_URL = process.env.PODIUM_E2E_URL || "http://localhost:4173";

test.use({
  baseURL: BASE_URL,
  permissions: ["microphone", "camera"],
  launchOptions: {
    args: [
      "--use-fake-ui-for-media-stream",
      "--use-fake-device-for-media-stream",
    ],
  },
});

test("Setup -> Stage (?speed=4) -> green card -> bubble -> End -> Q&A -> Judges' Panel Skip -> Review", async ({
  page,
}: {
  page: PageLike;
}) => {
  test.setTimeout(90_000);

  const consoleErrors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") {
      consoleErrors.push(msg.text());
    }
  });
  page.on("pageerror", (err) => {
    consoleErrors.push(err.message);
  });

  // 1. Load Setup with ?speed=4 so Table Topics green card (60s) triggers in ~15s
  await page.goto(`${BASE_URL}/?speed=4`, { waitUntil: "networkidle" });

  await expect(
    page.getByRole("heading", {
      name: /Rehearse in front of a room that reacts/i,
    })
  ).toBeVisible();

  await expect(page.locator('[data-testid="health-chip"]')).toContainText(
    /Demo mode|Gemini connected/i
  );

  // 2. Enter Stage
  const startBtn = page.getByRole("button", { name: /Step up to the podium/i });
  await expect(startBtn).toBeEnabled();
  await startBtn.click();

  // 3. Wait for green timing card + an audience stage reaction bubble
  const greenCard = page
    .locator('[data-light="green"], [data-testid="timing-card-green"], .timing-card--green')
    .first();
  await greenCard.waitFor({ state: "visible", timeout: 30_000 });

  const stageBubble = page
    .locator(
      '[data-testid="stage-bubble"], .audience-bubble, .persona-bubble, [class*="bubble"]'
    )
    .first();
  await stageBubble.waitFor({ state: "visible", timeout: 20_000 });

  // 4. End speech -> Q&A phase
  const endBtn = page
    .getByRole("button", { name: /End speech|Finish speech|Stop/i })
    .first();
  await endBtn.click();

  // Handle Q&A phase: either answer briefly and finish, or skip Q&A
  const finishQnaBtn = page
    .getByRole("button", {
      name: /Done answering|End Q&A|Finish Q&A|Skip Q&A|Skip question/i,
    })
    .first();
  try {
    await finishQnaBtn.waitFor({ state: "visible", timeout: 12_000 });
    await page.waitForTimeout(1_000);
    await finishQnaBtn.click();
  } catch {
    // If Q&A auto-completed or transitioned straight to Judges' Panel, continue
  }

  // 5. Judges' Panel -> Skip into Review
  const skipPanelBtn = page
    .getByRole("button", { name: /Skip/i })
    .first();
  try {
    await skipPanelBtn.waitFor({ state: "visible", timeout: 15_000 });
    await skipPanelBtn.click();
  } catch {
    // Panel may have already transitioned to Review
  }

  // 6. Review verification: 8 scorecard rows, >= 3 time chips, 0 console errors
  const scorecardRows = page.locator(
    '[data-testid="scorecard-row"], .scorecard-row, tbody tr'
  );
  await scorecardRows.first().waitFor({ state: "visible", timeout: 25_000 });
  const rowCount = await scorecardRows.count();
  expect(rowCount).toBe(8);

  const timeChips = page.locator(
    '[data-testid="time-chip"], .time-chip, button[data-time-sec]'
  );
  const chipCount = await timeChips.count();
  expect(chipCount).toBeGreaterThanOrEqual(3);

  expect(consoleErrors).toEqual([]);
});
