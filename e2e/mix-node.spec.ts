import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";

test.use({ reducedMotion: "reduce", viewport: { width: 1680, height: 1060 } });

test("探索两稿混搭，首次失败后手动重试，改要求保留旧图并能转精修", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const calls: {
    task: string;
    body: { prompts: string[]; styleImages?: string[]; image?: string };
  }[] = [];
  const files = await Promise.all(
    ["poppy", "alps", "bloom"].map(
      async (name) =>
        "data:image/jpeg;base64," +
        (await readFile("public-assets/website/previews/" + name + ".jpg")).toString("base64"),
    ),
  );
  const offer = { model: "gpt-image-1", provider: "Test", units: 4, version: "v1" };
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/v1/capabilities")
      return route.fulfill({
        json: {
          catalog: {
            fast: {},
            balanced: { edit: { ...offer, multiImage: offer }, generate: offer },
            high: {},
          },
          usage: { available: 40, limit: 40, held: 0, recent: [] },
          maxTask: 40,
        },
      });
    if (path === "/api/v1/explorations") {
      const req = route.request().postDataJSON();
      calls.push(req);
      if (calls.length === 2)
        return route.fulfill({ status: 502, json: { error: "模拟融合失败" } });
      return route.fulfill({
        json: {
          model: offer.model,
          items: req.body.prompts.map((_: string, i: number) => ({
            data: [{ url: files[calls.length === 1 ? i : 2] }],
          })),
        },
      });
    }
    return route.fulfill({ status: 404, json: {} });
  });
  await page.goto("/#/workspace");
  await page.getByRole("button", { name: "新建项目" }).first().click();
  await page.getByRole("button", { name: /写下需求/ }).click();
  await page.locator(".react-flow__node-brief textarea").fill("一张白船的水彩插画，不加字");
  const gen = page.locator(".react-flow__node-generate");
  await gen.getByRole("button", { name: "开始探索", exact: true }).click();
  await gen.getByLabel("选中方向 B", { exact: true }).first().click();
  await gen
    .getByLabel("选中方向 A", { exact: true })
    .first()
    .click({ modifiers: ["Shift"] });
  await page
    .getByRole("group", { name: "多方向操作" })
    .getByRole("button", { name: "混搭" })
    .click();
  const mix = page.locator(".react-flow__node-mix");
  await expect(mix.getByText("本机预览")).toBeVisible();
  const base = mix.getByLabel("选择底图来源");
  const palette = mix.getByLabel("选择配色来源");
  const directionA = await palette.inputValue();
  const directionB = await base.inputValue();
  expect(directionA).not.toEqual(directionB);
  await base.selectOption(directionA);
  await expect(palette).toHaveValue(directionB);
  await base.selectOption(directionB);
  await expect(palette).toHaveValue(directionA);
  await palette.selectOption(directionB);
  await expect(base).toHaveValue(directionB);
  await palette.selectOption(directionA);
  expect(calls).toHaveLength(1);
  const original = await mix.locator("svg image").first().getAttribute("href");
  const confirm = async () => {
    const dialog = page.getByRole("dialog", { name: "混搭融合" });
    await expect(dialog.getByRole("img").first()).toBeVisible();
    await dialog.getByRole("button", { name: "确认生成" }).click();
  };
  await mix.getByRole("button", { name: "生成融合图", exact: true }).click();
  await confirm();
  await expect(mix.getByRole("alert")).toBeVisible();
  expect(calls).toHaveLength(2);
  expect(calls[1]?.task).toBe("edit");
  expect(calls[1]?.body.styleImages).toHaveLength(1);
  expect(calls[1]?.body.prompts[0]).toContain("visible color palette");
  expect(calls[1]?.body.prompts[0]).not.toContain("Image 3");
  await mix.getByRole("button", { name: "重试", exact: true }).click();
  await confirm();
  await expect(mix.getByRole("alert")).toHaveCount(0);
  await expect(mix.getByText("本机预览")).toHaveCount(0);
  await expect(mix.getByRole("button", { name: "停止融合" })).toHaveCount(0);
  await expect
    .poll(async () => original !== (await mix.locator("svg image").first().getAttribute("href")))
    .toBe(true);
  const result = await mix.locator("svg image").first().getAttribute("href");
  expect(result).toMatch(/^data:image\/png/);
  expect(result === original).toBe(false);

  const note = mix.getByRole("textbox");
  await note.pressSequentially("soft light");
  await expect(note).toHaveValue("soft light");
  await expect(mix.getByText("旧融合图")).toBeVisible();
  expect(calls).toHaveLength(3);
  await mix.getByRole("button", { name: "按新配置重新融合" }).click();
  await confirm();
  await expect(mix.getByRole("button", { name: "重新融合", exact: true })).toBeVisible();
  expect(calls).toHaveLength(4);
  expect(calls[3]?.body.prompts[0]).toContain("soft light");
  await page.getByRole("button", { name: "转精修", exact: true }).first().click();
  await expect(page.locator(".react-flow__node-edit")).toBeVisible();
  await expect
    .poll(async () =>
      page
        .locator(".react-flow__node-edit")
        .evaluate((el) =>
          [...el.querySelectorAll("img,image")].some(
            (i) =>
              (i.getAttribute("src") || i.getAttribute("href")) ===
              el.ownerDocument
                .querySelector(".react-flow__node-mix svg image")
                ?.getAttribute("href"),
          ),
        ),
    )
    .toBe(true);
  expect(errors).toEqual([]);
});
