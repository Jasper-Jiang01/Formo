import { expect, test, type Locator, type Page } from "@playwright/test";

test.use({ reducedMotion: "reduce", viewport: { width: 1920, height: 1180 } });

test.beforeEach(async ({ page }) => {
  await page.route("**/api/**", (route) => route.fulfill({ status: 404 }));
  await page.goto("/#/workspace");
  await page.getByRole("button", { name: "新建项目" }).first().click();
  await expect(page.getByRole("heading", { name: "从哪里开始？" })).toBeVisible();
});

async function add(page: Page, name: string, x: number, y: number) {
  await page.mouse.dblclick(x, y);
  await page.getByRole("menuitem", { name: new RegExp("^" + name) }).click();
}

async function wire(source: Locator, target: Locator) {
  // The first canvas fit runs again after measuring the uploaded image.
  const viewport = source.page().locator(".react-flow__viewport");
  await expect.poll(async () => {
    const before = await viewport.getAttribute("style");
    await source.page().waitForTimeout(220);
    return before === await viewport.getAttribute("style");
  }).toBe(true);
  await source.locator(".react-flow__handle.source").first().dragTo(
    target.locator(".react-flow__handle.target").first(), { steps: 18 },
  );
}

test("混搭能从空白画布创建，侧栏也有快捷入口", async ({ page }) => {
  await add(page, "混搭", 220, 180);
  await expect(page.locator(".react-flow__node-mix")).toBeVisible();
  await expect(page.getByRole("button", { name: "新增混搭" })).toBeVisible();
});

test("两个独立参考可同时连入探索，取色须手动确认", async ({ page }) => {
  await add(page, "参考", 180, 120);
  const refs = page.locator(".react-flow__node-style");
  await refs.first().locator("input[type=file]").first().setInputFiles("public-assets/website/previews/poppy.jpg");
  await expect(refs.first().getByRole("img").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "提取风格", exact: true })).toBeVisible();
  await add(page, "参考", 180, 600);
  const explore = page.locator(".react-flow__node-generate");
  await wire(refs.first(), explore);
  await expect(explore.locator('[aria-label="探索输入"]')).toContainText("poppy");
  await wire(refs.nth(1), explore);
  await expect(explore.locator('[aria-label="探索输入"] > span[title]')).toHaveCount(3);
  // Extend the reference to a palette through the same drop menu a user sees.
  // Find blank canvas after auto-fit instead of assuming fixed screen coordinates.
  const point = await page.evaluate(() => {
    for (let y = 280; y < innerHeight - 220; y += 80) {
      for (let x = 720; x < innerWidth - 400; x += 80) {
        if (document.elementFromPoint(x, y)?.matches(".react-flow__pane")) return { x, y };
      }
    }
    throw new Error("未找到可放置配色节点的空白画布");
  });
  const handle = refs.first().locator(".react-flow__handle.source").first();
  await handle.hover();
  await page.mouse.down();
  await page.mouse.move(point.x, point.y, { steps: 18 });
  await page.mouse.up();
  await page.getByRole("button", { name: "配色", exact: true }).click();
  const palette = page.locator(".react-flow__node-palette");
  const sample = palette.getByRole("button", { name: "从连线取色" });
  await expect(sample).toBeEnabled();
  await sample.click();
  await expect(page.getByText("已从连线取色", { exact: true })).toBeVisible();
});

test("两张主图冲突可在探索内解决，刷新后仍保留连线用途", async ({ page }) => {
  const assets = page.locator(".react-flow__node-asset");
  const explore = page.locator(".react-flow__node-generate");
  for (const [i, y] of [120, 595].entries()) {
    await add(page, "主图", 175, y);
    const asset = assets.nth(i);
    await asset.locator("input[type=file]").first().setInputFiles(i ? "public-assets/website/previews/alps.jpg" : "public-assets/website/previews/poppy.jpg");
    await expect(asset.getByRole("img").first()).toBeVisible();
    await wire(asset, explore);
    await expect(explore.getByRole("combobox")).toHaveCount(i + 1);
    // Local exploration expands the card and moves its input handle.
    if (i === 0) await expect(explore.getByText("A", { exact: true })).toBeVisible();
  }
  const alert = explore.getByText(/只保留一张主图/);
  await expect(alert).toBeVisible();
  await explore.getByRole("combobox").last().selectOption("reference");
  await expect(alert).toHaveCount(0);
  await expect(explore.getByRole("combobox").first()).toHaveValue("main");
  await page.reload();
  await expect(explore.getByRole("combobox").last()).toHaveValue("reference");
  await expect(alert).toHaveCount(0);
});
