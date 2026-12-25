import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const ROUTES = ["/live", "/predict", "/chat", "/ask", "/leaders", "/login", "/signup"];

for (const theme of ["light", "dark"] as const) {
  test(`layout has no horizontal scroll and passes axe (${theme})`, async ({
    page
  }) => {
    await page.addInitScript((value: string) => {
      window.localStorage.setItem("krikbuzz-theme", value);
    }, theme);

    await page.route("**/api/matches", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          matches: [
            {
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
                innings: 2,
                battingTeam: "Bengaluru Bolts",
                bowlingTeam: "Mumbai Meteors",
                runs: 112,
                wickets: 3,
                overs: "12.4",
                legalBalls: 76,
                runRate: 8.84,
                target: 168,
                requiredRunRate: 7.64,
                status: "live",
                result: null
              }
            }
          ]
        })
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
              innings: 2,
              over: 12,
              ball: 4,
              isLegal: true,
              striker: "Aarav Rao",
              nonStriker: "Kabir Sen",
              bowler: "Dev Malik",
              runsBat: 4,
              extraType: null,
              extraRuns: 0,
              wicket: null
            }
          ]
        })
      })
    );

    await page.route("**/api/matches/*/leaderboard", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          entries: [
            {
              rank: 1,
              userId: "u1",
              name: "Riya Sharma",
              points: 23,
              exactHits: 2,
              adjacentHits: 1,
              totalScored: 4
            }
          ]
        })
      })
    );
    await page.route("**/api/matches/*/chat", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          messages: [
            {
              type: "chat",
              id: "c1",
              matchId: "demo-match",
              userId: "u2",
              name: "Arjun Nair",
              text: "Great boundary!",
              createdAt: "2026-12-26T12:00:05.000Z"
            }
          ]
        })
      })
    );

    for (const route of ROUTES) {
      await page.goto(route);
      await expect(page.locator("h1")).toBeVisible();

      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth
      }));
      expect(
        overflow.scrollWidth,
        `horizontal overflow on ${route} (${theme})`
      ).toBeLessThanOrEqual(overflow.clientWidth);

      const results = await new AxeBuilder({ page }).analyze();
      expect(results.violations, `axe violations on ${route} (${theme})`).toEqual(
        []
      );
    }
  });
}
