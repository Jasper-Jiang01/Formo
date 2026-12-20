import { expect, test } from "@playwright/test";

test.use({ reducedMotion: "reduce", viewport: { width: 1920, height: 1180 } });

test("风格拆解保留圆角和分项端口，首次分析和重新分析直接执行", async ({ page }) => {
  const offer = { provider: "Test", model: "studio-vision", version: "v1", units: 4 };
  const requests: { task: string; body: { operation: string; image: string } }[] = [];
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/v1/capabilities") {
      return route.fulfill({
        json: {
          catalog: { fast: {}, balanced: { vision: offer }, high: {} },
          usage: { available: 30, limit: 30, held: 0, recent: [] },
          maxTask: 30,
        },
      });
    }
    if (path === "/api/v1/explorations" || path === "/api/ai-proxy") {
      requests.push(route.request().postDataJSON());
      const result = {
        paletteName: "暖橙深棕", layouts: ["大图沉浸"], moodTags: ["柔光"],
        focalPoint: "花朵偏左", lighting: "柔和逆光", material: "薄透花瓣",
      };
      return route.fulfill({ json: {
        model: offer.model,
        items: [{ choices: [{ message: { content: JSON.stringify(result) } }] }],
      } });
    }
    return route.fulfill({ status: 404 });
  });
  await page.goto("/#/workspace");
  await page.getByRole("button", { name: "新建项目" }).first().click();
  await expect(page.getByRole("heading", { name: "从哪里开始？" })).toBeVisible();
  await page.mouse.dblclick(186, 132);
  await page.getByRole("menuitem", { name: /^主图/ }).click();
  const asset = page.locator(".react-flow__node-asset").first();
  await asset.locator("input[type=file]").first().setInputFiles("public-assets/website/previews/poppy.jpg");
  await asset.locator(".react-flow__handle.source").first().hover();
  await page.mouse.down();
  await page.mouse.move(1200, 270, { steps: 12 });
  await page.mouse.up();
  await page.getByRole("button", { name: "提取风格", exact: true }).click();
  const card = page.locator(".react-flow__node-dna").first();
  await expect(card).toContainText("已取色");
  await expect(card).not.toContainText(/本机估算|高对比|重心居中|偏暖色调/);
  const swatches = card.locator("span[title^='#']");
  const colors = await swatches.evaluateAll((items) => items.map((el) => el.getAttribute("title")));
  expect(colors.length).toBeGreaterThan(0);
  const analyze = card.getByRole("button", { name: "AI 分析", exact: true });
  const dialog = page.getByRole("dialog");
  await expect(analyze).toBeVisible();
  expect(requests).toHaveLength(0);

  const body = card.locator(".altera-node-card");
  await expect(body.locator(":scope > div").first()).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  const handles = body.locator(".react-flow__handle.source");
  await expect(handles).toHaveCount(6);
  const before = (await body.boundingBox())!.width;
  await page.mouse.move(1300, 320);
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, -53);
  await page.keyboard.up("Control");
  await expect.poll(async () => (await body.boundingBox())!.width).toBeGreaterThan(before);
  for (const theme of ["dark", "light"]) {
    await page.evaluate((value) => document.documentElement.setAttribute("data-theme", value), theme);
    const offsets = await body.evaluate((el) => {
      const edge = el.getBoundingClientRect().right;
      return Array.from(el.querySelectorAll(".react-flow__handle.source"), (port) => {
        const rect = port.getBoundingClientRect();
        return Math.abs(rect.left + rect.width / 2 - edge);
      });
    });
    expect(Math.max(...offsets)).toBeLessThan(2);
  }
  await card.getByRole("button", { name: "材质，双击填写" }).dblclick();
  await card.getByLabel("编辑材质").fill("磨砂玻璃");
  await page.keyboard.press("Enter");
  await card.getByText("磨砂玻璃").hover();
  await card.getByRole("button", { name: "锁定材质" }).click();
  await expect(card).toContainText("2/6 项");
  await analyze.click();
  await expect(dialog).toHaveCount(0);
  await expect(card).toContainText("5/6 项");
  await expect(card).toContainText("花朵偏左");
  await expect(card).toContainText("柔和逆光");
  await expect(card).toContainText("未识别");
  await expect(card).not.toContainText("薄透花瓣");
  expect(await swatches.evaluateAll((items) => items.map((el) => el.getAttribute("title")))).toEqual(colors);
  const retry = card.getByRole("button", { name: "重新分析" });
  await expect(retry).toBeVisible();
  expect(requests).toHaveLength(1);
  await retry.click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(() => requests.length).toBe(2);
  await expect(retry).toBeEnabled();
  await expect(dialog).toHaveCount(0);
  await card.getByRole("button", { name: "展开风格拆解设置" }).click();
  await expect(dialog.getByRole("button", { name: /磨砂玻璃/ })).toHaveAttribute("aria-pressed", "true");
  expect(requests).toHaveLength(2);
  expect(requests[0]).toMatchObject({ task: "vision", body: { operation: "analyze" } });
  const jpeg = requests[0]!.body.image;
  expect(jpeg).toMatch(/^data:image\/jpeg;base64,/);
  const longestSide = await page.evaluate(async (src) => {
    const image = new Image();
    image.src = src;
    await image.decode();
    return Math.max(image.width, image.height);
  }, jpeg);
  expect(longestSide).toBeLessThanOrEqual(768);
});
