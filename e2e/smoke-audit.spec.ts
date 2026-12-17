import { expect, test } from "@playwright/test";

test.describe("Altera Studio Full-Site Smoke Audit", () => {
  test("高频核心弹窗、主题切换与画布基础交互全程零页面异常", async ({ page }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");

    // 1. 新建项目进入画布
    await page.getByRole("button", { name: "新建项目" }).first().click();
    await expect(page.locator(".react-flow")).toBeVisible({ timeout: 15_000 });

    // 2. 打开「生成设置」弹窗，测试新 SegmentedControl 切换并保存
    const settingsBtn = page.getByRole("button", { name: /模型|智能选择|仅本机|生成设置/ }).first();
    await expect(settingsBtn).toBeVisible({ timeout: 5_000 });
    await settingsBtn.click();
    const settingsDialog = page.getByRole("dialog");
    await expect(settingsDialog).toBeVisible({ timeout: 5_000 });
    await expect(settingsDialog).toContainText("生成设置");
    await settingsDialog.getByRole("button", { name: /仅本机/ }).click();
    await expect(settingsDialog).toContainText("本机隐私模式");
    await settingsDialog.getByRole("button", { name: /智能选择/ }).click();
    await settingsDialog.getByRole("button", { name: "保存设置" }).click();
    await expect(settingsDialog).toBeHidden();

    // 3. 打开「分享」弹窗并关闭
    const shareBtn = page.getByRole("button", { name: /分享/ }).first();
    await expect(shareBtn).toBeVisible({ timeout: 5_000 });
    await shareBtn.click();
    const shareDialog = page.getByRole("dialog");
    await expect(shareDialog).toBeVisible({ timeout: 5_000 });
    await expect(shareDialog).toContainText("分享只读示例");
    await shareDialog.getByRole("button", { name: "关闭" }).click();
    await expect(shareDialog).toBeHidden();

    // 4. 切换深浅主题
    const themeBtn = page.getByRole("button", { name: /切换(?:浅色|深色)主题|主题/ }).first();
    if (await themeBtn.isVisible()) {
      const beforeTheme = await page.evaluate(
        () => document.documentElement.getAttribute("data-theme") || "dark",
      );
      await themeBtn.click();
      const afterTheme = await page.evaluate(
        () => document.documentElement.getAttribute("data-theme") || "dark",
      );
      expect(afterTheme).not.toBe(beforeTheme);
      // 恢复主题
      await themeBtn.click();
    }

    // 5. 返回工作台首页
    await page.getByRole("button", { name: /工作台/ }).first().click();
    await expect(page.getByRole("button", { name: "新建项目" }).first()).toBeVisible({
      timeout: 10_000,
    });

    expect(pageErrors).toEqual([]);
  });
});
