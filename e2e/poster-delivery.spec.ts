import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";

test("3 步引导流：结构化填需求 -> 选基因生成 D 稿 -> 导出可编辑 SVG 与系列延展", async ({ page }) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (err) => pageErrors.push(err.message));

  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/");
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

test("首页组合稿经 3 步向导进入画布后文案一致，返回首页可看到已保存项目", async ({ page }) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (err) => pageErrors.push(err.message));

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await page.getByRole("button", { name: /A1 · 落日橘海/ }).click();
  await page.getByRole("button", { name: /B1 · 居中展演/ }).click();

  await page.getByRole("button", { name: "试一次混搭" }).click();
  await expect(page.getByText(/当前组合：/)).toBeVisible({ timeout: 10_000 });
  await page.getByRole("button", { name: /生成组合稿/ }).click();
  await expect(page.getByRole("heading", { name: "你的组合稿 D 已生成" })).toBeVisible({
    timeout: 10_000,
  });

  await page.getByRole("button", { name: "继续编辑" }).click();
  await expect(page.locator(".react-flow")).toBeVisible({ timeout: 15_000 });
  const mixNode = page.locator(".react-flow__node-mix").first();
  await expect(mixNode).toBeVisible({ timeout: 10_000 });
  await expect(mixNode).toContainText("纸上春天");

  await page.getByRole("button", { name: /工作台/ }).first().click();
  await expect(page.getByRole("button", { name: "新建项目" }).first()).toBeVisible({
    timeout: 10_000,
  });
  expect(pageErrors).toEqual([]);
});
