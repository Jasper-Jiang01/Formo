import { expect, test } from "@playwright/test";

test.use({ reducedMotion: "reduce", viewport: { width: 1920, height: 1180 } });

test.beforeEach(async ({ page }) => {
  await page.goto("/#/workspace");
  await page.getByRole("button", { name: "新建项目" }).first().click();
  await expect(page.getByRole("heading", { name: "从哪里开始？" })).toBeVisible();
});

test("新画布从 100% 开始，缩放、双击添加和既有项目画布互不干扰", async ({ page }) => {
  const zoom = page.getByRole("group", { name: "画布缩放" });
  await expect(zoom).toContainText("100%");
  await expect(page.getByRole("button", { name: "打开 AI 创意助手" })).toHaveCount(1);
  await expect(page.locator(".canvas-action-bar")).toHaveCount(0);
  await page.keyboard.press("Control+/");
  await expect(page.getByRole("textbox", { name: "向 AI 创意助手发送指令" })).toBeFocused();
  await page.getByRole("button", { name: "收起 AI 创意助手" }).click();
  await zoom.getByRole("button", { name: "放大" }).click();
  await expect(zoom).toContainText("120%");
  await zoom.getByRole("button", { name: "适应视野" }).click();
  await expect(zoom).toContainText("100%");
  await page.mouse.dblclick(320, 230);
  const menu = page.getByRole("menu", { name: "添加节点" });
  await menu.getByRole("menuitem", { name: /^配色/ }).click();
  await expect(page.locator(".react-flow__node-palette")).toBeVisible();
  await expect(page.locator(".canvas-start")).toHaveCount(0);
  await expect(page.locator(".studio-rail")).toBeVisible();
});

test("点击写下需求直接出节点流程且无弹窗打断，刷新后不再展示起点", async ({ page }) => {
  await page.getByRole("button", { name: /写下需求/ }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator(".react-flow__node-brief")).toHaveCount(1);
  await expect(page.locator(".react-flow__node-generate")).toHaveCount(1);
  await page.reload();
  await expect(page.locator(".react-flow__node-brief")).toHaveCount(1);
  await expect(page.locator(".canvas-start")).toHaveCount(0);
});

test("添加参考会创建参考节点，主图入口独立保留", async ({ page }) => {
  await page.getByRole("button", { name: "添加参考", exact: true }).click();
  const reference = page.locator(".react-flow__node-style");
  await expect(reference.getByText("参考", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "新增主图", exact: true })).toBeVisible();
});

test("添加主图后进入画布，导入为独立的主图节点", async ({ page }) => {
  const picker = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: /添加主图/ }).click();
  await (await picker).setFiles("public-assets/website/previews/poppy.jpg");
  await expect(page.locator(".react-flow__node-asset")).toBeVisible();
  await expect(page.locator(".canvas-start")).toHaveCount(0);
});

test("窄屏保留三个起点、项目对话与模板选择", async ({ page }) => {
  for (const [width, height] of [[320, 568], [390, 844], [844, 390], [1024, 768]]) {
    await page.setViewportSize({ width, height });
    const cards = page.getByRole("region", { name: "选择创作起点" }).getByRole("button");
    await expect(cards).toHaveCount(3);
    for (const card of await cards.all()) await expect(card).toBeInViewport({ ratio: 0.98 });
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "打开 AI 创意助手" }).click();
  await expect(page.getByRole("complementary", { name: "AI 创意助手" })).toBeVisible();
  await page.getByRole("button", { name: "收起 AI 创意助手" }).click();
  await page.getByRole("button", { name: /使用模板/ }).click();
  const apply = page.getByRole("button", { name: "一键套用" }).first();
  await expect(apply).toBeVisible();
  await apply.click();
  await expect(page.locator(".canvas-start")).toHaveCount(0);
  await expect(page.locator(".react-flow__node-style")).toHaveCount(1);
});
