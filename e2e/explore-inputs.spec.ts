import { expect, test } from "@playwright/test";

test.use({ reducedMotion: "reduce", viewport: { width: 1440, height: 900 } });

test("登录服务 DNS 故障提示真实原因，重连只恢复报价，不自动生成", async ({ page }) => {
  let online = false;
  let submissions = 0;
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/v1/capabilities") {
      if (!online) {
        return route.fulfill({ status: 503, json: { error: "无法解析登录服务域名（ENOTFOUND）" } });
      }
      return route.fulfill({ json: {
        catalog: { fast: {}, balanced: { generate: { model: "fixture", provider: "Test", version: "1", units: 4 } }, high: {} },
        authRequired: true, authenticated: true, maxTask: 40,
        usage: { available: 40, held: 0, limit: 40, recent: [] },
      } });
    }
    if (path === "/api/v1/explorations" || path === "/api/ai-proxy") submissions++;
    return route.fulfill({ status: 404 });
  });
  await page.goto("/#/workspace");
  await page.getByRole("button", { name: "新建项目" }).first().click();
  await page.getByRole("button", { name: /写下需求/ }).click();
  await page.locator(".react-flow__node-brief textarea").fill("画一张湖面上的白船插画");
  const card = page.locator(".react-flow__node-generate");
  await card.getByRole("button", { name: "开始探索", exact: true }).click();
  const toast = page.getByRole("status").filter({ hasText: "ENOTFOUND" });
  await expect(toast).toBeVisible();
  online = true;
  await toast.getByRole("button", { name: "重新连接平台" }).click();
  await expect(page.getByText(/平台已连接，可以重新发起生成/)).toBeVisible();
  await expect(card).toContainText("预计 12 积分");
  expect(submissions).toBe(0);
});

test("探索缺少输入时引导填写需求，平台离线时支持重新连接", async ({ page }) => {
  await page.route("**/api/**", (route) => route.fulfill({ status: 404, json: {} }));
  await page.goto("/#/workspace");
  await page.getByRole("button", { name: "新建项目" }).first().click();
  await page.getByRole("button", { name: /写下需求/ }).click();
  const card = page.locator(".react-flow__node-generate");
  const brief = page.locator(".react-flow__node-brief textarea");
  const run = card.getByRole("button", { name: "开始探索", exact: true });
  await expect(card).toContainText("0 积分");
  await expect(run).toBeDisabled();
  await expect(card.getByText("填写设计需求，或连接一张主图")).toBeVisible();
  await expect(brief).toBeFocused();
  await expect(card.getByRole("alert")).toHaveCount(0);
  await brief.fill("把杯子改成红色，背景不变");
  await run.click();
  await expect(page.getByText(/这项操作需要主图/)).toBeVisible();
  await expect(card.getByRole("alert")).toHaveCount(0);
  await brief.fill("画一张湖面上的白船插画");
  await run.click();
  await expect(page.getByText(/平台生图暂不可用/)).toBeVisible();
  await expect(card.getByRole("alert")).toHaveCount(0);
  await Promise.all([
    page.waitForRequest("**/api/v1/capabilities"),
    page.getByRole("button", { name: "重新连接平台", exact: true }).first().click(),
  ]);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.reload();
  await expect(card).toBeVisible();
  await expect(card.getByRole("alert")).toHaveCount(0);
});
