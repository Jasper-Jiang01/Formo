import { readFile } from "node:fs/promises";
import { expect, type Page, test } from "@playwright/test";

test.use({ reducedMotion: "reduce", viewport: { width: 1440, height: 900 } });

async function clickButton(page: Page, name: string | RegExp) {
  await page
    .getByRole("button", { name, exact: typeof name === "string" })
    .first()
    .click();
}

test.beforeEach(async ({ page }) => {
  await page.goto("/#/workspace");
});

test("从多张图片开始时，首图和参考连入同一次探索，刷新后仍保留用途", async ({ page }) => {
  await clickButton(page, "新建项目");
  const picker = page.waitForEvent("filechooser");
  await clickButton(page, /添加主图/);
  await (await picker).setFiles([
    "public-assets/website/previews/poppy.jpg",
    "public-assets/website/previews/alps.jpg",
  ]);
  const explore = page.locator(".react-flow__node-generate");
  for (let i = 0; i < 2; i++) {
    await expect(explore).toHaveCount(1);
    await expect(explore.getByRole("combobox", { name: /poppy.jpg 在此探索中的用途/ })).toHaveValue(
      "main",
    );
    await expect(explore.getByRole("combobox", { name: /alps.jpg 在此探索中的用途/ })).toHaveValue(
      "reference",
    );
    await expect(explore.getByRole("button", { name: "开始探索" })).toBeEnabled();
    if (!i) {
      await expect(page.getByText("已保存到本机", { exact: true })).toBeVisible();
      await page.reload();
    }
  }
});

test("空项目套用视觉模板仅有一组探索，上传后可手动启动", async ({ page }) => {
  await clickButton(page, "新建项目");
  await clickButton(page, /使用模板/);
  await clickButton(page, "一键套用");
  const run = page.getByRole("button", { name: "开始探索" });
  await expect(page.getByText("请在主图节点上传图片", { exact: true })).toBeVisible();
  await expect(run).toBeDisabled();
  await expect(page.locator(".react-flow__node-generate")).toHaveCount(1);
  await expect(page.locator(".react-flow__node-brief")).toHaveCount(0);
  const picker = page.waitForEvent("filechooser");
  await page.locator(".react-flow__node-asset").getByRole("button", { name: "上传图片" }).click();
  await (await picker).setFiles("public-assets/website/previews/poppy.jpg");
  await expect(page.getByText("输入已就绪，可探索不同视觉效果")).toBeVisible();
  await expect(run).toBeEnabled();
  await expect(page.locator(".altera-tile-enter")).toHaveCount(0);
});

test("底栏与顶部导出跟随所选方向，混搭创建独立组合稿", async ({ page }) => {
  await clickButton(page, "月球漫游");
  const tiles = page.locator('.altera-tile-enter [title^="单击选中方向"]');
  await tiles.first().click();
  const first = page.waitForEvent("download");
  await page
    .getByRole("group", { name: "方向 A 操作" })
    .getByRole("button", { name: "导出 A" })
    .click();
  await page
    .getByRole("dialog", { name: /导出前核对 · 方向 A/ })
    .getByRole("button", { name: "仍要导出" })
    .click();
  const a = await first;
  expect(a.suggestedFilename()).toContain("-A");
  await clickButton(page, "用此配色");
  await tiles.nth(1).click();
  await clickButton(page, "导出作品");
  const menu = page.getByRole("dialog", { name: "导出作品" });
  await expect(menu.locator('[aria-pressed="true"]')).toContainText("方向 B");
  const second = page.waitForEvent("download");
  await menu.getByRole("button", { name: "高清 PNG" }).click();
  await page
    .getByRole("dialog", { name: /导出前核对 · 方向 B/ })
    .getByRole("button", { name: "仍要导出" })
    .click();
  const b = await second;
  expect(b.suggestedFilename()).toContain("-B");
  expect((await readFile(await a.path())).equals(await readFile(await b.path()))).toBe(false);
  await clickButton(page, "用此版式");
  await clickButton(page, "收起混搭预览");
  await expect(page.getByRole("button", { name: "展开混搭预览" })).toContainText("A 配色 + B 版式");
  await clickButton(page, "展开混搭预览");
  await clickButton(page, "确认生成组合稿 D");
  await expect(page.getByText(/已生成组合稿/)).toBeVisible();
});

test("节点预览从菜单外侧展开，跟随选项并避开底部工具栏", async ({ page }) => {
  await clickButton(page, "新建项目");
  await clickButton(page, "添加节点");
  const drawer = page.locator("aside").filter({ hasText: "创作素材" });
  const row = drawer.getByRole("button", { name: /^设计需求/ });
  const preview = page.locator("[data-node-preview]");
  await row.hover();
  await expect(preview).toHaveAttribute("data-node-preview", "brief");
  await expect(preview).toHaveCSS("transform-origin", "0px 0px");
  await expect.poll(async () => {
    const [panel, option, card] = await Promise.all([
      drawer.boundingBox(), row.boundingBox(), preview.boundingBox(),
    ]);
    if (!panel || !option || !card) return false;
    return Math.abs(card.x - (panel.x + panel.width) - 8) < 1 && Math.abs(card.y - option.y) < 1;
  }).toBe(true);

  await page.setViewportSize({ width: 1024, height: 720 });
  await drawer.getByRole("button", { name: /^更多工具/ }).click();
  await drawer.getByRole("button", { name: /^样机/ }).hover();
  await expect(preview).toHaveAttribute("data-node-preview", "mockup");
  await expect(preview).toBeInViewport({ ratio: 1 });
  const card = await preview.boundingBox();
  const dock = await page.locator(".start-controls").boundingBox();
  expect(card!.y + card!.height).toBeLessThan(dock!.y);
  await page.mouse.move(990, 250);
  await expect(preview).toHaveCount(0);
});
