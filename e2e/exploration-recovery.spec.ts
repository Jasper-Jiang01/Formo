import { test, expect } from "@playwright/test";
test("离线保存的方向数超过重连上限时，调整到报价数量后才能提交", async ({ page }) => {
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
  await expect(card).toContainText("最多 12 个方向");
  await expect(card.getByLabel("选择发散数量")).toContainText("13 个方向");
  await card.getByRole("button", { name: "开始探索", exact: true }).click();
  await expect(page.getByLabel("自定义发散数量")).toBeVisible();
  expect(calls).toEqual([]);
  await page.getByLabel("自定义发散数量").fill("12");
  await page.getByLabel("自定义发散数量").press("Enter");
  await expect(card).toContainText("预计 60 积分");
  await card.getByRole("button", { name: "开始探索", exact: true }).click();
  await expect.poll(() => calls).toEqual([12]);
  await expect(card.getByRole("button", { name: "开始探索", exact: true })).toBeEnabled();
  expect(calls).toEqual([12]);
});

test("矩阵回包丢失后刷新，只查询同一任务并恢复结果", async ({ page }) => {
  const posts: string[] = [];
  const lookups: string[] = [];
  let settled = false;
  const offer = { provider: "Test", version: "1", model: "fixture", units: 5 };
  await page.route("**/api/**", async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (path === "/api/v1/capabilities") return route.fulfill({ json: {
      catalog: { fast: {}, balanced: { edit: offer }, high: {} },
      maxTask: 120, usage: { limit: 60, held: 0, available: 60, recent: [] },
    } });
    if (path === "/api/v1/explorations") {
      posts.push(req.postDataJSON().requestId);
      return route.abort("connectionreset");
    }
    if (path.startsWith("/api/v1/explorations/")) {
      const id = path.split("/").pop();
      lookups.push(id!);
      const result = { requestId: id, items: [{ data: [{ url: new URL("/website/previews/poppy.jpg", req.url()).href }] }] };
      return route.fulfill({ json: { id, task: "edit", status: settled ? "ready" : "running", result: settled ? result : undefined } });
    }
    return route.fulfill({ status: 404 });
  });
  await page.goto("/#/workspace");
  await page.getByRole("button", { name: "新建项目", exact: true }).first().click();
  const picker = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: /添加主图/ }).first().click();
  await (await picker).setFiles("public-assets/website/previews/poppy.jpg");
  const card = page.locator(".react-flow__node-generate");
  await card.getByRole("button", { name: "变量矩阵", exact: true }).click();
  await card.getByRole("button", { name: "选择 A1", exact: true }).click();
  await card.getByRole("button", { name: "查看用量并生成 1 格" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "确认生成" }).click();
  await expect.poll(() => lookups.length).toBeGreaterThan(0);
  expect(posts).toHaveLength(1);
  const previous = lookups.length;
  settled = true;
  await page.reload();
  await expect.poll(() => lookups.length).toBeGreaterThan(previous);
  await expect(card.getByText("已完成", { exact: true })).toBeVisible();
  expect(new Set(lookups)).toEqual(new Set(posts));
  expect(posts).toHaveLength(1);
});
