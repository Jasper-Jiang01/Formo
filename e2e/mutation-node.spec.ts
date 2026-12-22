import { expect, test, type Page } from "@playwright/test";

test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });

async function openMutation(page: Page, example = false) {
  const calls: { task: string; body: { image: string; prompts: string[] } }[] = [];
  const routes = { edit: { provider: "Test", model: "test-edit", version: "1", units: 4 } };
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/v1/capabilities")
      return route.fulfill({
        json: {
          catalog: { fast: routes, balanced: routes, high: routes },
          usage: { available: 30, limit: 30, held: 0, recent: [] },
          maxTask: 30,
        },
      });
    if (path === "/api/v1/explorations") {
      const input = route.request().postDataJSON();
      calls.push(input);
      if (calls.length === 1)
        return route.fulfill({ status: 503, json: { error: "模拟图片模型繁忙" } });
      return route.fulfill({
        json: { model: "test-edit", items: [{ data: [{ url: input.body.image }] }] },
      });
    }
    return route.fulfill({ status: 404, json: { error: "模拟环境" } });
  });
  const card = page.locator(".react-flow__node-mutation").first();
  if (example) {
    await page.goto("/#/project/default");
    await page.locator(".react-flow__node-generate").first().hover();
    await page.getByRole("button", { name: "生成变体", exact: true }).click();
    return { card, calls };
  }
  await page.goto("/#/workspace");
  await page.getByRole("button", { name: "新建项目" }).first().click();
  await expect(page.getByRole("heading", { name: "从哪里开始？" })).toBeVisible();

  await page.getByRole("button", { name: "添加节点", exact: true }).click();
  await page.getByRole("searchbox", { name: "搜索节点" }).fill("灵感突变");
  await page.locator("aside").getByRole("button", { name: /^生成变体/ }).click();
  await expect(card.getByRole("button", { name: "添加图片" })).toBeVisible();
  return { card, calls };
}

test("灵感突变 · 编辑卡连出后直接预览旧方向，跟随切换且不自动调用模型", async ({ page }) => {
  const calls: string[] = [];
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/v1/explorations" || path === "/api/ai-proxy") calls.push(path);
    return route.fulfill({ status: 404, json: { error: "模拟离线" } });
  });
  await page.goto("/#/project/default");
  const edit = page.locator(".react-flow__node-edit").first();
  await page.locator(".react-flow__node-brief textarea").first().fill("新的探索要求");
  await page.mouse.click(1350, 190);
  await page.getByRole("button", { name: "添加节点", exact: true }).click();
  await page.getByRole("searchbox", { name: "搜索节点" }).fill("生成变体");
  await page.locator("aside").getByRole("button", { name: /^生成变体/ }).click();
  await page.keyboard.press("f");
  const card = page.locator(".react-flow__node-mutation").first();
  // The fit animation moves both sockets even with reduced motion enabled.
  await card.evaluate(async (element) => {
    let last = "", since = performance.now();
    while (performance.now() - since < 350) {
      await new Promise(requestAnimationFrame);
      const position = JSON.stringify(element.getBoundingClientRect());
      if (position !== last) {
        last = position;
        since = performance.now();
      }
    }
  });
  await edit.locator(".react-flow__handle.source").first().dragTo(
    card.locator(".react-flow__handle.target").first(), { steps: 14 },
  );
  await expect(card).toContainText("编辑 · 方向 A（旧稿）");
  await expect(card.locator(".mutation-tile .mutation-art")).toHaveCount(3);
  await card.getByRole("button", { name: /采用 A/ }).click();
  await expect(card).toContainText("已采用");
  await edit.getByRole("button", { name: "跟随方向 B" }).click();
  await expect(card).toContainText("编辑 · 方向 B（旧稿）");
  await expect(card.locator(".mutation-tile .mutation-art")).toHaveCount(3);
  await expect(card).toContainText("旧稿暂不输出");
  expect(calls).toHaveLength(0);
});

test("灵感突变 · 固定一版换其他，预览不覆盖采用稿，支持撤销和分支", async ({ page }) => {
  const { card, calls } = await openMutation(page);
  await card.getByRole("button", { name: "用示例试试" }).click();
  await expect(card.getByAltText("A · 深海蓝晒")).toBeVisible();
  const before = await card.getByAltText("A · 深海蓝晒").getAttribute("src");
  await card.getByRole("button", { name: "固定方向 A" }).click();
  await card.getByRole("button", { name: "换一组" }).click();
  await card.getByRole("button", { name: "大胆" }).click();
  await card.getByRole("button", { name: "纹理" }).click();
  await expect(card.getByAltText("A · 深海蓝晒")).toHaveAttribute("src", before!);
  await expect(card.getByAltText("B · 夕阳剪纸")).toHaveCount(0);
  await card.getByRole("button", { name: "对比", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: /突变预览/ });
  await dialog.getByRole("button", { name: /B ·/ }).click();
  await dialog.getByRole("button", { name: "关闭" }).click();
  await card.getByRole("button", { name: /采用 B/ }).click();
  const result = card.getByAltText("采用稿", { exact: true });
  await expect(result).toBeVisible();
  const output = await result.getAttribute("src");
  await card.getByRole("button", { name: "换一组" }).click();
  await expect(result).toHaveAttribute("src", output!);
  await page.keyboard.press("Control+z");
  await card.getByRole("button", { name: /查看其他方向/ }).click();
  await expect(card).toContainText("第 2 组");
  await page.reload();
  await expect(card.getByAltText(/已采用 ·/)).toHaveAttribute("src", output!);
  await card.getByRole("button", { name: /查看其他方向/ }).click();
  await expect(card.getByRole("button", { name: "取消固定方向 A" })).toBeVisible();
  await card.getByRole("button", { name: "以此再变" }).click();
  const child = page.locator(".react-flow__node-mutation").nth(1);
  await expect(child.getByAltText("原稿缩略图")).toHaveAttribute("src", output!);
  await expect(child.getByAltText(/A · 深海蓝晒/)).toBeVisible();
  expect(calls).toHaveLength(0);
});

test("灵感突变 · 将探索方向变成可编辑海报，切换原稿使旧输出失效", async ({ page }) => {
  const { card, calls } = await openMutation(page, true);
  const select = card.getByLabel("选择突变原稿");
  await select.selectOption("B");
  await expect(card.locator(".mutation-tile .mutation-art")).toHaveCount(3);
  for (const text of ["月球漫游", "佘山天文台", "立即报名"]) {
    await expect(card.locator(".mutation-tile").filter({ hasText: text })).toHaveCount(3);
  }
  await card.getByRole("button", { name: /采用 A/ }).click();
  await card.getByRole("button", { name: "继续编辑" }).click();
  const edit = page.locator(".react-flow__node-edit").last();
  await expect(edit.locator("svg").filter({ hasText: "月球漫游" })).toBeVisible();
  await card.getByRole("button", { name: /查看其他方向/ }).click();
  await select.selectOption("C");
  await expect(card).toContainText("旧稿暂不输出");
  await expect(card.getByRole("button", { name: "以此再变" })).toHaveCount(0);
  expect(calls).toHaveLength(0);
});

test("灵感突变 · 取消不扣费，确认只发原图与单个方向，不自动重试", async ({ page }) => {
  const { card, calls } = await openMutation(page);
  await card.locator("input[type=file]").setInputFiles("public-assets/website/previews/poppy.jpg");
  await card.getByRole("button", { name: /选择方向 C/ }).click();
  await card.getByRole("button", { name: "构图", exact: true }).click();
  const ai = card.getByRole("button", { name: /AI 演绎.*4 积分/ });
  const dialog = page.getByRole("dialog", { name: /AI 演绎 · 电光网点/ });
  await ai.click();
  await expect(dialog).toContainText("预计消耗 4 积分");
  await expect(dialog.getByAltText("待发送图片")).toBeVisible();
  if (!(await dialog.locator("details").evaluate((el) => el.hasAttribute("open")))) {
    await dialog.locator("summary").click();
  }
  await expect(dialog.getByText("test-edit")).toBeVisible();
  await dialog.getByRole("button", { name: "取消" }).click();
  expect(calls).toHaveLength(0);
  await ai.click();
  await dialog.getByRole("button", { name: "生成并采用" }).click();
  await expect(card.getByRole("alert")).toContainText("模拟图片模型繁忙");
  expect(calls).toHaveLength(1);
  expect(calls[0]?.task).toBe("edit");
  expect(calls[0]?.body.prompts).toHaveLength(1);
  expect(calls[0]?.body.prompts[0]).toMatch(/halftones.*Keep composition/);
  expect(calls[0]?.body.image).toMatch(/^data:image/);
  await ai.click();
  await dialog.getByRole("button", { name: "生成并采用" }).click();
  await expect(card).toContainText("已采用 · 电光网点 · AI");
  await card.getByRole("button", { name: "换一组" }).click();
  await expect(card).toContainText("已采用 · 电光网点 · AI");
  expect(calls).toHaveLength(2);
});
