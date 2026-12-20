import { expect, test } from "@playwright/test";

test("Formo 在宽屏画布使用横标，窄屏仅显示小图标", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/#/workspace");
  await expect(page.getByRole("img", { name: "Formo", exact: true })).toBeVisible();
  await expect(page).toHaveTitle(/Formo/);
  await page.getByRole("main").getByRole("button", { name: "月球漫游", exact: true }).click();
  const back = page.getByRole("button", { name: "返回工作台", exact: true });
  await expect(back.locator(".formo-lockup")).toBeVisible();
  await expect(back.locator(".formo-small")).toBeHidden();
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(back.locator(".formo-lockup")).toBeHidden();
    await expect(back.locator(".formo-small")).toBeVisible();
    const name = await page.getByTitle("点击重命名项目").boundingBox();
    const tools = await page.locator(".studio-tools").boundingBox();
    expect(name && tools && name.x + name.width <= tools.x).toBe(true);
  }
  await back.click();
  await expect(page.getByRole("button", { name: "从我的需求开始" })).toBeVisible();
});

test("工作台搜索、模板、本机登录和项目操作保留真实数据", async ({ page }) => {
  await page.goto("/#/workspace");
  await page.getByRole("button", { name: /登录 \/ 注册/ }).click();
  await expect(page.getByRole("heading", { name: /欢迎来到 Formo|在本机开始创作/ })).toBeVisible();
  await page.getByRole("button", { name: "返回工作台" }).click();
  const search = page.getByRole("textbox", { name: "搜索项目" });
  await search.fill("图标");
  await expect(page.getByRole("button", { name: /图标配色与材质发散/ })).toBeVisible();
  await search.fill("月球");
  await page.getByRole("button", { name: "项目操作" }).click();
  await page.getByRole("button", { name: "重命名" }).click();
  await page.getByRole("textbox", { name: "项目名称" }).fill("月球漫游 · 评审");
  await page.getByRole("button", { name: "保存名称" }).click();
  await page.getByRole("button", { name: "收藏项目", exact: true }).click();
  await page.reload();
  await page.getByRole("button", { name: /已收藏/ }).click();
  await page.getByRole("button", { name: "列表视图" }).click();
  await expect(page.getByRole("main").getByText("月球漫游 · 评审")).toBeVisible();
});

test("画布示例卡片互不遮挡，左栏搜索和项目对话可操作", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/#/workspace");
  await page.getByRole("main").getByRole("button", { name: "月球漫游", exact: true }).click();
  const generate = page.locator(".react-flow__node-generate").first();
  const edit = page.locator(".react-flow__node-edit").first();
  await expect(edit).toBeVisible();
  await expect
    .poll(async () => {
      const source = await generate.boundingBox();
      const target = await edit.boundingBox();
      return !!source && !!target && source.x + source.width < target.x;
    })
    .toBe(true);
  await page.getByRole("button", { name: "添加节点" }).click();
  await page.getByRole("searchbox", { name: "搜索节点" }).fill("palette");
  await expect(page.locator("aside").getByRole("button", { name: /^配色/ })).toBeVisible();
  await page.getByRole("button", { name: "关闭面板" }).click();
  const assistant = page.getByRole("button", { name: "打开 AI 创意助手" });
  await expect(assistant).toHaveText("AI 创意助手");
  await expect(page.locator(".canvas-action-bar")).toHaveCount(0);
  await assistant.click();
  await expect(page.getByRole("textbox", { name: "向 AI 创意助手发送指令" })).toBeFocused();
  await expect(page.getByRole("complementary", { name: "AI 创意助手" })).toBeVisible();
});

test("授权被取消时显示原因并可继续使用本机画布", async ({ page }) => {
  await page.goto("/?error=access_denied&error_description=用户取消授权");
  await expect(page.getByRole("alert")).toContainText("已取消登录");
  await expect(page).not.toHaveURL(/error_description/);
  await page.getByRole("button", { name: "以本机模式继续" }).click();
  await page.getByRole("button", { name: "新建项目" }).first().click();
  await page.getByRole("button", { name: /写下需求/ }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator(".react-flow__node-brief")).toHaveCount(1);
  await expect(page.locator(".react-flow__node-generate")).toHaveCount(1);
  await page.reload();
  await expect(page.locator(".react-flow__node-brief")).toHaveCount(1);
  await expect(page.getByText("从哪里开始？")).toHaveCount(0);
});

test("批量图片取消不新增节点，配方只有通过校验并确认后才加入画布", async ({ page }) => {
  await page.goto("/#/project/default");
  const assets = page.locator(".react-flow__node-asset");
  await expect(assets.first()).toBeVisible();
  const count = await assets.count();
  await page.getByRole("button", { name: "添加节点", exact: true }).click();
  await page
    .locator("aside input[type=file]")
    .setInputFiles(["public-assets/moon.png", "public-assets/templates/studio-phone.png"]);
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "移除 moon.png" }).click();
  await expect(dialog.getByRole("button", { name: "导入 1 张图片" })).toBeEnabled();
  await dialog.getByRole("button", { name: "取消" }).click();
  await expect(assets).toHaveCount(count);
  await page.locator("nav").getByRole("button", { name: "技法卡", exact: true }).click();
  const input = page.getByLabel("导入配方文件");
  const upload = (json: object) =>
    input.setInputFiles({
      name: "test.altera.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(json)),
    });
  await upload({});
  await expect(dialog.getByRole("alert")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "导入到画布" })).toBeDisabled();
  await dialog.getByRole("button", { name: "取消" }).click();
  const briefs = page.locator(".react-flow__node-brief");
  const before = await briefs.count();
  await upload({
    schema: "altera.recipe.v1",
    nodes: [{ id: 1, kind: "brief", x: 0, y: 0 }],
    edges: [],
  });
  await expect(dialog).toContainText("已校验");
  await expect(briefs).toHaveCount(before);
  await dialog.getByRole("button", { name: "导入到画布" }).click();
  await expect(briefs).toHaveCount(before + 1);
});

test("分享副本使用本机名称并保留只读原稿", async ({ page }) => {
  const record = { id: "a".repeat(32), expiresAt: Date.now() + 86400000 };
  let recipe: unknown;
  await page.route("**/api/v1/shares**", async (route) => {
    const request = route.request();
    if (request.method() === "POST") {
      recipe = request.postDataJSON();
      return route.fulfill({ json: record });
    }
    return route.fulfill({ json: request.url().endsWith(record.id) ? { ...record, recipe } : [] });
  });
  await page.goto("/#/project/default");
  await page.getByRole("button", { name: "分享只读示例" }).click();
  await page.getByRole("button", { name: "生成只读链接" }).click();
  const link = page.getByRole("textbox", { name: "只读链接", exact: true });
  await expect(link).toBeVisible();
  expect(JSON.stringify(recipe)).not.toContain("月球漫游");
  await page.goto(await link.inputValue());
  await page.getByRole("button", { name: "复制到我的工作台" }).click();
  await page.getByLabel("项目名称").fill("本机副本");
  await page.getByRole("button", { name: "创建副本" }).click();
  await expect(page.getByText("本机副本", { exact: true })).toBeVisible();
  await expect(page).toHaveURL(/#\/project\//);
  expect(
    await page.evaluate((key) => sessionStorage.getItem(key), "altera_fork_name_" + record.id),
  ).toBeNull();
});

test("AI 助手悬停只移动图标，移出归位并尊重减少动态效果", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/#/project/default");
  const button = page.getByRole("button", { name: "打开 AI 创意助手" });
  const label = button.getByText("AI 创意助手", { exact: true });
  const icon = button.locator("svg");
  const symbol = button.locator(".assistant-symbol");
  await button.hover({ trial: true });
  const before = await label.boundingBox();
  const origin = (await symbol.boundingBox())!.x;
  const bounds = (await button.boundingBox())!;
  await button.hover({ position: { x: 8, y: bounds.height / 2 } });
  await expect.poll(async () => (await symbol.boundingBox())!.x).toBeLessThan(origin - 0.5);
  await button.hover({ position: { x: bounds.width - 8, y: bounds.height / 2 } });
  await expect.poll(async () => (await symbol.boundingBox())!.x).toBeGreaterThan(origin + 0.5);
  expect(await label.boundingBox()).toEqual(before);
  await page.mouse.move(10, 10);
  await expect(symbol).toHaveCSS("transform", "none");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await button.hover();
  await expect(icon).toHaveCSS("animation-name", "none");
  await expect(symbol).toHaveCSS("transform", "none");
});

test("新建和编辑画布的工具图标各自动画，按钮不移位，减少动态效果时停用", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/#/workspace");
  await page.getByRole("button", { name: "新建项目" }).first().click();
  for (const rail of [".start-rail", ".studio-rail"]) {
    if (rail === ".studio-rail") await page.goto("/#/project/default");
    const buttons = page.locator(rail).getByRole("button");
    await expect(buttons.last()).toBeVisible();
    const count = await buttons.count();
    expect(count).toBeGreaterThanOrEqual(8);
    const motions = new Set<string>();
    for (const button of await buttons.all()) {
      await button.hover();
      const box = await button.boundingBox();
      const names = await button.locator("svg").evaluate((svg) =>
        [svg, ...svg.children].map(el => getComputedStyle(el).animationName)
          .filter(name => name.startsWith("rail-")),
      );
      expect(names.length, await button.getAttribute("aria-label") ?? rail).toBeGreaterThan(0);
      motions.add(names.join(","));
      expect(await button.boundingBox()).toEqual(box);
    }
    expect(motions.size).toBe(count);
  }
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.getByRole("button", { name: "新增主图" }).hover();
  await expect(page.locator(".studio-rail .lucide-image circle")).toHaveCSS("animation-name", "none");
});
