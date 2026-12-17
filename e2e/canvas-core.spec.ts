import { expect, test } from "@playwright/test";

test.describe("Altera Studio Core Canvas Flows", () => {
  test("1. Workspace Home -> 新建项目 -> 画布正常加载且无运行时报错", async ({ page }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.goto("/");
    const createBtn = page.getByRole("button", { name: "新建项目" }).first();
    await expect(createBtn).toBeVisible({ timeout: 15_000 });
    await createBtn.click();

    await expect(page.locator(".react-flow")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole("button", { name: "添加节点" })).toBeVisible();
    expect(pageErrors).toEqual([]);
  });

  test("2. 画布左栏添加「配色」与「混搭」节点在 1280×720 与 1440×900 下均自动入镜可见", async ({ page }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    for (const vp of [
      { width: 1280, height: 720 },
      { width: 1440, height: 900 },
    ]) {
      await page.setViewportSize(vp);
      await page.goto("/");
      await page.getByRole("button", { name: "新建项目" }).first().click();
      await expect(page.locator(".react-flow")).toBeVisible({ timeout: 15_000 });

      // Open node picker drawer and add Palette node
      await page.getByRole("button", { name: "添加节点" }).click();
      await expect(page.getByText("辅助节点")).toBeVisible();
      await page.locator("aside, nav").getByRole("button", { name: /^配色/ }).first().click();
      const paletteEl = page.getByText(/新色板|独立色板|配色 ·/).first();
      await expect(paletteEl).toBeVisible({ timeout: 10_000 });

      // Open node picker drawer and add Mix node
      await page.getByRole("button", { name: "添加节点" }).click();
      await expect(page.getByText("辅助节点")).toBeVisible();
      await page.locator("aside, nav").getByRole("button", { name: /^混搭/ }).first().click();
      const mixEl = page.getByText(/混搭 ·|多来源融合|N → 1/).first();
      await expect(mixEl).toBeVisible({ timeout: 10_000 });

      // Wait briefly for smooth pan animation and assert the Mix node is inside viewport bounds
      await page.waitForTimeout(350);
      const box = await mixEl.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.y).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(vp.width);
      expect(box!.y + box!.height).toBeLessThanOrEqual(vp.height);
    }

    expect(pageErrors).toEqual([]);
  });

  test("4. 首页切换「森林剪纸 + 票面分栏」点击试一次混搭后带入画布", async ({ page }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    await page.getByRole("button", { name: /A1 · 落日橘海/ }).click();
    await expect(page.getByRole("button", { name: /A2 · 森林剪纸/ })).toBeVisible();
    await page.getByRole("button", { name: /B1 · 居中展演/ }).click();
    await expect(page.getByRole("button", { name: /B2 · 票面分栏/ })).toBeVisible();

    await page.getByRole("button", { name: "试一次混搭" }).click();
    await expect(page.getByRole("heading", { name: /挑出你喜欢的配色和版式/ })).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByText(/演示项目副本.*纸上春天/)).toBeVisible();
    await page.getByRole("button", { name: /生成组合稿/ }).click();
    await expect(page.getByRole("heading", { name: "你的组合稿 D 已生成" })).toBeVisible({
      timeout: 10_000,
    });
    await page.getByRole("button", { name: "继续编辑" }).click();
    await expect(page.locator(".react-flow")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/纸上春天/).first()).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText(/混搭 ·/).first()).toBeVisible({ timeout: 10_000 });
    expect(pageErrors).toEqual([]);
  });

  test("3. Radix ConfirmDialog 替代原生 window.confirm（无浏览器弹窗阻塞）", async ({ page }) => {
    let nativeDialogFired = false;
    page.on("dialog", async (dialog) => {
      nativeDialogFired = true;
      await dialog.dismiss();
    });

    await page.goto("/");
    const createBtn = page.getByRole("button", { name: "新建项目" }).first();
    await expect(createBtn).toBeVisible({ timeout: 15_000 });

    // Create a project and trigger "重置示例" from Topbar — must open Radix ConfirmDialog
    await createBtn.click();
    await expect(page.locator(".react-flow")).toBeVisible({ timeout: 15_000 });

    await page.getByRole("button", { name: "重置示例" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible({ timeout: 5_000 });
    await expect(dialog).toContainText("替换为示例画布");
    await dialog.getByRole("button", { name: "取消" }).click();
    await expect(dialog).toBeHidden();

    expect(nativeDialogFired).toBe(false);
  });
});
