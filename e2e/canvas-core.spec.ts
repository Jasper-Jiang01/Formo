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

  test("2. 画布左栏添加「配色」与「混搭」节点并渲染正常", async ({ page }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.goto("/");
    await page.getByRole("button", { name: "新建项目" }).first().click();
    await expect(page.locator(".react-flow")).toBeVisible({ timeout: 15_000 });

    // Open node picker drawer and add Palette node
    await page.getByRole("button", { name: "添加节点" }).click();
    await expect(page.getByText("辅助节点")).toBeVisible();
    await page.locator("aside, nav").getByRole("button", { name: /^配色/ }).first().click();
    await expect(page.getByText(/新色板|独立色板|配色 ·/).first()).toBeVisible({ timeout: 10_000 });

    // Open node picker drawer and add Mix node
    await page.getByRole("button", { name: "添加节点" }).click();
    await expect(page.getByText("辅助节点")).toBeVisible();
    await page.locator("aside, nav").getByRole("button", { name: /^混搭/ }).first().click();
    await expect(page.getByText(/混搭 ·|多来源融合|N → 1/).first()).toBeVisible({ timeout: 10_000 });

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
