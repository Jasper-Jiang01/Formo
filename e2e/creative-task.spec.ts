import { readFile } from "node:fs/promises";
import { expect, type Page, test } from "@playwright/test";

test.use({ reducedMotion: "reduce", viewport: { width: 1520, height: 980 } });

const photo = (name: string) => "public-assets/website/previews/" + name + ".jpg";
const panel = (page: Page) => page.getByRole("complementary", { name: "AI 创意助手" });
const task = (page: Page) => panel(page).getByRole("region", { name: "创意任务" });
async function send(page: Page, text: string) {
  await panel(page).getByRole("textbox", { name: "向 AI 创意助手发送指令" }).fill(text);
  await panel(page).getByRole("button", { name: "发送指令", exact: true }).click();
}
async function open(page: Page, images: string[] = [], failSlot?: number) {
  const calls: {
    task: string;
    body: { image: string; styleImages: string[]; prompts: string[] };
  }[] = [];
  const previews = await Promise.all(
    ["poppy", "alps", "bloom"].map(
      async (name) => "data:image/jpeg;base64," + (await readFile(photo(name))).toString("base64"),
    ),
  );
  const offer = { model: "gpt-image-1", provider: "Test", units: 4, version: "v1" };
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/v1/capabilities")
      return route.fulfill({
        json: {
          catalog: {
            fast: {},
            balanced: { edit: { ...offer, multiImage: offer }, generate: offer },
            high: {},
          },
          usage: { available: 40, limit: 40, held: 0, recent: [] },
          maxTask: 40,
        },
      });
    if (path === "/api/v1/explorations") {
      const body = route.request().postDataJSON();
      calls.push(body);
      return route.fulfill({
        json: {
          model: offer.model,
          items: body.body.prompts.map((_: string, i: number) =>
            i === failSlot ? {} : { data: [{ url: previews[calls.length === 2 ? 1 : i] }] },
          ),
        },
      });
    }
    return route.fulfill({ status: 404, json: {} });
  });
  await page.goto("/#/workspace");
  await page.getByRole("button", { name: "新建项目" }).first().click();
  await expect(page.getByRole("button", { name: /写下需求/ })).toBeVisible();
  await page.keyboard.press("Control+/");
  if (images.length) {
    const picker = page.waitForEvent("filechooser");
    await panel(page).getByLabel("上传图片到创意助手").click();
    await (await picker).setFiles(images.map(photo));
  }
  return calls;
}
test("两张图探索，取消保留流程，确认后选 B 制作样机，刷新与追加杯子不重复扣费", async ({
  page,
}) => {
  const calls = await open(page, ["poppy", "alps"]);
  await send(
    page,
    "保留第一张图的主体，参考第二张图的蓝天和装饰，出三个方形图案，我选一个印在手提袋上",
  );
  const quote = page.getByRole("dialog", { name: "视觉探索" });
  await expect(quote).toContainText("12 积分");
  await expect(quote.getByRole("img")).toHaveCount(2);
  await quote.getByRole("button", { name: "取消" }).click();
  await expect(page.locator(".react-flow__node-asset")).toHaveCount(2);
  await expect(page.locator(".react-flow__node-asset").getByText("风格参考", { exact: true })).toHaveCount(1);
  await expect(page.locator(".react-flow__edge")).toHaveCount(3);
  await expect(page.locator(".react-flow__node-mockup")).toHaveCount(0);
  expect(calls).toHaveLength(0);
  await task(page).getByRole("button", { name: "继续生成" }).click();
  await quote.getByRole("button", { name: "确认生成" }).click();
  await expect(task(page).getByLabel("选择方向 B")).toBeEnabled();
  for (const label of ["A", "B", "C"]) {
    await expect(task(page).getByLabel("选择方向 " + label)).toBeEnabled();
  }
  await panel(page).screenshot({
    path: test.info().outputPath("pick.png"),
    animations: "disabled",
  });
  await task(page).getByLabel("选择方向 B").click();
  expect(calls).toHaveLength(1);
  expect(calls[0]?.body.prompts).toHaveLength(3);
  // User-directed prompts must not reintroduce fixed staging or props from the old presets.
  for (const prompt of calls[0]!.body.prompts) {
    expect(prompt.trim()).not.toHaveLength(0);
    expect(prompt).not.toMatch(/frontal close view|Wide establishing shot|S-curve/i);
  }
  expect(calls[0]?.body.styleImages).toHaveLength(1);
  const tote = page.getByAltText("帆布手提袋", { exact: true });
  await expect(tote).toBeVisible();
  await expect(task(page)).toContainText("方向 B");
  await expect(task(page).getByAltText("当前任务预览")).toBeVisible();
  expect(
    (await task(page).getByAltText("当前任务预览").getAttribute("src")) ===
      (await tote.getAttribute("src")),
  ).toBe(true);
  await panel(page).screenshot({
    path: test.info().outputPath("tote.png"),
    animations: "disabled",
  });
  await task(page).getByRole("button", { name: "AI 实景" }).click();
  await page
    .getByRole("dialog", { name: /AI 实景/ })
    .getByRole("button", { name: "取消" })
    .click();
  await page.reload();
  await expect(tote).toBeVisible();
  await page.getByRole("button", { name: "打开 AI 创意助手" }).click();
  await expect(task(page)).toContainText("方向 B");
  await send(page, "再来一个咖啡杯");
  await expect(page.getByAltText("咖啡杯", { exact: true })).toBeVisible();
  await expect(tote).toBeVisible();
  await expect(page.locator(".react-flow__node-edit")).toHaveCount(1);
  await send(page, "换成手机样机");
  await expect(page.getByAltText("手机屏幕", { exact: true })).toBeVisible();
  await expect(page.locator(".react-flow__node-mockup")).toHaveCount(2);
  expect(calls).toHaveLength(1);
});
test("只搭流程不弹报价，撤销后不遗留节点", async ({ page }) => {
  const calls = await open(page);
  await send(page, "只搭一个咖啡品牌活动海报流程，先不生成");
  await expect(task(page)).toContainText("海报设计");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await send(page, "撤销");
  await expect(task(page)).toHaveCount(0);
  await expect(page.locator(".react-flow__node-brief textarea")).toHaveValue("");
  await expect(page.locator(".react-flow__node-generate")).toHaveCount(1);
  expect(calls).toHaveLength(0);
});

test("模糊的两图输入先选主图，直接制作本地样机并一次撤销", async ({ page }) => {
  const calls = await open(page, ["poppy", "alps"]);
  await send(page, "放到手提袋上");
  await expect(task(page)).toContainText("要使用哪张图");
  await expect(page.locator(".react-flow__node-asset")).toHaveCount(0);
  await task(page).getByRole("button", { name: "图 2" }).click();
  await expect(page.getByAltText("帆布手提袋", { exact: true })).toBeVisible();
  await expect(page.locator(".react-flow__node-asset")).toHaveCount(1);
  await expect(page.locator(".react-flow__node-generate")).toHaveCount(0);
  await send(page, "撤销");
  await expect(page.locator(".react-flow__node-asset")).toHaveCount(0);
  await expect(page.locator(".react-flow__node-mockup")).toHaveCount(0);
  expect(calls).toHaveLength(0);
});

test("单版失败只重试该版，取消后从画布选稿做样机", async ({ page }) => {
  const calls = await open(page, [], 1);
  await send(page, "画三版植物插画，选好后制作手提袋样机");
  const quote = page.getByRole("dialog", { name: "视觉探索" });
  await quote.getByRole("button", { name: "确认生成" }).click();
  await task(page).getByLabel("重试方向 B").click();
  const retry = page.getByRole("dialog", { name: "方向换版" });
  await expect(retry).toContainText("4 积分");
  await retry.getByRole("button", { name: "取消" }).click();
  await expect(task(page).getByLabel("选择方向 A")).toBeEnabled();
  await page
    .locator(".react-flow__node-generate")
    .getByLabel("选中方向 A", { exact: true })
    .first()
    .click();
  await page.getByRole("button", { name: /用方向 A 继续制作样机/ }).click();
  await expect(page.locator(".react-flow__node-mockup")).toHaveCount(1);
  await expect(page.locator(".react-flow__node-series")).toHaveCount(0);
  await expect(task(page)).not.toContainText("延展尺寸");
  expect(calls).toHaveLength(1);
});

test("缺失的 B 可单独补齐，不改动 A 和 C", async ({ page }) => {
  const calls = await open(page, [], 1);
  await send(page, "画三版城市插画");
  await page
    .getByRole("dialog", { name: "视觉探索" })
    .getByRole("button", { name: "确认生成" })
    .click();
  const image = (letter: string) =>
    task(page)
      .getByLabel("选择方向 " + letter)
      .locator("img")
      .getAttribute("src");
  const a = await image("A"),
    c = await image("C");
  await send(page, "重试失败的方向");
  await page
    .getByRole("dialog", { name: "方向换版" })
    .getByRole("button", { name: "确认生成" })
    .click();
  await expect(task(page).getByLabel("选择方向 B")).toBeEnabled();
  expect(calls.map((c) => c.body.prompts.length)).toEqual([3, 1]);
  expect((await image("A")) === a && (await image("C")) === c).toBe(true);
  await send(page, "选 B 做咖啡杯样机");
  await expect(task(page)).toContainText("方向 B");
  await expect(page.getByAltText("咖啡杯", { exact: true })).toBeVisible();
});

test("停止生成保留草稿，不推进下游，新项目不继承任务", async ({ page }) => {
  await open(page);
  let release!: () => void;
  const blocked = new Promise<void>((resolve) => {
    release = resolve;
  });
  let started = 0;
  await page.route("**/api/v1/explorations", async (route) => {
    started++;
    await blocked;
    await route.fulfill({ status: 502, json: { error: "模拟中断" } });
  });
  try {
    await send(page, "生成三版品牌插画，选好后做手提袋样机");
    await page
      .getByRole("dialog", { name: "视觉探索" })
      .getByRole("button", { name: "确认生成" })
      .click();
    await expect.poll(() => started).toBe(1);
    await task(page).getByRole("button", { name: "停止任务" }).click();
  } finally {
    release();
  }
  await expect(task(page).getByRole("button", { name: "继续生成" })).toBeVisible();
  await expect(page.locator(".react-flow__node-mockup")).toHaveCount(0);
  await page.getByRole("button", { name: "返回工作台" }).click();
  await page.getByRole("button", { name: "新建项目" }).first().click();
  await expect(page.getByRole("button", { name: /写下需求/ })).toBeVisible();
  await page.keyboard.press("Control+/");
  await expect(panel(page)).toBeVisible();
  await expect(task(page)).toHaveCount(0);
  expect(started).toBe(1);
});
test("换背景打开精修，关闭和再次进入不复制图片也不提交", async ({ page }) => {
  const calls = await open(page, ["alps"]);
  await send(page, "保留主体，把背景换成清晨的海边");
  const editor = page.getByRole("dialog", { name: "局部精修" });
  await expect(editor).toBeVisible();
  await editor.getByLabel("关闭修图").click();
  await task(page).getByRole("button", { name: "继续精修" }).click();
  await expect(editor).toBeVisible();
  await editor.getByLabel("关闭修图").click();
  await expect(page.locator(".react-flow__node-asset")).toHaveCount(1);
  expect(calls).toHaveLength(0);
});
