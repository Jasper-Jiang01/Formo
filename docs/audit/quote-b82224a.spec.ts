import { test, expect } from "@playwright/test";
test("saved count after connecting", async ({ page }) => {
  let on = false;
  const calls: number[] = [];
  const offer = { provider: "Test", version: "1", model: "fixture", units: 5 };
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/v1/capabilities" && on)
      return route.fulfill({
        json: {
          catalog: { fast: {}, balanced: { generate: offer }, high: {} },
          maxTask: 120,
          usage: { limit: 999999, held: 0, available: 999999, recent: [] },
        },
      });
    if (path === "/api/v1/explorations") {
      calls.push(route.request().postDataJSON().body.prompts.length);
      return route.fulfill({ status: 502, json: { error: "audit" } });
    }
    return route.fulfill({ status: 404, json: {} });
  });
  await page.goto("/#/workspace");
  await page.getByRole("button", { name: "新建项目", exact: true }).first().click();
  await page.getByRole("button", { name: /写下需求/ }).click();
  await page.locator(".react-flow__node-brief textarea").fill("画一张湖面上的白船插画");
  const card = page.locator(".react-flow__node-generate");
  await card.getByLabel("选择发散数量").click();
  await page.getByLabel("自定义发散数量").fill("13");
  await page.getByLabel("自定义发散数量").press("Enter");
  await expect(card).toContainText("13 个方向");
  on = true;
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(card).toContainText("12 个方向");
  await expect(card).toContainText("60 积分");
  await card.getByRole("button", { name: "开始探索", exact: true }).click();
  await expect.poll(() => calls.length).toBeGreaterThan(0);
  await expect.poll(() => calls.reduce((a, b) => a + b, 0)).toBe(13);
  console.log("display 12 / 60, intercepted batches", calls);
});
