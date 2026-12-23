import { expect, test, type Page } from "@playwright/test";

test.use({ reducedMotion: "reduce", viewport: { width: 1560, height: 960 } });

test("输入需求自动接入主图与探索，自检反馈本机保存，不请求云端生成", async ({ page }) => {
  const writes = await openCanvas(page);
  const card = page.locator(".react-flow__node-generate").first();
  await card.getByLabel("选中方向 A", { exact: true }).first().click();
  await card.getByRole("button", { name: "反馈", exact: true }).click();
  await expect(card.getByText(/检查范围/)).toBeVisible();
  const rating = card.getByRole("button", { name: "颜色不对", exact: true });
  await rating.click();
  await expect(card.getByRole("button", { name: "颜色不对", pressed: true })).toBeVisible();
  await page.reload();
  await card.getByLabel("选中方向 A", { exact: true }).first().click();
  await expect(card.getByRole("button", { name: "颜色不对", exact: true })).toBeVisible();
  const fit = page.getByRole("button", { name: "适应视野", exact: true });
  await fit.click();
  await expect(page.getByRole("textbox", { name: "设计需求", exact: true })).toHaveCount(1);
  const before = await page.locator(".react-flow__node-asset").count();
  const count = await page.locator(".react-flow__node-generate").count();
  await page.getByRole("button", { name: "添加节点" }).first().click();
  await page.getByRole("button", { name: /^设计需求/ }).first().click();
  const newBrief = page.locator(".react-flow__node-brief").filter({ hasText: "随机灵感" }).last();
  const field = page.getByRole("textbox", { name: "设计需求", exact: true }).last();
  await expect(newBrief).toBeVisible();
  await expect(field).toHaveValue("");
  await field.fill("保留瓶身，只替换背景为雪山");
  await expect(field).toHaveValue(/保留瓶身/);
  await field.blur();
  await fit.click();
  await expect(page.locator(".react-flow__node-generate")).toHaveCount(count + 1);
  await expect(page.locator(".react-flow__node-asset")).toHaveCount(before + 1);
  await field.fill("保留瓶身，只替换背景为山谷");
  await expect(field).toHaveValue(/保留瓶身/);
  await field.blur();
  await fit.click();
  await expect(page.locator(".react-flow__node-generate")).toHaveCount(count + 1);
  expect(writes).toEqual([]);
});


async function openCanvas(page: Page, planner = false, vision = false, expectedPrompt = perfume, emptyPlan = false, steps?: unknown[]) {
  const writes: string[] = [];
  await page.addInitScript(() => {
    localStorage.setItem("altera_auth_session_v1", JSON.stringify({
      user: { id: "local-agent", name: "设计测试" }, accessToken: "fixture", expiresAt: Date.now() + 3600000,
    }));
  });
  await page.route("**/api/**", route => {
    const url = route.request().url();
    if (route.request().method() === "POST" && !url.endsWith("/events")) writes.push(url);
    if (planner && url.endsWith("/explorations")) {
      const data = route.request().postDataJSON();
      const hasImages = Array.isArray(data.body.images) && data.body.images.length > 0;
      expect(data.task).toBe(hasImages ? "vision" : "plan");
      expect(data.body.operation).toBe("workflow");
      expect(data.body.text).toBe(expectedPrompt);
      const content = JSON.stringify({ workflow: {
        mode: "visual", count: 3, ratio: "4:5", axis: "style", divergence: "faithful",
        steps, protectProduct: !emptyPlan, slots: emptyPlan ? [] : data.body.imageCount === 3 ? [
          {role: "traits", dimensions: ["lighting"], ...(hasImages && { observed: {lighting: "柔和侧光"} })},
          {role: "main", dimensions: []},
          {role: "traits", dimensions: ["palette"]},
        ] : [{role: "main", dimensions: []}],
      }});
      return route.fulfill({ json: {model: "planner-test", items: [{choices: [{message: {content}}]}]} });
    }
    if (!url.endsWith("/capabilities")) return route.fulfill({ status: 503 });
    return route.fulfill({ json: {
      authenticated: true, maxTask: planner ? 15 : 0, catalog: { fast: {}, balanced: planner ? {
        plan: { model: "planner-test", provider: "mock", units: 2, version: "test-1" },
        ...(vision && {vision: {model: "vision-test", provider: "mock", units: 4, version: "test-2"}}),
      } : {}, high: {} },
      usage: { limit: 15, available: 15, held: 0, recent: [], resetsAt: "" },
    } });
  });
  await page.goto("/#/project/default");
  return writes;
}

const multi = "帮我提取第一张图片的配色，参考第二张图片的构图，给第三张产品图生成三个不同风格的方案。";

test("桌面需求卡按用途预览并自动搭建三图流程，刷新保留连线", async ({ page }) => {
  const writes = await openCanvas(page);
  await page.getByRole("button", { name: "适应视野", exact: true }).click();
  const add = page.getByRole("button", { name: "添加节点" }).first();
  await add.click();
  await page.getByRole("button", { name: /^设计需求/ }).first().click();
  const field = page.getByRole("textbox", { name: "设计需求", exact: true }).last();
  await expect(page.locator(".react-flow__node-brief").filter({ hasText: "随机灵感" }).last()).toBeVisible();
  await expect(field).toHaveValue("");
  await field.fill(multi);
  await expect(page.getByText("图片分工").last()).toBeVisible();
  await field.blur();
  await page.getByRole("button", { name: "适应视野", exact: true }).click();
  for (const label of ["图 1 · 配色", "图 2 · 构图", "图 3 · 主图"]) {
    await expect(page.locator(".react-flow__node-asset").getByText(label, { exact: true })).toBeVisible();
  }
  await page.reload();
  await page.getByRole("button", { name: "适应视野", exact: true }).click();
  await expect(page.locator(".react-flow__node-asset").getByText("图 3 · 主图", { exact: true })).toHaveCount(1);
  expect(writes).toEqual([]);
});

test("桌面助手用三张附件搭建工作流，无模型请求", async ({ page }) => {
  const writes = await openCanvas(page);
  await page.getByRole("button", { name: "适应视野", exact: true }).click();
  await page.keyboard.press("Control+/");
  const panel = page.getByRole("complementary", { name: "AI 创意助手" });
  const picker = page.waitForEvent("filechooser");
  await panel.getByLabel("上传图片到创意助手").click();
  await (await picker).setFiles(["poppy", "alps", "bloom"].map(name => "public-assets/website/previews/" + name + ".jpg"));
  await panel.getByRole("textbox", { name: "向 AI 创意助手发送指令" }).fill(multi);
  await expect(panel.getByText("图 3 · 主图", { exact: true })).toBeVisible();
  await panel.getByRole("button", { name: "发送指令", exact: true }).click();
  await expect(panel.getByText(/图 1 · 配色.*图 2 · 构图.*图 3 · 主图.*探索 × 3/)).toBeVisible();
  await page.getByRole("button", { name: "适应视野", exact: true }).click();
  await expect(page.locator(".react-flow__node-dna").last()).toBeVisible();
  await expect(page.locator(".react-flow__node-palette").last()).toBeVisible();
  expect(writes).toEqual([]);
});

test("桌面需求卡可指定已有图片并手动搭建，重复点击复用同一条链路", async ({ page }) => {
  const writes = await openCanvas(page);
  const fit = page.getByRole("button", { name: "适应视野", exact: true });
  await fit.click();
  const assets = page.locator(".react-flow__node-asset");
  const before = await assets.count();
  await page.getByRole("button", { name: "添加节点" }).first().click();
  await page.getByRole("button", { name: /^设计需求/ }).first().click();
  const brief = page.locator(".react-flow__node-brief").last();
  await expect(brief.getByText("随机灵感")).toBeVisible();
  const field = brief.getByRole("textbox", { name: "设计需求", exact: true });
  await field.fill("图一提取配色，图二作为主图，生成两个方向");
  await brief.getByRole("checkbox", { name: "自动连线" }).uncheck();
  await brief.getByRole("combobox", { name: "图 1 · 配色" }).selectOption({ index: 1 });
  await fit.click();
  await expect(assets).toHaveCount(before);
  await field.press("Control+Enter");
  await fit.click();
  await expect(assets).toHaveCount(before + 1);
  await expect(assets.getByText("图 2 · 主图", { exact: true })).toBeVisible();
  await field.press("Control+Enter");
  await fit.click();
  await expect(assets).toHaveCount(before + 1);
  expect(writes).toEqual([]);
});

const perfume = "帮我给这款香水做一组高级、有呼吸感的电商宣传图，突出瓶身的通透感。";
test("AI 规划 · 需求卡取消不产生请求，再确认后只搭工作流", async ({page}) => {
  const writes = await openCanvas(page, true);
  const fit = page.getByRole("button", { name: "适应视野", exact: true });
  await fit.click();
  await page.getByRole("button", { name: "添加节点" }).first().click();
  await page.getByRole("button", { name: /^设计需求/ }).first().click();
  const brief = page.locator(".react-flow__node-brief").last();
  await expect(brief.getByText("随机灵感")).toBeVisible();
  const field = brief.getByRole("textbox", { name: "设计需求", exact: true });
  await field.fill(perfume);
  await expect(brief.getByText(/建议 AI 规划/)).toBeVisible();
  await field.blur();
  const confirm = page.getByRole("button", { name: "确认规划" });
  await expect(confirm).toBeVisible();
  await page.getByRole("button", {name:"取消",exact:true}).click();
  expect(writes).toEqual([]);
  await brief.getByRole("button", {name:"自动规划"}).click();
  await expect(page.getByRole("button", { name: "确认规划" })).toHaveCount(0);
  await expect(page.getByText(/AI 规划.*风格探索.*保护主体.*图 1 · 主图/).first()).toBeVisible();
  await expect(page.locator(".react-flow__node-asset").getByText("图 1 · 主图")).toBeInViewport();
  expect(writes).toHaveLength(1);
});

test("AI 规划 · 助手发送文字规划直接执行一次，不弹确认窗且不提交生成", async ({ page }) => {
  const writes = await openCanvas(page, true);
  await page.getByRole("button", { name: "适应视野", exact: true }).click();
  await page.keyboard.press("Control+/");
  const panel = page.getByRole("complementary", {name:"AI 创意助手"});
  await panel.getByRole("textbox", { name:"向 AI 创意助手发送指令" }).fill(perfume);
  await panel.getByRole("button", {name:"发送指令", exact:true}).click();
  await expect(page.getByRole("button", {name:"确认规划"})).toHaveCount(0);
  await expect(panel.getByText(/AI 规划.*风格探索.*保护主体.*图 1 · 主图/)).toBeVisible();
  expect(writes).toHaveLength(1);
});

test("读图规划 · 按附件顺序预览并仅发送确认过的压缩 JPEG，主图可在第二位", async ({page}) => {
  const writes = await openCanvas(page,true,true);
  await page.getByRole("button", { name: "适应视野", exact: true }).click();
  await page.keyboard.press("Control+/");
  const panel = page.getByRole("complementary", { name: "AI 创意助手" });
  const picker = page.waitForEvent("filechooser");
  await panel.getByLabel("上传图片到创意助手").click();
  await (await picker).setFiles(["alps","tote-bag","bloom"].map(n => "public-assets/website/previews/" + n + ".jpg"));
  const field = panel.getByRole("textbox", {name: "向 AI 创意助手发送指令"});
  await field.fill(perfume);
  await expect(panel.getByText("AI 判断用途")).toHaveCount(3);
  const send = panel.getByRole("button", {name: "发送指令", exact:true});
  await send.click();
  const confirmation = page.getByRole("button", {name:"确认读图规划"});
  await expect(confirmation).toBeVisible();
  await page.getByRole("button", {name:"取消", exact:true}).click();
  await expect(field).toHaveValue(perfume);
  expect(writes).toHaveLength(0);
  await send.click();
  await expect(confirmation).toBeVisible();
  const photos = page.getByRole("list", {name:"发送给模型的图片"}).getByRole("img");
  await expect(photos).toHaveCount(3);
  const thumbs = await photos.evaluateAll(async list => Promise.all(list.map(async element => {
    const img = element as HTMLImageElement;
    await img.decode();
    return {src: img.src, w: img.naturalWidth, h: img.naturalHeight};
  })));
  for (const {src,w,h} of thumbs) {
    expect(src.startsWith("data:image/jpeg;base64,")).toBe(true);
    expect(Math.max(w,h)).toBeLessThanOrEqual(768);
  }
  expect(thumbs[1]!.h).toBeGreaterThan(thumbs[1]!.w);
  const request = page.waitForRequest("**/api/v1/explorations");
  await confirmation.click();
  const data = (await request).postDataJSON();
  expect(data.version).toBe("test-2");
  expect(data.body.images.every((image:string,i:number) => thumbs[i]?.src === image)).toBe(true);
  expect(data.body.images).toHaveLength(3);
  expect(data.body.main).toBeUndefined();
  await expect(panel.getByText(/AI 读图规划.*图 1 · 光影.*图 2 · 主图.*图 3 · 配色/)).toBeVisible();
  await expect(page.locator(".react-flow__node-dna").getByText("柔和侧光")).toBeVisible();
  expect(writes).toHaveLength(1);
});

test("读图规划 · 需求卡选择已有图片，未选图片不会自动发送", async ({page}) => {
  const writes = await openCanvas(page,true,true);
  await page.getByRole("button", { name: "适应视野", exact: true }).click();
  await page.getByRole("button", { name: "添加节点" }).first().click();
  await page.getByRole("button", { name: /^设计需求/ }).first().click();
  const brief = page.locator(".react-flow__node-brief").last();
  await expect(brief.getByText("随机灵感")).toBeVisible();
  const field = brief.getByRole("textbox", {name: "设计需求",exact:true});
  await field.fill(perfume);
  await brief.getByLabel("选择 AI 规划图片").selectOption({index:1});
  await field.press("Control+Enter");
  const confirm = page.getByRole("button", { name:"确认读图规划" });
  await expect(confirm).toBeVisible();
  await expect(page.getByRole("list", {name:"发送给模型的图片"}).getByRole("img")).toHaveCount(1);
  expect(writes).toHaveLength(0);
  await confirm.click();
  await expect(page.getByText(/AI 读图规划.*图 1 · 主图/).first()).toBeVisible();
  expect(writes).toHaveLength(1);
});

test("读图规划 · 可切回文字规划，也可手动指定主图", async ({ page }) => {
  const writes = await openCanvas(page, true, true);
  await page.getByRole("button", { name: "适应视野", exact: true }).click();
  await page.keyboard.press("Control+/");
  const panel = page.getByRole("complementary", { name: "AI 创意助手" });
  const picker = page.waitForEvent("filechooser");
  await panel.getByLabel("上传图片到创意助手").click();
  await (await picker).setFiles(["alps", "tote-bag", "bloom"].map(n => "public-assets/website/previews/" + n + ".jpg"));
  const field = panel.getByRole("textbox", { name: "向 AI 创意助手发送指令" });
  await field.fill(perfume);
  const toggle = panel.getByRole("checkbox", { name: /读图规划/ });
  await toggle.uncheck();
  const send = panel.getByRole("button", { name: "发送指令", exact: true });
  const textReq = page.waitForRequest("**/api/v1/explorations");
  await send.click();
  expect((await textReq).postDataJSON().task).toBe("plan");
  await expect(page.getByRole("button", { name: "确认规划", exact: true })).toHaveCount(0);
  await expect(page.getByRole("list", { name: "发送给模型的图片" })).toHaveCount(0);
  await expect(panel.getByText(/AI 规划.*风格探索/)).toBeVisible();
  expect(writes).toHaveLength(1);
  const picker2 = page.waitForEvent("filechooser");
  await panel.getByLabel("上传图片到创意助手").click();
  await (await picker2).setFiles(["alps", "tote-bag", "bloom"].map(n => "public-assets/website/previews/" + n + ".jpg"));
  await field.fill(perfume);
  await toggle.check();
  await panel.getByRole("button", { name: "设为主图 tote-bag.jpg" }).click();
  await send.click();
  await expect(page.getByText("图 2 · 指定主图", { exact: true })).toBeVisible();
  const request = page.waitForRequest("**/api/v1/explorations");
  await page.getByRole("button", { name: "确认读图规划" }).click();
  expect((await request).postDataJSON().body.main).toBe(2);
  await expect(panel.getByText(/AI 读图规划.*图 2 · 主图/)).toBeVisible();
  expect(writes).toHaveLength(2);
});

test("自动规划 · 已有三张成稿也能从需求卡另建流程，无需触发词", async ({ page }) => {
  const prompt = "我想去要一个有不同风格图片，我会给你一个主图";
  const writes = await openCanvas(page, true, true, prompt);
  const fit = page.getByRole("button", { name: "适应视野", exact: true });
  await fit.click();
  const brief = page.locator(".react-flow__node-brief").first();
  const field = brief.getByRole("textbox", { name: "设计需求", exact: true });
  await field.fill(prompt);
  await expect(brief.getByRole("button", { name: /查看探索/ })).toBeVisible();
  const plan = brief.getByRole("button", { name: "自动规划" });
  await plan.click();
  await expect(brief.getByText(/保留原有连线与作品/)).toBeVisible();
  await expect(brief.getByText(/图 1 · 主图/)).toBeVisible();
  const read = brief.getByRole("button", { name: /AI 读图规划/ });
  await read.click();
  await expect(page.getByRole("button", { name: "确认读图规划" })).toBeVisible();
  await page.getByRole("button", { name: "取消", exact: true }).click();
  await expect(page.locator(".react-flow__node-generate")).toHaveCount(1);
  expect(writes).toHaveLength(0);
  await plan.click();
  await read.click();
  const request = page.waitForRequest("**/api/v1/explorations");
  await page.getByRole("button", { name: "确认读图规划" }).click();
  expect((await request).postDataJSON().body.main).toBe(1);
  await expect(page.locator(".react-flow__node-generate")).toHaveCount(2);
  await fit.click();
  await expect(page.locator(".react-flow__node-brief")).toHaveCount(2);
  await expect(page.getByLabel("选中方向 A", { exact: true }).first()).toBeVisible();
  await expect(page.getByText(/AI 读图规划.*图 1 · 主图/).first()).toBeVisible();
  expect(writes).toHaveLength(1);
});

test("指定画风 · 需求明确列出 3D、扁平和贴纸时显示分工与可选素材位", async ({page}) => {
  const prompt = "我想要一个小绵羊的各种风格，包括3d，扁平，贴纸风";
  const writes = await openCanvas(page,true,false,prompt,true);
  const fit = page.getByRole("button", { name: "适应视野", exact: true });
  await fit.click();
  await page.getByRole("button", { name: "添加节点" }).first().click();
  await page.getByRole("button", { name: /^设计需求/ }).first().click();
  const brief = page.locator(".react-flow__node-brief").last();
  const field = brief.getByRole("textbox", { name: "设计需求", exact: true });
  await field.fill(prompt);
  await brief.getByRole("button",{name:"自动规划"}).click();
  await expect(page.getByRole("button",{name:"确认规划",exact:true})).toHaveCount(0);
  const card = page.locator(".react-flow__node-generate").last();
  await expect(card.getByText("A · 3D",{exact:true})).toBeVisible();
  await expect(card.getByText("B · 扁平",{exact:true})).toBeVisible();
  await expect(card.getByText("C · 贴纸",{exact:true})).toBeVisible();
  await fit.click();
  const assets = page.locator(".react-flow__node-asset");
  for (const role of ["主图","3D参考","扁平参考","贴纸参考"])
    await expect(assets.getByText(new RegExp(role+"（可选）"))).toBeVisible();
  expect(writes).toHaveLength(1);
});

const merchSteps = [
  {kind:"edit",from:0},
  {kind:"mockup",from:1,scene:"coffee_cup"},
  {kind:"mockup",from:1,scene:"tote_bag"},
];

test("模型编排 · 需求卡只输入关键词，点击自动规划直接执行，串联精修并分叉到两种样机", async ({page}) => {
  const prompt = "山野咖啡，猫头鹰标志，精修，纸杯和帆布袋";
  const writes = await openCanvas(page,true,false,prompt,true,merchSteps);
  await page.getByRole("button", {name:"适应视野",exact:true}).click();
  await page.getByRole("button", {name:"添加节点"}).first().click();
  await page.getByRole("button", {name:/^设计需求/}).first().click();
  const card = page.locator(".react-flow__node-brief").last();
  await card.getByRole("textbox", {name:"设计需求",exact:true}).fill(prompt);
  await card.getByRole("button",{name:"自动规划",exact:true}).click();
  await expect(page.getByRole("button",{name:"确认规划",exact:true})).toHaveCount(0);
  await expect(page.locator(".react-flow__node-mockup")).toHaveCount(2);
  await expect(card.getByText(/后续.*精修.*咖啡杯样机.*手提袋样机/)).toBeVisible();
  await page.reload();
  await page.getByRole("button", {name:"适应视野",exact:true}).click();
  await expect(page.locator(".react-flow__node-mockup")).toHaveCount(2);
  expect(writes).toHaveLength(1);
});

test("模型编排 · 助手明确请求规划样机流程时调用相同的编排模型", async ({page}) => {
  const prompt = "帮我规划工作流，山野标志精修后用咖啡杯和手提袋样机展示";
  const writes = await openCanvas(page,true,false,prompt,true,merchSteps);
  await page.getByRole("button", {name:"适应视野",exact:true}).click();
  await page.keyboard.press("Control+/");
  const panel = page.getByRole("complementary", { name: "AI 创意助手" });
  await panel.getByRole("textbox", { name: "向 AI 创意助手发送指令" }).fill(prompt);
  await panel.getByRole("button", {name:"发送指令", exact:true}).click();
  await expect(page.getByRole("button",{name:"确认规划",exact:true})).toHaveCount(0);
  await expect(page.locator(".react-flow__node-mockup")).toHaveCount(2);
  expect(writes).toHaveLength(1);
});
