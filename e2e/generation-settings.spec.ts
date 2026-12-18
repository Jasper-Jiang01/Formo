import { expect, test, type Page } from "@playwright/test";

async function openSettings(page: Page, free = false) {
  const offer = { model: "studio", provider: "Test", version: "1", units: 1 };
  const routes = { vision: offer, plan: { ...offer, units: 2 } };
  await page.route("**/api/v1/capabilities", (route) =>
    route.fulfill({
      json: {
        catalog: { fast: routes, balanced: routes, high: routes },
        usage: { available: 27, limit: 30, held: 0, recent: [] },
        maxTask: 30,
        agentPlan: true,
        tier: free
          ? { id: "free", label: "免费体验", allowedQualities: ["fast"], maxDirections: 3 }
          : undefined,
      },
    }),
  );
  await page.goto("/#/project/default");
  await page.getByRole("button", { name: /积分与生成设置/ }).click();
  const dialog = page.getByRole("dialog", { name: "积分与生成设置" });
  await expect(dialog.getByRole("meter")).toHaveAttribute("aria-valuenow", "90");
  return dialog;
}

test("设置草稿支持取消与保存，切换画质档位不提交生成请求", async ({ page }) => {
  const requests: string[] = [];
  await page.route("**/api/**", async (route) => {
    if (route.request().method() === "POST") {
      requests.push(route.request().url());
      await route.abort();
    } else {
      await route.fallback();
    }
  });
  const dialog = await openSettings(page);
  const fast = dialog.getByRole("button", { name: /快速预览/ });
  const balanced = dialog.getByRole("button", { name: /日常创作/ });
  await expect(balanced).toHaveAttribute("aria-pressed", "true");
  await fast.click();
  await expect(fast).toHaveAttribute("aria-pressed", "true");
  await dialog.getByRole("button", { name: "取消" }).click();
  await page.getByRole("button", { name: /积分与生成设置/ }).click();
  await expect(balanced).toHaveAttribute("aria-pressed", "true");
  await fast.click();
  await dialog.getByRole("button", { name: "保存设置" }).click();
  await page.reload();
  await page.getByRole("button", { name: /积分与生成设置/ }).click();
  await expect(fast).toHaveAttribute("aria-pressed", "true");
  expect(requests).toEqual([]);
});

test("窄屏下尊重订阅限制且弹窗无横向溢出", async ({ page }) => {
  const dialog = await openSettings(page, true);
  await page.setViewportSize({ width: 320, height: 568 });
  await expect(dialog.getByRole("button", { name: /快速预览/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(dialog.getByRole("button", { name: /日常创作/ })).toBeDisabled();
  await expect(dialog.getByRole("button", { name: /细节优先/ })).toBeDisabled();
  await expect(dialog.getByRole("button", { name: "保存设置" })).toBeInViewport({ ratio: 1 });
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await dialog.getByRole("button", { name: "保存设置" }).click();
  await expect(dialog).toBeHidden();
});
