import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";

test("3 步引导流：结构化填需求 -> 选基因生成 D 稿 -> 导出可编辑 SVG 与系列延展", async ({
  page,
}) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (err) => pageErrors.push(err.message));

  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/#/workspace");
  await page.getByRole("button", { name: "从我的需求开始", exact: true }).first().click();

  await expect(page.getByRole("heading", { name: /先给你 3 个差异方向/ })).toBeVisible({
    timeout: 10_000,
  });
  await page.getByPlaceholder(/夏日柠檬气泡水/).fill("玻璃海");
  await page.getByPlaceholder(/限时 7 天/).fill("听见潮汐 · 2027年6月12日 19:30 · 厦门音乐厅");
  await page.getByPlaceholder(/立即抢购/).fill("立即购票");

  await page.getByRole("button", { name: /生成 3 个方向/ }).click();
  await expect(page.getByRole("heading", { name: /挑出你喜欢的配色和版式/ })).toBeVisible({
    timeout: 10_000,
  });

  await page.getByRole("button", { name: "借它的配色" }).first().click();
  await page.getByRole("button", { name: "留它的版式" }).nth(1).click();
  await page.getByRole("button", { name: /生成组合稿/ }).click();
  await expect(page.getByRole("heading", { name: "你的组合稿 D 已生成" })).toBeVisible({
    timeout: 10_000,
  });

  const slider = page.getByRole("slider", { name: "原稿与组合稿对比滑杆" });
  await expect(slider).toHaveCount(0);
  await page.getByRole("button", { name: "滑动对比" }).click();
  await expect(slider).toHaveValue("50");
  await page.getByRole("button", { name: "看完整 D 稿" }).click();
  await page.getByRole("button", { name: "并排对比" }).click();
  await expect(page.getByRole("dialog")).toContainText("组合稿");
  await page.getByRole("button", { name: "返回结果" }).click();

  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "导出可编辑 SVG" }).click();
  const download = await downloadPromise;
  const svgPath = await download.path();
  expect(svgPath).not.toBeNull();
  const svg = await readFile(svgPath!, "utf8");
  for (const text of ["玻璃海", "听见潮汐", "2027年6月12日", "19:30", "厦门音乐厅", "立即购票"]) {
    expect(svg).toContain(text);
  }

  await page.getByRole("button", { name: /一键延展整套物料/ }).click();
  await expect(page.getByText(/主海报|社媒方图|活动横幅/).first()).toBeVisible({ timeout: 10_000 });
  expect(pageErrors).toEqual([]);
});

test("首页四尺寸物料标题一致且可带入画布、刷新恢复正常，返回首页可见已保存项目", async ({
  page,
}) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (err) => pageErrors.push(err.message));

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/#/workspace");
  await page.getByRole("button", { name: "首页", exact: true }).click();
  await page.getByRole("tab", { name: /生成一整套物料/ }).click();

  // Initial input and SVG previews must share the same title ("月球漫游")
  const titleInput = page.getByPlaceholder("输入你的活动名称…");
  await expect(titleInput).toHaveValue("月球漫游");

  await page.getByRole("button", { name: "带这套 4 尺寸进画布" }).click();
  await expect(page.locator(".react-flow")).toBeVisible({ timeout: 15_000 });
  const seriesNode = page.locator(".react-flow__node-series").first();
  await expect(seriesNode).toBeVisible({ timeout: 10_000 });
  await expect(seriesNode).toContainText("月球漫游");
  await seriesNode.getByRole("button", { name: /展开.*设置/ }).click();
  const detail = page.getByRole("dialog");
  await expect(detail).toContainText("4 种尺寸");
  await detail.getByLabel("包含竖版快拍").uncheck();
  await expect(detail).toContainText("3 种尺寸");
  await detail.getByLabel("包含竖版快拍").check();
  await detail.getByRole("button", { name: "返回画布" }).click();
  await expect(detail).toBeHidden();

  // Reload to verify IndexedDB persistence & recovery
  await page.reload();
  await expect(page.locator(".react-flow")).toBeVisible({ timeout: 15_000 });
  await expect(page.locator(".react-flow__node-series").first()).toContainText("月球漫游", {
    timeout: 10_000,
  });

  await page
    .getByRole("button", { name: /工作台/ })
    .first()
    .click();
  await expect(page.getByRole("button", { name: "新建项目" }).first()).toBeVisible({
    timeout: 10_000,
  });
  await expect(page.getByText(/月球漫游 · 整套物料/).first()).toBeVisible({ timeout: 10_000 });
  expect(pageErrors).toEqual([]);
});
