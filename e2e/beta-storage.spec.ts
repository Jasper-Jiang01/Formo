import { expect, test } from "@playwright/test";

test("两位用户和本机游客的项目分开，跨标签退出后回到游客目录", async ({ page, context }) => {
  const session = async (id: string) => page.evaluate((id) => {
    if (!id) localStorage.removeItem("altera_auth_session_v1");
    else localStorage.setItem("altera_auth_session_v1", JSON.stringify({
      user: { id, name: id }, accessToken: "fixture", expiresAt: Date.now() + 3600000,
    }));
  }, id);
  await page.goto("/#/workspace");
  await session("A");
  await page.reload();
  await page.getByRole("button", { name: "新建项目", exact: true }).first().click();
  await expect(page.locator(".react-flow")).toBeVisible();
  await page.getByTitle("点击重命名项目").click();
  await page.getByLabel("重命名项目").fill("A 的草稿");
  await page.getByLabel("重命名项目").press("Enter");
  await page.getByRole("button", {name:"返回工作台"}).click();
  await expect(page.getByRole("main").getByText("A 的草稿").first()).toBeVisible();
  await session("B");
  await page.reload();
  await expect(page.getByRole("heading", {name: "最近项目"})).toBeVisible();
  await expect(page.getByText("A 的草稿")).toHaveCount(0);
  await session("A");
  await page.reload();
  await expect(page.getByRole("main").getByText("A 的草稿").first()).toBeVisible();
  const other = await context.newPage();
  await other.goto("/");
  await other.evaluate(() => localStorage.removeItem("altera_auth_session_v1"));
  await expect(page.getByText(/游客项目保存在此浏览器/)).toBeVisible();
  await expect(page.getByText("A 的草稿")).toHaveCount(0);
  await other.close();
});
