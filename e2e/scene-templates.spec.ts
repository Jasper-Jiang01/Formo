import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });

const scenarios = [
  ["展览海报", "mix", 5],
  ["产品摄影", "edit", 4],
  ["角色设计", "mockup", 5],
  ["图标配色", "material", 5],
] as const;

for (const [label, end, count] of scenarios) {
  test(label + " · 从首页打开完整模板，预览不发起云端任务", async ({ page }) => {
    const calls: string[] = [];
    await page.route("**/api/**", (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path === "/api/v1/explorations" || path === "/api/ai-proxy") calls.push(path);
      return route.fulfill({ status: 404, json: { error: "模拟离线" } });
    });
    await page.goto("/#/workspace");
    await page.getByRole("button", { name: "首页", exact: true }).click();
    const section = page.getByRole("region", { name: "场景模板" });
    await section.scrollIntoViewIfNeeded();
    await section.locator("img").evaluateAll((imgs) => Promise.all(imgs.map((im) => im.decode())));
    await section.getByRole("button", { name: new RegExp(label) }).click();
    const node = page.locator(".react-flow__node-" + end);
    await expect(node).toBeVisible();
    await expect(page.locator(".react-flow__node")).toHaveCount(count);
    await expect(page.locator(".react-flow__edge")).toHaveCount(count - 1);
    const tiles = page.locator(".react-flow__node-generate .altera-tile-enter");
    await expect(tiles).toHaveCount(3);
    if (end === "mix") {
      await expect(node).toContainText("Bloom");
      await expect(tiles.locator("svg image").first()).toHaveAttribute("href", "/website/bloom.jpg");
      await page.getByRole("button", { name: "返回工作台" }).click();
      const cover = page.getByAltText("高山花展 · 海报混搭 作品预览");
      await expect(cover).toBeVisible();
      const embedded = await cover.evaluate((img: HTMLImageElement) =>
        decodeURIComponent(img.src).includes("data:image/jpeg;base64,"),
      );
      expect(embedded).toBe(true);
    } else {
      await expect(tiles.locator("img")).toHaveCount(3);
      await tiles.locator("img").evaluateAll((images) => Promise.all(images.map((im) => im.decode())));
    }
    if (end === "edit") {
      await expect(node.locator('img[src$="water.jpg"]')).toBeVisible();
      await node.getByRole("button", { name: "跟随方向 B" }).click();
      await expect(node.locator('img[src$="studio-angle-warm.jpg"]')).toBeVisible();
    }
    if (end === "mockup" || end === "material") {
      const output = node.getByAltText(end === "mockup" ? "帆布手提袋" : "冰玻璃预览");
      await expect(output).toBeVisible();
      const before = await output.getAttribute("src");
      if (end === "mockup") await page.getByRole("button", { name: "跟随方向 B" }).click();
      else await node.getByLabel("选择主图方向").selectOption("B");
      await expect.poll(async () => (await output.getAttribute("src")) !== before).toBe(true);
      await output.evaluate((im: HTMLImageElement) => im.decode());
    }
    expect(calls).toEqual([]);
  });
}

test("模板库 · 窄屏和桌面可浏览每组的三张方案", async ({ page }) => {
  await page.goto("/#/workspace");
  await page.getByRole("button", { name: "画布模板", exact: true }).click();
  const gallery = page.getByRole("region", { name: "画布模板" });
  await expect(gallery.getByRole("button")).toHaveCount(4);
  await gallery.locator("img").evaluateAll((imgs) => Promise.all(imgs.map((im) => im.decode())));
  await expect(gallery.locator("img")).toHaveCount(9);
  await expect(gallery.locator("svg image")).toHaveCount(3);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(gallery.getByText("使用模板").first()).toBeHidden();
  expect(await gallery.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
});
