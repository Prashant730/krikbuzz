import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

// Real unmocked Playwright flow: runs ONLY against a real live server (no page.route mocks!)
test.skip(!process.env.LIVE_E2E, "Set LIVE_E2E=1 and E2E_BASE_URL to run against a real server");

test("real unmocked flow: signup, watch live WS update, predict, chat, ask + axe", async ({
  page
}) => {
  const email = `real-e2e-${Date.now()}-${Math.floor(Math.random() * 10000)}@krikbuzz.local`;

  // 1. Signup against real Postgres + real API
  await page.goto("/signup");
  await page.getByLabel("Name").fill("Real E2E Fan");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("RealPass123!");
  await page.getByRole("button", { name: "Create account" }).click();

  // 2. Watch live match (real HTTP + real WebSocket stream)
  await expect(page.getByText("Real E2E Fan")).toBeVisible({ timeout: 10_000 });
  const scoreEl = page.getByTestId("score-total");
  await expect(scoreEl).toBeVisible({ timeout: 10_000 });
  await expect(page.getByTestId("ball-live-status")).toContainText("Over ", {
    timeout: 10_000
  });
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

  // 3. Predict next over against real API + ball queue lock
  await page.getByRole("link", { name: "Predict" }).first().click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Over Predictions" })
  ).toBeVisible();
  await page.getByText("6–10 runs").click();
  await page.getByRole("button", { name: "Lock prediction" }).click();
  await expect(page.getByText("Locked", { exact: true })).toBeVisible({
    timeout: 10_000
  });

  // 4. Chat (moderated & saved in real Postgres + broadcast via real WS)
  await page.getByRole("link", { name: "Chat" }).first().click();
  const chatText = `Live cheers ${Date.now()}`;
  await page.getByLabel("Message").fill(chatText);
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText(chatText)).toBeVisible({ timeout: 10_000 });

  // 5. Ask the Match (computed from real live MatchState)
  await page.getByRole("link", { name: "Ask" }).first().click();
  await page.getByRole("button", { name: "What is the score?" }).click();
  await page.getByRole("button", { name: "Ask", exact: true }).click();
  await expect(page.getByText(/\d+\/\d+ in \d+\.[0-6] overs\./)).toBeVisible({
    timeout: 10_000
  });
});
