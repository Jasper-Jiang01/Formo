import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";

test("一键锁定分项文案，跨稿混搭、局部改稿与两处导出使用相同的地点核对", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/");
  const button = (name: string) => page.getByRole("button", { name, exact: true }).first();
  await button("从我的需求开始").click();
  await page.getByPlaceholder(/写几个关键词/).fill(
    "标题：玻璃海。副标题：听见潮汐。日期：2027年6月12日，时间：19:30，地点：厦门音乐厅。按钮：立即购票。白底黑字。",
  );
  await page.getByRole("button", { name: /一键锁定/ }).first().click();
  await expect(page.locator("button[aria-pressed=true]").filter({ hasText: "地点 · 厦门音乐厅" })).toBeVisible();
  const directions = page.getByText("本次方向", { exact: true });
  if (!(await directions.isVisible()) && await button("本机版式预览").isVisible()) {
    await button("本机版式预览").click();
  }
  await directions.click();
  await expect(page.locator('svg text[data-layer="sub"]').filter({ hasText: "厦门音乐厅" })).toHaveCount(3);
  await button("借配色").click();
  await page.getByRole("button", { name: "留版式", exact: true }).nth(1).click();
  await button("确认生成组合稿 D").click();
  await expect(button("局部编辑")).toBeVisible();
  await button("导出").click();
  const download = page.waitForEvent("download");
  await page.getByText("可编辑 SVG", { exact: true }).first().click();
  const svg = await readFile(await (await download).path(), "utf8");
  for (const text of ["玻璃海", "听见潮汐", "2027年6月12日", "19:30", "厦门音乐厅", "立即购票"]) {
    expect(svg).toContain(text);
  }

  await button("局部编辑").click();
  await button("说明 / 时间地点").click();
  const field = page.getByRole("textbox", { name: "说明 / 时间地点文案" });
  await field.fill("听见潮汐 · 2027年6月12日 19:30");
  await button("导出 SVG").click();
  await expect(page.getByText(/应保留「厦门音乐厅」/)).toBeVisible();
  await button("去修改").click();
  await expect(field).toHaveValue("听见潮汐 · 2027年6月12日 19:30");
  await button("保存修改").click();
  await button("导出").click();
  await page.getByText("可编辑 SVG", { exact: true }).first().click();
  await expect(page.getByText(/应保留「厦门音乐厅」/)).toBeVisible();
});

test("首页组合稿和画布中的主图与文案相同，项目缩略图来自已保存的设计", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /A1 · 落日橘海/ }).click();
  await page.getByRole("button", { name: /B1 · 居中展演/ }).click();
  const preview = page.locator("svg").filter({ has: page.locator("[data-motif]") }).last();
  const motif = await preview.locator("[data-motif]").getAttribute("data-motif");
  const text = await preview.locator("text").allTextContents();
  await page.getByRole("button", { name: "试一次混搭" }).click();
  await expect(page.getByText("确定性排版预览")).toBeVisible();
  const artwork = page.locator(".react-flow__node-mix svg").filter({ has: page.locator("[data-motif]") }).first();
  await expect(artwork.locator("[data-motif]")).toHaveAttribute("data-motif", motif!);
  expect(await artwork.locator("text").allTextContents()).toEqual(text);
  await page.getByRole("button", { name: /工作台/ }).first().click();
  await page.locator("article").filter({ hasText: "森林剪纸 × 票面分栏" }).first().scrollIntoViewIfNeeded();
  const cover = page.getByAltText("森林剪纸 × 票面分栏 作品预览").first();
  await expect(cover).toBeVisible();
  expect(decodeURIComponent((await cover.getAttribute("src"))!)).toContain("纸上春天");
});
