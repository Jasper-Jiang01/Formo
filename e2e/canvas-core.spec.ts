import { expect, test } from "@playwright/test";

test.describe("Altera Studio Core Canvas Flows", () => {
  test("1. Workspace Home -> 新建项目 -> 画布正常加载且无运行时报错", async ({ page }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.goto("/#/workspace");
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
      await page.goto("/#/workspace");
      await page.getByRole("button", { name: "新建项目" }).first().click();
      await expect(page.locator(".react-flow")).toBeVisible({ timeout: 15_000 });

      // Open node picker drawer and add Palette node
      await page.getByRole("button", { name: "添加节点" }).click();
      await expect(page.getByRole("searchbox", { name: "搜索节点" })).toBeVisible();
      await page.locator("aside, nav").getByRole("button", { name: /^配色/ }).first().click();
      const paletteEl = page.locator(".react-flow__node-palette").first();
      await expect(paletteEl).toBeVisible({ timeout: 10_000 });

      // Open node picker drawer and add Mix node
      await page.getByRole("button", { name: "添加节点" }).click();
      await expect(page.getByRole("searchbox", { name: "搜索节点" })).toBeVisible();
      await page.locator("aside, nav").getByRole("button", { name: /^混搭/ }).first().click();
      const mixEl = page.locator(".react-flow__node-mix").first();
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

  test("4. 模板库交互入口（拆解基因 / 产品摄影棚）均可正常带入画布且滑杆不跳值", async ({ page }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/#/workspace");
    await page.getByRole("button", { name: "画布模板", exact: true }).click();

    // Tab 1: 拆解一张设计 -> 带这组基因进画布
    await expect(page.getByRole("tab", { name: /拆解一张设计/ })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await page.getByRole("button", { name: "带这组基因进画布" }).click();
    await expect(page.locator(".react-flow")).toBeVisible({ timeout: 15_000 });
    await expect(page.locator(".react-flow__node-palette").first()).toBeVisible({ timeout: 10_000 });
    await expect(page.locator(".react-flow__node-style").first()).toBeVisible({ timeout: 10_000 });
    await expect(page.locator(".react-flow__node-brief").first()).toBeVisible({ timeout: 10_000 });

    // Return home -> Tab 3: 搭建产品摄影棚 -> 滑杆步进不跳值 -> 开棚拍进画布
    await page.getByRole("button", { name: /工作台/ }).first().click();
    await page.getByRole("button", { name: "画布模板", exact: true }).click();
    await page.getByRole("tab", { name: /搭建产品摄影棚/ }).click();
    await page.getByRole("button", { name: /平视正拍/ }).click();
    const slider = page.getByLabel("旋转产品白模机位角度");
    await slider.focus();
    for (let i = 0; i < 6; i++) await page.keyboard.press("ArrowRight");
    await expect(slider).toHaveValue("18");

    await page.getByRole("button", { name: "用这套机位布光开棚拍" }).click();
    await expect(page.locator(".react-flow")).toBeVisible({ timeout: 15_000 });
    await expect(page.locator(".react-flow__node-asset").first()).toBeVisible({ timeout: 10_000 });
    await expect(page.locator(".react-flow__node-generate").first()).toBeVisible({ timeout: 10_000 });
    expect(pageErrors).toEqual([]);
  });

  test("3. Radix ConfirmDialog 替代原生 window.confirm（无浏览器弹窗阻塞）", async ({ page }) => {
    let nativeDialogFired = false;
    page.on("dialog", async (dialog) => {
      nativeDialogFired = true;
      await dialog.dismiss();
    });

    await page.goto("/#/workspace");
    const createBtn = page.getByRole("button", { name: "新建项目" }).first();
    await expect(createBtn).toBeVisible({ timeout: 15_000 });

    // Open existing example project and trigger "重置示例" from Topbar — must open Radix ConfirmDialog
    await page.getByRole("main").getByRole("button", { name: "月球漫游", exact: true }).click();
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
