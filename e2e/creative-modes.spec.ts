import { expect, test, type Page } from "@playwright/test";

test.use({ reducedMotion: "reduce", viewport: { width: 1680, height: 1060 } });
const photo = "public-assets/website/previews/poppy.jpg";
const second = "public-assets/website/previews/alps.jpg";

async function newCanvas(page: Page, platform = false) {
  const calls: string[] = [];
  await page.route("**/api/**", (route) => {
    if (route.request().method() === "POST" && /explorations|ai-proxy/.test(route.request().url()))
      calls.push(route.request().url());
    if (platform && new URL(route.request().url()).pathname === "/api/v1/capabilities") {
      const model = { provider: "Test", model: "single", units: 4, version: "one" };
      return route.fulfill({
        json: {
          catalog: { fast: {}, balanced: { edit: model, generate: model }, high: {} },
          usage: { available: 40, limit: 40, held: 0, recent: [] },
          maxTask: 40,
        },
      });
    }
    return route.fulfill({ status: 404 });
  });
  await page.goto("/#/workspace");
  await page.getByRole("button", { name: "新建项目", exact: true }).first().click();
  await expect(page.getByRole("heading", { name: "从哪里开始？" })).toBeVisible();
  return calls;
}

async function upload(page: Page, files: string[]) {
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: /添加主图/ }).first().click();
  await (await chooser).setFiles(files);
  await expect(page.locator(".react-flow__node-asset")).toHaveCount(files.length);
}

test("常用六项，随机灵感可锁定、重摇、刷新和转为需求", async ({ page }) => {
  const calls = await newCanvas(page);
  await page.mouse.dblclick(220, 180);
  const menu = page.getByRole("menu", { name: "添加节点" });
  await expect(menu.getByRole("group", { name: "创作素材" }).getByRole("menuitem")).toHaveCount(4);
  await expect(menu.getByRole("group", { name: "创意生成" }).getByRole("menuitem")).toHaveCount(2);
  await expect(menu.getByRole("menuitem", { name: /突变|随机|材质|拆解/ })).toHaveCount(0);
  await expect(menu.getByRole("menuitem", { name: "编辑" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "给我一点灵感" }).click();
  const card = page.locator(".react-flow__node-brief").filter({ hasText: "再摇一次" });
  await expect(page.locator(".react-flow__node-brief")).toHaveCount(1);
  await expect(page.locator(".react-flow__node-generate")).toHaveCount(0);
  const subject = card.getByRole("button", { name: /锁.*主体/ });
  const style = card.getByRole("button", { name: "锁定风格" });
  const before = (await subject.textContent())!;
  const previousStyle = (await style.textContent())!;
  await subject.click();
  await card.getByText("再摇一次").click();
  await expect(style).not.toHaveText(previousStyle);
  await expect(subject).toHaveText(before);
  await page.reload();
  await expect(subject).toHaveAttribute("aria-pressed", "true");
  await expect(subject).toHaveText(before);
  await card.getByText("转为需求").click();
  await expect(page.locator(".react-flow__node-brief textarea").last()).toHaveValue(/以.+为主体/);
  expect(calls).toEqual([]);
});

test("双源融合可互换，矩阵按格对比并采用，切换后保留选择", async ({ page }) => {
  const calls = await newCanvas(page);
  await upload(page, [photo, second]);
  const card = page.locator(".react-flow__node-generate");
  const click = (name: string) => card.getByRole("button", { name, exact: true }).click();
  await click("融合对比");
  const inputs = card.getByLabel("探索输入");
  await expect(inputs).toContainText("A · poppy");
  await click("互换来源 A 与 B");
  await expect(inputs).toContainText("A · alps");
  await expect(card.getByLabel("突变率")).toBeVisible();
  await click("开始探索");
  await expect(card.locator(".altera-tile-enter").first()).toBeVisible();
  await click("变量矩阵");
  await expect(card.getByRole("button", { name: "生成选中格" })).toBeDisabled();
  await click("海报排版 2×3");
  await click("选择 A1");
  await click("选择 B2");
  await click("交换行列");
  await click("并排对比");
  const dialog = page.getByRole("dialog", { name: /并排对比/ });
  await dialog.getByRole("button", { name: "采用 A1" }).click();
  await expect(page.locator(".react-flow__node-edit")).toBeVisible();
  await click("普通探索");
  await click("变量矩阵");
  await expect(card.getByRole("button", { name: "选择 A1" })).toHaveAttribute("aria-pressed", "true");
  expect(calls).toEqual([]);
});

test("主图和独立编辑副本共用图片工具，调整副本保留原图", async ({ page }) => {
  const calls = await newCanvas(page);
  await upload(page, [photo]);
  const original = page.locator(".react-flow__node-asset img").first();
  const src = await original.getAttribute("src");
  await original.click();
  const button = (name: string) => page.getByRole("button", { name, exact: true }).last();
  await button("调色与曝光").click();
  await expect(button("完成调整")).toBeVisible();
  await button("关闭图片调整").click();
  await button("创建编辑副本").click();
  const copy = page.locator(".react-flow__node-edit");
  await expect(copy).toBeVisible();
  await expect(copy.locator("img").first()).toHaveAttribute("src", src!);
  await button("调色与曝光").click();
  await copy.getByRole("slider", { name: "亮度" }).press("ArrowRight");
  await button("完成调整").click();
  await expect(copy.locator("img").first()).not.toHaveAttribute("src", src!);
  await button("裁剪与旋转").click();
  await expect(button("完成裁剪")).toBeVisible();
  await button("关闭裁剪").click();
  await button("适应视野").click();
  await expect(original).toBeVisible();
  expect(await original.getAttribute("src") === src).toBe(true);
  expect(calls).toEqual([]);
});

test("随机灵感无需主图，点击开始探索直接生成一次", async ({ page }) => {
  const calls = await newCanvas(page, true);
  await page.getByRole("button", { name: "给我一点灵感" }).click();
  const card = page.locator(".react-flow__node-brief").filter({ hasText: "再摇一次" });
  await expect(card).toContainText("探索 3 个方向 · 预计 12 积分");
  await card.getByRole("button", { name: "开始探索", exact: true }).click();
  const explore = page.locator(".react-flow__node-generate");
  await expect(explore).toHaveCount(1);
  await expect(explore.getByLabel("探索输入")).toContainText("随机灵感");
  await expect.poll(() => calls.length).toBe(1);
  await expect(page.getByRole("dialog", { name: "视觉探索" })).toHaveCount(0);
});

test("平台离线且没有主图时保留灵感，提示本机预览条件", async ({ page }) => {
  const calls = await newCanvas(page);
  await page.getByRole("button", { name: "给我一点灵感" }).click();
  const card = page.locator(".react-flow__node-brief");
  await card.getByRole("button", { name: "开始探索", exact: true }).click();
  await expect(page.getByText(/平台生图暂不可用，本机预览需要主图/)).toBeVisible();
  await expect(card.getByRole("button", { name: "再摇一次" })).toBeEnabled();
  expect(calls).toEqual([]);
});

test("商品场景矩阵只为选中格报价，取消后不发起生成", async ({ page }) => {
  const calls = await newCanvas(page, true);
  await upload(page, [photo]);
  const card = page.locator(".react-flow__node-generate");
  const click = (name: string) => card.getByRole("button", { name, exact: true }).click();
  await click("变量矩阵");
  await click("选择 A1");
  await click("查看用量并生成 1 格");
  const dialog = page.getByRole("dialog", { name: "商品场景矩阵" });
  await expect(dialog).toContainText("预计消耗 4 积分");
  await dialog.getByRole("button", { name: "取消" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(card.getByRole("button", { name: "查看用量并生成 1 格" })).toBeEnabled();
  expect(calls).toEqual([]);
});

test("桌面素材菜单可搜索旧名称，空白需求可摇灵感，输入后隐藏随机操作", async ({page}, info) => {
  const calls = await newCanvas(page);
  await page.getByRole("button", {name: "添加节点"}).click();
  const drawer = page.locator("aside").filter({hasText:"创作素材"});
  await expect(drawer.getByRole("button", {name:/^更多工具/})).toHaveAttribute("aria-expanded", "false");
  await drawer.getByRole("button", {name:/^设计需求/}).hover();
  await expect(page.locator("[data-node-preview]")).toHaveAttribute("data-node-preview","brief");
  await expect(page.locator("[data-node-preview]")).toHaveCSS("opacity", "1");
  await expect(drawer).toHaveCSS("opacity", "1");
  await page.screenshot({path:info.outputPath("menu.png")});
  const search = page.getByRole("searchbox", {name:"搜索节点"});
  await search.fill("风格拆解");
  await expect(page.locator("aside").getByRole("button", {name:/^提取风格/})).toBeVisible();
  await search.clear();
  await drawer.getByRole("button",{name:/^设计需求/}).click();
  await expect(page.getByRole("heading",{name:"从哪里开始？"})).toHaveCount(0);
  await expect(page.locator(".react-flow__node-brief")).toHaveCount(1);
  await expect(page.locator(".react-flow__node-generate")).toHaveCount(1);
  const input = page.getByRole("textbox",{name:"设计需求",exact:true});
  const random = page.getByRole("button",{name:"随机灵感",exact:true});
  await expect(random).toBeVisible();
  await input.fill("保留这个需求");
  await expect(random).toHaveCount(0);
  await input.clear();
  const brief = page.locator(".react-flow__node-brief");
  const edge = page.locator(".react-flow__edge");
  await expect(edge).toHaveCount(1);
  const originalEdge = await edge.getAttribute("data-id");
  await random.click();
  await brief.getByRole("button", { name: "锁定主体" }).click();
  await brief.getByRole("button", { name: "再摇一次" }).click();
  const back = brief.getByRole("button", { name: "返回设计需求" });
  const locked = brief.getByRole("button", { name: "解锁主体" });
  const subject = await locked.innerText();
  await back.click();
  await expect(input).toBeFocused();
  await expect(input).toHaveValue("");
  await expect(random).toBeVisible();
  await expect(brief).toHaveCount(1);
  await expect(edge).toHaveAttribute("data-id", originalEdge!);
  await page.getByRole("button", { name: "撤销", exact: true }).click();
  await expect(locked).toHaveText(subject, { useInnerText: true });
  await back.click();
  await input.fill("重新编辑设计需求");
  await expect(random).toHaveCount(0);
  await expect(input).toHaveValue("重新编辑设计需求");
  expect(calls).toHaveLength(0);
});

test("多选两个探索方向，对比后可直接混搭，撤销保留原始方向", async ({page}, info) => {
  const calls = await newCanvas(page);
  await page.getByRole("button",{name:/写下需求/}).click();
  await page.locator(".react-flow__node-brief textarea").fill("活动海报，标题：星光节");
  const gen = page.locator(".react-flow__node-generate");
  await gen.getByRole("button",{name:"开始探索",exact:true}).click();
  await gen.getByLabel("选中方向 B", { exact: true }).first().click();
  await expect(page.getByRole("button",{name:"样机 B"})).toBeVisible();
  await gen.getByLabel("选中方向 A", { exact: true }).first().click({modifiers:["Shift"]});
  const bar = page.getByRole("group",{name:"多方向操作"});
  await bar.getByText("并排对比").click();
  const dialog = page.getByRole("dialog",{name:"并排对比"});
  await expect(dialog.getByLabel("左侧方向")).toHaveValue("0");
  await dialog.getByRole("button",{name:"关闭"}).click();
  await page.screenshot({path:info.outputPath("compare.png")});
  await bar.getByRole("button",{name:"混搭"}).click();
  const mix = page.locator(".react-flow__node-mix");
  await expect(mix).toHaveCount(1);
  await page.keyboard.press("Control+z");
  await expect(mix).toHaveCount(0);
  await expect(gen.getByLabel("选中方向 B", { exact: true }).first()).toBeVisible();
  expect(calls).toHaveLength(0);
});

test("从主图创建变体，选择原稿不消耗额度", async ({page}, info) => {
  const calls = await newCanvas(page);
  await upload(page, [photo]);
  const asset = page.locator(".react-flow__node-asset");
  await asset.locator("img").first().click();
  const toolbar = page.locator(".react-flow__node-toolbar").filter({hasText:"换材质"});
  await expect(toolbar.getByRole("button",{name:"生成变体"})).toBeInViewport();
  await expect(toolbar.getByRole("button",{name:"更多操作"})).toBeInViewport({ratio:1});
  await page.screenshot({path:info.outputPath("image.png")});
  await toolbar.getByRole("button",{name:"生成变体"}).click();
  const variations = page.locator(".react-flow__node-mutation");
  await expect(variations.getByRole("button",{name:"换一组"})).toBeVisible();
  await expect(variations).toContainText("探索 · 变体");
  await expect(asset).toHaveCount(1);
  expect(calls).toHaveLength(0);
});
