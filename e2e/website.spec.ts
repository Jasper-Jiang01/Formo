import { expect, test } from "@playwright/test";

test.use({ reducedMotion: "reduce" });

test.describe("高清作品卡", () => {
  test.use({ deviceScaleFactor: 3 });

  for (const entry of ["/", "/website.html"]) {
    test(`${entry} 在手机和宽屏上完整加载新版作品，源图像素足够且比例正确`, async ({ page }) => {
      await page.goto(entry);
      const prints = page.locator(".work-main > img");
      await expect(prints).toHaveCount(4);
      for (const [width, height] of [
        [390, 844],
        [1920, 1080],
      ] as const) {
        await page.setViewportSize({ width, height });
        await expect
          .poll(() =>
            prints.evaluateAll(async (images) => {
              for (const image of images) {
                if (!(image instanceof HTMLImageElement) || !image.complete || !image.naturalWidth)
                  return false;
                const source = new Image();
                source.src = image.currentSrc;
                await source.decode();
                if (source.naturalWidth < image.clientWidth * 2.8) return false;
                if (
                  Math.abs(
                    image.clientHeight -
                      (image.clientWidth * source.naturalHeight) / source.naturalWidth,
                  ) > 1
                )
                  return false;
              }
              return true;
            }),
          )
          .toBe(true);
      }
    });
  }
});

test("官网首屏按宽高适配，主作品和名称完整居中且按钮便于点击", async ({ page }) => {
  await page.goto("/website.html");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  const hero = page.getByRole("heading", { level: 1 });
  await expect(hero).toContainText("混搭你的灵感");
  await expect(page.locator(".work-card")).toHaveCount(7);
  const bloom = page.getByRole("button", { name: "高山花卉展，体验混搭" });
  const lines = (el: Element) =>
    Math.round(el.clientHeight / parseFloat(getComputedStyle(el).lineHeight));
  for (const [width, height] of [
    [2560, 1440],
    [1920, 1080],
    [1536, 864],
    [1440, 900],
    [1440, 720],
    [1366, 768],
    [1280, 720],
    [1280, 640],
    [1024, 768],
    [961, 760],
    [960, 760],
    [820, 1180],
    [768, 1024],
    [681, 832],
    [680, 832],
    [390, 844],
    [375, 667],
    [320, 568],
  ] as const) {
    await page.setViewportSize({ width, height });
    await expect
      .poll(
        async () => {
          const rect = await bloom.boundingBox();
          return rect ? Math.abs(rect.x + rect.width / 2 - width / 2) : Infinity;
        },
        { message: `作品居中 ${width} × ${height}` },
      )
      .toBeLessThan(1);
    expect(await hero.evaluate(lines)).toBe(2);
    expect(await page.locator(".workflow-copy h2").evaluate(lines)).toBe(width > 960 ? 2 : 1);
    expect(await page.locator(".formo-site").evaluate((el) => el.scrollWidth)).toBe(width);
    expect(
      await hero.evaluate((el) => parseFloat(getComputedStyle(el).fontSize)),
    ).toBeLessThanOrEqual(90);
    expect(
      await page.locator(".hero-actions .site-start").evaluate((el) => el.clientHeight),
    ).toBeGreaterThanOrEqual(44);
    const rect = await bloom.boundingBox();
    expect(rect!.y + rect!.height).toBeLessThanOrEqual(height);
    expect(rect!.width).toBeLessThanOrEqual(412);
    await expect(bloom.locator(".work-meta")).toHaveCSS("opacity", "1");
  }
});

test("作品带连续滚动，悬停后停稳，移开后从原位继续并无缝循环", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.setViewportSize({ width: 1366, height: 768 });
  const start = new Date("2026-01-01T00:00:00Z");
  await page.clock.install({ time: start });
  await page.goto("/website.html");
  const bloom = page.locator(".work-bloom");
  const x = () => bloom.evaluate((el) => el.getBoundingClientRect().x);
  const initial = await x();
  await expect.poll(x).toBeLessThan(initial - 10);
  await page.clock.pauseAt(new Date(start.getTime() + 10_000));
  await page.mouse.move(683, 540);
  await page.clock.runFor(400);
  const paused = await x();
  await page.clock.runFor(900);
  expect(await x()).toBeCloseTo(paused, 2);

  await page.mouse.move(683, 100);
  await page.clock.runFor(100);
  expect(Math.abs((await x()) - paused)).toBeLessThan(2);
  await page.clock.runFor(900);
  expect(await x()).toBeLessThan(paused - 15);

  const cards = page.locator(".work-card");
  const spacing = () =>
    cards.evaluateAll((els) => {
      const xs = els.map((el) => el.getBoundingClientRect().x).sort((a, b) => a - b);
      return xs.slice(1).map((left, i) => Math.round(left - xs[i]!));
    });
  const gaps = await spacing();
  expect(new Set(gaps).size).toBe(1);
  // A full circuit at this width takes 63 seconds.
  const beforeLoop = await x();
  for (let i = 0; i < 7; i++) {
    await page.clock.runFor(9000);
    expect(await spacing()).toEqual(gaps);
  }
  expect(Math.abs((await x()) - beforeLoop)).toBeLessThan(1);
});

test("横向作品带支持键盘和鼠标拖动，拖动不会误打开作品", async ({ page }) => {
  await page.goto("/");
  const gallery = page.getByRole("region", { name: "精选作品" });
  await gallery.scrollIntoViewIfNeeded();
  const bloom = gallery.getByRole("button", { name: /高山花卉展/ });
  const vinyl = gallery.getByRole("button", { name: /黑胶放映室/ });
  const centered = async (work: typeof bloom) => {
    await expect
      .poll(() =>
        work.evaluate((el) => {
          const r = el.getBoundingClientRect();
          return Math.abs(r.x + r.width / 2 - innerWidth / 2);
        }),
      )
      .toBeLessThan(1);
  };
  await centered(bloom);
  await gallery.getByRole("button", { name: "下一件作品" }).click();
  await centered(vinyl);
  await page.keyboard.press("ArrowLeft");
  await centered(bloom);
  const r = await bloom.boundingBox();
  await page.mouse.move(r!.x + r!.width / 2, r!.y + 80);
  await page.mouse.down();
  await page.mouse.move(r!.x - 30, r!.y + 80, { steps: 10 });
  await page.mouse.up();
  await centered(vinyl);
  await page.setViewportSize({ width: 390, height: 844 });
  await centered(vinyl);
  await expect(bloom.locator(".work-meta")).toHaveCSS("opacity", "0");
  await expect(vinyl.locator(".work-meta")).toHaveCSS("opacity", "1");
  await page.setViewportSize({ width: 844, height: 390 });
  await centered(vinyl);
  await expect(bloom.locator(".work-meta")).toHaveCSS("opacity", "1");
  await expect(page.locator(".work-strip")).toHaveCSS("touch-action", "pan-y pinch-zoom");
  await expect(page.locator(".demo-pair img").first()).toHaveCSS("animation-name", "none");
});

test("悬停展开作品来源，移开后收起，键盘也能查看", async ({ page }) => {
  await page.goto("/website.html");
  const bloom = page.locator(".work-bloom");
  const origins = bloom.locator(".work-origins");
  await expect(origins).toHaveCSS("opacity", "0");
  await bloom.hover();
  await expect(origins).toHaveCSS("opacity", "1");
  await expect(origins).toContainText("花卉雪山");
  await page.mouse.move(10, 10);
  await expect(origins).toHaveCSS("opacity", "0");
  await page.locator(".site-demo").focus();
  await page.keyboard.press("Tab");
  await expect(page.locator(".work-card:focus-visible .work-origins")).toHaveCSS("opacity", "1");
});

test.describe("触屏作品带", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
  test("首次轻点只展开，点空白收起，再次轻点打开作品", async ({ page }) => {
    await page.goto("/");
    const bloom = page.locator(".work-bloom");
    await bloom.tap();
    await expect(bloom.locator(".work-origins")).toHaveCSS("opacity", "1");
    await expect(page).not.toHaveURL(/#\/demo/);
    await page.locator("h1").tap();
    await expect(bloom.locator(".work-origins")).toHaveCSS("opacity", "0");
    await bloom.tap();
    await bloom.tap();
    await expect(page.getByRole("heading", { name: /挑出你喜欢的配色和版式/ })).toBeVisible();
  });
});

test("节点连线和三张海报联动，连续切换保持最后一次选择", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/website.html#workflow");
  const demo = page.getByRole("group", { name: "灵感混搭" });
  const change = demo.getByRole("button", { name: "换主体" });
  await expect(page.locator(".demo-pair img").first()).toHaveCSS("animation-name", "formo-stack");
  await change.click();
  await expect(demo.locator(".port-wide .lit").first()).toHaveCSS("animation-name", "node-send");
  await expect(demo.locator(".selected .node-cover")).toHaveCSS("animation-name", "node-paper");
  await expect(demo.locator(".node-cover img[src$='after-hours.jpg']")).toHaveCount(3);
  await demo.getByRole("button", { name: "雪山背景" }).click();
  await demo.getByRole("button", { name: "混搭", exact: true }).click();
  await expect(demo.locator(".selected .cover-print")).toBeVisible();
  await demo.getByRole("button", { name: "放大摄影方案" }).click();
  await expect(demo.locator(".selected .cover-photo")).toBeVisible();
  await expect(demo.locator(".node-cover img[src$='lunar-night.jpg']")).toHaveCount(3);
  await expect(demo.locator(".port-wide .offline .lit")).toBeHidden();
});

test("横竖布局切换保留混搭状态，减少动态效果时可直接进入画布", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "体验混搭" }).click();
  await expect(page).toHaveURL(/#workflow$/);
  const demo = page.getByRole("group", { name: "灵感混搭" });
  const snow = demo.getByRole("button", { name: "雪山背景" });
  await snow.click();
  await expect(demo.locator(".node-cover img[src$='poppy.jpg']")).toHaveCount(3);
  for (const width of [320, 390, 680, 768, 961, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    await expect(demo.locator(width <= 680 ? ".port-mobile" : ".port-wide")).toBeVisible();
    await expect(snow).toHaveAttribute("aria-pressed", "false");
    await expect(demo.locator(".selected .node-cover")).toHaveCSS("animation-name", "none");
    const bounds = await demo.boundingBox();
    for (const child of await demo.locator("button,.selected").all()) {
      const box = await child.boundingBox();
      expect(box!.x).toBeGreaterThanOrEqual(bounds!.x);
      expect(box!.x + box!.width).toBeLessThanOrEqual(bounds!.x + bounds!.width);
      expect(box!.height).toBeGreaterThanOrEqual(44);
    }
  }
  await snow.click();
  await expect(demo.locator(".node-cover img[src$='bloom.jpg']")).toHaveCount(3);
  await page.getByRole("button", { name: "在画布里试试" }).click();
  await expect(page.getByRole("heading", { name: /挑出你喜欢的配色和版式/ })).toBeVisible();
});

test("示例中能查看海报和帆布袋并返回原位", async ({ page }) => {
  await page.goto("/website.html#examples");
  const example = page.getByRole("button", { name: /从一张海报/ });
  await expect(example).toBeInViewport();
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 860 });
    await example.click();
    const detail = page.getByRole("dialog");
    await expect(detail).toBeVisible();
    await expect(detail.getByRole("img", { name: /高山花卉展/ })).toHaveCount(2);
    if (width === 1440) await page.keyboard.press("Escape");
    else await detail.getByRole("button", { name: /返回示例/ }).click();
    await expect(detail).toBeHidden();
    await expect(example).toBeFocused();
  }
});

test("移动导航、常见问题、回到顶部和工作台入口", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/website.html");
  await page.getByRole("button", { name: "打开菜单" }).click();
  await page.getByRole("link", { name: "常见问题" }).click();
  await expect(page).toHaveURL(/#faq$/);
  await page.getByText("需要注册才能使用吗？").click();
  await expect(page.getByText(/可以直接进入工作台/)).toBeVisible();
  await page.getByText("我的作品保存在哪里？").click();
  await expect(page.getByText(/可以直接进入工作台/)).toBeHidden();
  await page.getByRole("link", { name: /回到顶部/ }).click();
  await expect(page.getByRole("heading", { level: 1 })).toBeInViewport();
  await page.getByRole("button", { name: "进入工作台", exact: true }).click();
  await expect(page).toHaveURL(/#\/workspace$/);
  await expect(page.getByRole("heading", { name: "我的项目", level: 2 })).toBeVisible();
});
