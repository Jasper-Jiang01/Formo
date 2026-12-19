import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

test.use({ viewport: { width: 1920, height: 1180 }, reducedMotion: "reduce" });

async function dragOutput(page: Page, kind: string, x: number, y: number) {
  const handle = page.locator(".react-flow__node-" + kind + " .react-flow__handle.source").first();
  await expect(handle).toBeVisible();
  // The initial auto-fit and image decode may still be moving the card.
  await handle.evaluate(async (element) => {
    let previous = "";
    let since = performance.now();
    while (performance.now() - since < 350) {
      await new Promise(requestAnimationFrame);
      const { x, y } = element.getBoundingClientRect();
      const position = Math.round(x) + "," + Math.round(y);
      if (position !== previous) {
        previous = position;
        since = performance.now();
      }
    }
  });
  await handle.hover();
  await page.mouse.down();
  await page.mouse.move(x, y, { steps: 14 });
  await page.mouse.up();
}

async function openMockup(page: Page) {
  const requests: {
    task: string;
    quality: string;
    body: { image: string; prompts: string[]; intent: string };
  }[] = [];
  const offer = { provider: "Test", model: "studio-edit", version: "v1", units: 4 };
  const usage = { available: 30, limit: 30, held: 0, recent: [] };
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/v1/capabilities") {
      return route.fulfill({
        json: { catalog: { fast: {}, balanced: { edit: offer }, high: {} }, usage, maxTask: 30 },
      });
    }
    if (path === "/api/v1/explorations") {
      const data = route.request().postDataJSON();
      requests.push(data);
      return route.fulfill({
        json: { model: offer.model, items: [{ data: [{ url: data.body.image }] }] },
      });
    }
    return route.fulfill({ status: 404 });
  });

  await page.addInitScript(() => {
    localStorage.setItem(
      "altera_model_preferences_v1",
      JSON.stringify({ mode: "local", quality: "balanced" }),
    );
  });
  await page.goto("/#/workspace");
  await page.getByRole("button", { name: "新建项目" }).first().click();
  await expect(page.getByRole("button", { name: "返回工作台" })).toBeVisible();
  await expect(page.locator(".react-flow")).toBeVisible();
  const picker = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: /添加参考图/ }).click();
  await (await picker).setFiles("public-assets/website/previews/poppy.jpg");
  await expect(page.locator(".react-flow__node-asset img").first()).toBeVisible();
  await dragOutput(page, "asset", 1440, 880);
  await page.getByRole("button", { name: "实景样机", exact: true }).click();
  const card = page.locator(".react-flow__node-mockup");
  const button = card.getByRole("button", { name: /AI 实景/ }).last();
  await expect(button).toBeEnabled();
  return { card, button, requests, offer, usage };
}

test("AI 实景使用平台默认编辑模型，取消不上传，确认仅发一张且保留本机偏好", async ({ page }) => {
  const { card, button, requests } = await openMockup(page);
  await button.click();
  const dialog = page.getByRole("dialog", { name: /AI 实景 ·/ });
  await expect(dialog).toContainText("预计消耗 4 积分");
  await expect(dialog).toContainText("当前可用 30 积分");
  await dialog.getByRole("button", { name: "取消" }).click();
  await expect(button).toBeEnabled();
  expect(requests).toHaveLength(0);
  await button.click();
  await dialog.getByRole("button", { name: "确认生成" }).click();
  await expect(card.getByRole("button", { name: "实时贴图" })).toBeVisible();
  expect(requests).toHaveLength(1);
  expect(requests[0]).toMatchObject({
    task: "edit",
    quality: "balanced",
    body: { intent: "photo_edit" },
  });
  expect(requests[0]?.body.prompts).toHaveLength(1);
  expect(requests[0]?.body.image).toMatch(/^data:image\/jpeg/);
  expect(
    await page.evaluate(
      () => JSON.parse(localStorage.getItem("altera_model_preferences_v1")!).mode,
    ),
  ).toBe("local");

  const preview = card.locator("img").first();
  const oldRefined = await preview.getAttribute("src");
  expect(oldRefined).toMatch(/^data:image/);
  await card.getByTitle(/当前：/).click();
  await expect(card.getByRole("button", { name: "实时贴图" })).toHaveCount(0);
  await expect(preview).not.toHaveAttribute("src", oldRefined!);
  const pending = page.waitForEvent("download");
  await card.getByRole("button", { name: "导出", exact: true }).click();
  const download = await pending;
  const bytes = await readFile(await download.path());
  expect(bytes.toString("base64")).not.toBe(oldRefined!.split(",")[1]);
  await card.getByTitle(/当前：/).click();
  await expect(preview).toHaveAttribute("src", oldRefined!);
  expect(requests).toHaveLength(1);
});

test("AI 实景报价变化需重新确认，余额不足不发送", async ({ page }) => {
  const { card, button, requests, usage, offer } = await openMockup(page);
  await button.click();
  const dialog = page.getByRole("dialog", { name: /AI 实景 ·/ });
  await expect(dialog).toContainText("预计消耗 4 积分");
  offer.units = 6;
  await page.evaluate(() => window.dispatchEvent(new Event("altera-usage")));
  await expect(card).toContainText("6积分");
  await dialog.getByRole("button", { name: /确认生成/ }).click();
  await expect(card).toContainText("报价已变化");
  usage.available = 2;
  await button.click();
  const unavailable = page.getByRole("dialog", { name: "积分不足" });
  await expect(unavailable).toContainText("还差 4 积分");
  await expect(unavailable.getByRole("button", { name: "去充值" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(unavailable).toHaveCount(0);
  expect(requests).toHaveLength(0);
});

test("AI 实景在平台暂时断开后可重新获取报价，无需切换服务", async ({ page }) => {
  const { card, button, requests } = await openMockup(page);
  await page.route("**/api/v1/capabilities", (route) => route.fulfill({ status: 503 }), {
    times: 1,
  });
  await button.click();
  await expect(card).toContainText("暂时无法连接平台");
  await button.click();
  const dialog = page.getByRole("dialog", { name: /AI 实景 ·/ });
  await expect(dialog).toContainText("预计消耗 4 积分");
  await page.keyboard.press("Escape");
  await expect(button).toBeEnabled();
  expect(requests).toHaveLength(0);
});

test("新延展立即提供画稿给样机，SVG 和刷新后的画稿保留标题", async ({ page }) => {
  await page.route("**/api/**", (route) => route.fulfill({ status: 404, json: {} }));
  await page.goto("/#/workspace");
  await page.getByRole("button", { name: "新建项目" }).first().click();
  await page.getByRole("button", { name: /写下需求/ }).click();
  await page.locator(".react-flow__node-brief textarea").fill("音乐节海报，标题：星光节，按钮：马上抢票");
  const gen = page.locator(".react-flow__node-generate");
  await gen.getByRole("button", { name: "开始探索", exact: true }).click();
  await expect(gen.locator(".group\\/tile").first()).toBeVisible();
  async function connect(kind: string, name: string, x: number, y: number) {
    await dragOutput(page, kind, x, y);
    await page.getByRole("button", { name, exact: true }).click();
  }
  await connect("generate", "延展", 1730, 200);
  const series = page.locator(".react-flow__node-series");
  await expect(series).toContainText("星光节");
  await page.getByRole("button", { name: "适应视野", exact: true }).first().click();
  await expect(series).toBeInViewport();
  await series.getByRole("button", { name: "展开延展设置" }).click();
  const detail = page.getByRole("dialog");
  await expect(detail).toContainText("4 种尺寸");
  await detail.getByLabel("包含竖版快拍").uncheck();
  await expect(detail).toContainText("3 种尺寸");
  await detail.getByLabel("包含竖版快拍").check();
  const pending = page.waitForEvent("download");
  await detail.getByRole("button", { name: "SVG", exact: true }).first().click();
  const svg = await readFile(await (await pending).path(), "utf8");
  expect(svg).toContain("星光节");
  await detail.getByRole("button", { name: "返回画布" }).click();
  await expect(detail).toBeHidden();
  await connect("series", "实景样机", 1740, 1030);
  const mockup = page.locator(".react-flow__node-mockup");
  await expect(mockup.locator("img").first()).toBeVisible();
  await expect(mockup.getByRole("button", { name: "导出", exact: true })).toBeEnabled();
  await page.reload();
  await expect(series).toContainText("星光节");
  await expect(mockup.locator("img").first()).toBeVisible();
});
