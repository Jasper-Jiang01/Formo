import { expect, test, type Page } from "@playwright/test";

test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });

async function openMaterial(page: Page) {
  const calls: { task: string; body: { image: string; prompts: string[] } }[] = [];
  const routes = { edit: { provider: "Test", model: "test-edit", version: "1", units: 4 } };
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/v1/capabilities")
      return route.fulfill({
        json: {
          catalog: { fast: routes, balanced: routes, high: routes },
          usage: { available: 30, limit: 30, held: 0, recent: [] },
          maxTask: 30,
        },
      });
    if (path === "/api/v1/explorations") {
      const input = route.request().postDataJSON();
      calls.push(input);
      if (calls.length === 1)
        return route.fulfill({ status: 503, json: { error: "模拟图片模型繁忙" } });
      return route.fulfill({
        json: { model: "test-edit", items: [{ data: [{ url: input.body.image }] }] },
      });
    }
    return route.fulfill({ status: 404, json: { error: "模拟环境" } });
  });
  await page.goto("/#/workspace");
  await page.getByRole("button", { name: "新建项目" }).first().click();
  await expect(page.getByRole("heading", { name: "从哪里开始？" })).toBeVisible();
  await page.getByRole("button", { name: "添加节点", exact: true }).click();
  await page.getByRole("searchbox", { name: "搜索节点" }).fill("材质转换");
  await page.locator("aside").getByRole("button", { name: /^换材质/ }).click();
  const card = page.locator(".react-flow__node-material");
  await expect(card.getByRole("button", { name: "添加图片" })).toBeVisible();
  return { card, calls };
}

test("材质转换 · 透明 PNG 试色、对比、应用、撤销、刷新及下游编辑", async ({ page }) => {
  const { card, calls } = await openMaterial(page);
  const image = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 288;
    canvas.height = 216;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#db8377";
    ctx.beginPath();
    ctx.arc(144, 108, 77, 0, 2 * Math.PI);
    ctx.fill();
    return canvas.toDataURL();
  });
  const picker = page.waitForEvent("filechooser");
  await card.getByRole("button", { name: "添加图片" }).click();
  await (await picker).setFiles({
    name: "test.png",
    mimeType: "image/png",
    buffer: Buffer.from(image.split(",")[1]!, "base64"),
  });
  await expect(page.locator(".react-flow__node-asset")).toHaveCount(1);
  await card.getByRole("button", { name: "拉丝金" }).click();
  await card.getByRole("button", { name: "仅主体" }).click();
  const strength = card.getByRole("slider", { name: "材质强度" });
  await strength.press("ArrowLeft");
  await expect(strength).toHaveValue("84");
  await card.getByRole("switch", { name: "保留原色" }).click();
  await expect(card.getByAltText("拉丝金预览")).toBeVisible();
  await card.getByAltText("拉丝金预览").dblclick();
  const large = page.getByRole("dialog", { name: /拉丝金.*材质预览/ });
  await large.getByRole("button", { name: "对比" }).click();
  await large.getByRole("slider", { name: /左右对比/ }).press("ArrowRight");
  await large.getByRole("button", { name: "关闭" }).click();
  await expect(card.getByRole("slider", { name: /左右对比/ })).toHaveValue("51");
  await card.getByRole("button", { name: "结束对比" }).click();
  await card.getByRole("button", { name: /应用材质/ }).click();
  const result = card.getByAltText("拉丝金结果");
  await expect(result).toBeVisible();
  const pixels = await result.evaluate(async (img: HTMLImageElement) => {
    await img.decode();
    const ctx = document.createElement("canvas").getContext("2d")!;
    ctx.drawImage(img, 0, 0);
    return [
      img.naturalWidth,
      img.naturalHeight,
      ctx.getImageData(1, 1, 1, 1).data[3],
      ctx.getImageData(144, 108, 1, 1).data[3],
    ];
  });
  expect(pixels).toEqual([288, 216, 0, 255]);
  await card.hover();
  const downloaded = page.waitForEvent("download");
  await page.getByRole("link", { name: "下载 PNG" }).click();
  expect((await downloaded).suggestedFilename()).toBe("拉丝金.png");
  await card.getByRole("button", { name: "冰玻璃" }).click();
  await expect(card.getByText("待重新应用")).toBeVisible();
  await page.keyboard.press("Control+z");
  await expect(result).toBeVisible();
  await page.reload();
  await expect(result).toBeVisible();
  await card.getByRole("button", { name: /调整材质/ }).click();
  await expect(strength).toHaveValue("84");
  await expect(card.getByRole("switch")).toHaveAttribute("aria-checked", "true");
  await card.getByRole("button", { name: "继续编辑" }).click();
  await expect(page.locator(".react-flow__node-edit")).toHaveCount(1);
  expect(calls).toHaveLength(0);
});

test("材质转换 · 明确确认才发送单图，失败可恢复，不自动付费重试", async ({ page }) => {
  const { card, calls } = await openMaterial(page);
  await card.locator("input[type=file]").setInputFiles("public-assets/demos/clay-white-model.jpg");
  await card.getByRole("button", { name: "胡桃木" }).click();
  await expect(card.getByAltText("胡桃木预览")).toBeVisible();
  const ai = card.getByRole("button", { name: /AI 重塑.*4 积分/ });
  await ai.click();
  const dialog = page.getByRole("dialog", { name: /AI 重塑/ });
  await expect(dialog).toContainText("预计消耗 4 积分");
  await expect(dialog.getByAltText("待发送图片")).toBeVisible();
  if (!(await dialog.locator("details").evaluate((el) => el.hasAttribute("open")))) {
    await dialog.locator("summary").click();
  }
  await expect(dialog.getByText("test-edit")).toBeVisible();
  await dialog.getByRole("button", { name: "取消" }).click();
  expect(calls).toHaveLength(0);
  await ai.click();
  const send = dialog.getByRole("button", { name: "确认生成" });
  await send.click();
  await expect(card.getByText(/模拟图片模型繁忙/)).toBeVisible();
  expect(calls).toHaveLength(1);
  expect(calls[0]?.task).toBe("edit");
  expect(calls[0]?.body.prompts).toHaveLength(1);
  expect(calls[0]?.body.prompts[0]).toContain("walnut");
  expect(calls[0]?.body.image).toMatch(/^data:image/);
  await ai.click();
  await send.click();
  await expect(card.getByAltText("胡桃木结果")).toBeVisible();
  await card.getByRole("button", { name: "青瓷" }).click();
  await expect(card.getByText("旧 AI 稿待更新")).toBeVisible();
  await expect(card.getByAltText("青瓷预览")).toBeVisible();
  expect(calls).toHaveLength(2);
});

test("材质转换 · 手动修正只更换选中像素，可从原图再开独立分支", async ({ page }) => {
  const { card, calls } = await openMaterial(page);
  await card.locator("input[type=file]").setInputFiles("public-assets/demos/clay-white-model.jpg");
  await card.getByRole("button", { name: "绒毛" }).click();
  await card.getByRole("button", { name: "仅主体" }).click();
  await card.getByRole("button", { name: "修正范围" }).click();
  const dialog = page.getByRole("dialog", { name: "修正材质范围" });
  await expect(dialog.getByRole("button", { name: "使用此范围" })).toBeEnabled();
  await dialog.getByRole("button", { name: "清空" }).click();
  await dialog.getByLabel("材质选区画布").click();
  await dialog.getByRole("button", { name: "使用此范围" }).click();
  await expect(card.getByText("使用手动选区")).toBeVisible();
  await card.getByRole("button", { name: /应用材质/ }).click();
  await expect(card.getByAltText("绒毛结果")).toBeVisible();
  const [original, result] = await card
    .locator(".material-stage img")
    .evaluateAll(async (images) => {
      return Promise.all(
        images.map(async (element) => {
          const img = element as HTMLImageElement;
          await img.decode();
          const ctx = document.createElement("canvas").getContext("2d")!;
          ctx.canvas.width = 240;
          ctx.canvas.height = 320;
          ctx.drawImage(img, 0, 0, 240, 320);
          return [
            Array.from(ctx.getImageData(25, 25, 1, 1).data),
            Array.from(ctx.getImageData(120, 160, 1, 1).data),
          ];
        }),
      );
    });
  expect(result![0]).toEqual(original![0]);
  expect(result![1]).not.toEqual(original![1]);
  await page.reload();
  await card.getByRole("button", { name: /调整材质/ }).click();
  await expect(card.getByText("使用手动选区")).toBeVisible();
  await expect(card.getByAltText("绒毛结果")).toBeVisible();
  const source = page.locator(".react-flow__node-asset");
  await source.click();
  await page.getByRole("button", { name: "换材质", exact: true }).click();
  await expect(card).toHaveCount(2);
  await expect(page.getByAltText("液态银预览")).toBeVisible();
  expect(calls).toHaveLength(0);
});
