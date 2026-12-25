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
