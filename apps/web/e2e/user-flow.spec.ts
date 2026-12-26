import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test("full user flow: signup, watch live, predict, chat, ask + axe check", async ({
  page
}) => {
  const user = {
    id: "u1",
    email: "e2e@krikbuzz.local",
    name: "E2E Fan",
    role: "FAN"
  };
  const match = {
    id: "demo-match",
    name: "Mumbai Meteors vs Bengaluru Bolts",
    teamA: "Mumbai Meteors",
    teamB: "Bengaluru Bolts",
    status: "live",
    cycle: 1,
    cycleStartSeq: 0,
    lastSeq: 1,
    oversPerInnings: 20,
    updatedAt: "2026-12-26T12:00:00.000Z",
    score: {
      innings: 1,
      battingTeam: "Mumbai Meteors",
      bowlingTeam: "Bengaluru Bolts",
      runs: 14,
      wickets: 0,
      overs: "1.2",
      legalBalls: 8,
      runRate: 10.5,
      target: null,
      requiredRunRate: null,
      status: "live",
      result: null
    }
  };
  const chats: Array<Record<string, unknown>> = [];
  const preds: Array<Record<string, unknown>> = [];

  await page.route("**/api/auth/signup", (route) =>
    route.fulfill({
      status: 201,
      contentType: "application/json",
      body: JSON.stringify({ token: "e2e-jwt", user })
    })
  );
  await page.route("**/api/matches", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ matches: [match] })
    })
  );
  await page.route("**/api/matches/*/balls*", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        balls: [
          {
            type: "ball",
            seq: 1,
            cycle: 1,
            innings: 1,
            over: 1,
            ball: 1,
            isLegal: true,
            striker: "Aarav Rao",
            nonStriker: "Kabir Sen",
            bowler: "Harsh Gowda",
            runsBat: 4,
            extraType: null,
            extraRuns: 0,
            wicket: null
          }
        ]
      })
    })
  );
  await page.route("**/api/matches/*/predictions/me", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ predictions: preds })
    })
  );
  await page.route("**/api/matches/*/predictions", (route) => {
    const body = JSON.parse(route.request().postData() ?? "{}") as {
      innings: number;
      over: number;
      bucket: string;
    };
    const created = {
      id: "p1",
      matchId: "demo-match",
      cycle: 1,
      innings: body.innings,
      over: body.over,
      bucket: body.bucket,
      actualRuns: null,
      points: null,
      status: "pending",
      createdAt: "2026-12-26T12:00:05.000Z"
    };
    preds.push(created);
    return route.fulfill({
      status: 201,
      contentType: "application/json",
      body: JSON.stringify(created)
    });
  });
  await page.route("**/api/matches/*/chat", (route) => {
    if (route.request().method() === "POST") {
      const body = JSON.parse(route.request().postData() ?? "{}") as {
        text: string;
      };
      const msg = {
        type: "chat",
        id: `c-${chats.length + 1}`,
        matchId: "demo-match",
        userId: user.id,
        name: user.name,
        text: body.text,
        createdAt: "2026-12-26T12:00:10.000Z"
      };
      chats.push(msg);
      return route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify(msg)
      });
    }
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ messages: chats })
    });
  });
  await page.route("**/api/matches/*/ask", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        answer: "Mumbai Meteors are 14/0 in 1.2 overs.",
        intent: "score"
      })
    })
  );

  // 1. Signup
  await page.goto("/signup");
  await page.getByLabel("Name").fill("E2E Fan");
  await page.getByLabel("Email").fill("e2e@krikbuzz.local");
  await page.getByLabel("Password").fill("password123");
  await page.getByRole("button", { name: "Create account" }).click();

  // 2. Watch live
  await expect(page.getByTestId("score-total")).toHaveText("14/0");
  await expect(page.getByText("E2E Fan")).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

  // 3. Predict
  await page.goto("/predict");
  await page.getByText("11+ runs").click();
  await page.getByRole("button", { name: "Lock prediction" }).click();
  await expect(page.getByText("Locked", { exact: true })).toBeVisible();

  // 4. Chat
  await page.goto("/chat");
  await page.getByLabel("Message").fill("What a start!");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText("What a start!")).toBeVisible();

  // 5. Ask
  await page.goto("/ask");
  await page.getByRole("button", { name: "What is the score?" }).click();
  await page.getByRole("button", { name: "Ask", exact: true }).click();
  await expect(
    page.getByText("Mumbai Meteors are 14/0 in 1.2 overs.")
  ).toBeVisible();
});
