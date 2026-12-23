import { expect, test } from "@playwright/test";

test.use({ reducedMotion: "reduce", viewport: { width: 1560, height: 960 } });

test("输入需求自动接入主图与探索，自检反馈本机保存，不请求云端生成", async ({ page }) => {
  const writes: string[] = [];
  await page.addInitScript(() => {
    localStorage.setItem("altera_auth_session_v1", JSON.stringify({
      user: { id: "local-agent", name: "设计测试" }, accessToken: "fixture", expiresAt: Date.now() + 3600000,
    }));
  });
  await page.route("**/api/**", route => {
    const url = route.request().url();
    if (route.request().method() === "POST" && !url.endsWith("/events")) writes.push(url);
    if (!url.endsWith("/capabilities")) return route.fulfill({ status: 503 });
    return route.fulfill({ json: {
      authenticated: true, maxTask: 0, catalog: { fast: {}, balanced: {}, high: {} },
      usage: { limit: 15, available: 15, held: 0, recent: [], resetsAt: "" },
    } });
  });
  await page.goto("/#/project/default");
  const card = page.locator(".react-flow__node-generate").first();
  await card.getByLabel("选中方向 A", { exact: true }).first().click();
  await card.getByRole("button", { name: "反馈", exact: true }).click();
  await expect(card.getByText(/检查范围/)).toBeVisible();
  const rating = card.getByRole("button", { name: "颜色不对", exact: true });
  await rating.click();
  await expect(card.getByRole("button", { name: "颜色不对", pressed: true })).toBeVisible();
  await page.reload();
  await card.getByLabel("选中方向 A", { exact: true }).first().click();
  await expect(card.getByRole("button", { name: "颜色不对", exact: true })).toBeVisible();
  const fit = page.getByRole("button", { name: "适应视野", exact: true });
  await fit.click();
  await expect(page.getByRole("textbox", { name: "设计需求", exact: true })).toHaveCount(1);
  const before = await page.locator(".react-flow__node-asset").count();
  const count = await page.locator(".react-flow__node-generate").count();
  await page.getByRole("button", { name: "添加节点" }).first().click();
  await page.getByRole("button", { name: /^设计需求/ }).first().click();
  const newBrief = page.locator(".react-flow__node-brief").filter({ hasText: "随机灵感" }).last();
  const field = page.getByRole("textbox", { name: "设计需求", exact: true }).last();
  await expect(newBrief).toBeVisible();
  await expect(field).toHaveValue("");
  await field.fill("保留瓶身，只替换背景为雪山");
  await expect(field).toHaveValue(/保留瓶身/);
  await field.blur();
  await fit.click();
  await expect(page.locator(".react-flow__node-generate")).toHaveCount(count + 1);
  await expect(page.locator(".react-flow__node-asset")).toHaveCount(before + 1);
  await field.fill("保留瓶身，只替换背景为山谷");
  await expect(field).toHaveValue(/保留瓶身/);
  await field.blur();
  await fit.click();
  await expect(page.locator(".react-flow__node-generate")).toHaveCount(count + 1);
  expect(writes).toEqual([]);
});
