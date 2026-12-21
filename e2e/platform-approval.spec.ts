import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

test.use({ reducedMotion: "reduce", viewport: { width: 1440, height: 900 } });

async function openCanvas(page: Page, available = 40, authRequired = false) {
  const calls: { task: string; quality: string; version: string; body: { prompts: string[] } }[] =
    [];
  const offer = { model: "studio-image", provider: "Test", units: 4, version: "v1" };
  await page.addInitScript(() => {
    localStorage.setItem(
      "altera_model_preferences_v1",
      JSON.stringify({ mode: "local", quality: "high" }),
    );
  });
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/v1/capabilities") {
      return route.fulfill({
        json: {
          catalog: { fast: {}, balanced: { generate: offer }, high: {} },
          authRequired,
          usage: { available, held: 0, limit: 40, recent: [] },
          maxTask: 40,
        },
      });
    }
    if (path === "/api/v1/explorations" || path === "/api/ai-proxy") {
      calls.push(route.request().postDataJSON());
      return route.fulfill({ status: 502, json: { error: "模拟服务失败" } });
    }
    return route.fulfill({ status: 404 });
  });
  await page.goto("/#/workspace");
  await page.getByRole("button", { name: "新建项目" }).first().click();
  await page.getByRole("button", { name: /写下需求/ }).click();
  await page.locator(".react-flow__node-brief textarea").fill("画一张湖面上的白船插画");
  const card = page.locator(".react-flow__node-generate");
  const run = card.getByRole("button", { name: "开始探索", exact: true });
  await expect(card).toContainText("预计 12 积分");
  return { run, calls, card };
}

test("探索一次返回三张图，编辑需求后只标记待更新，重新点击才请求", async ({ page }) => {
  const { card, run } = await openCanvas(page);
  const items = await Promise.all(["poppy", "alps", "bloom"].map(async name => {
    const image = await readFile("public-assets/website/previews/" + name + ".jpg");
    return { data: [{ url: "data:image/jpeg;base64," + image.toString("base64") }] };
  }));
  let submissions = 0;
  await page.route("**/api/v1/explorations", route => {
    submissions++;
    return route.fulfill({ json: { model: "studio-image", items } });
  });
  await run.click();
  await expect(card.locator(".altera-tile-enter")).toHaveCount(3);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.locator(".react-flow__node-brief textarea").fill("画一张湖面上的红船插画");
  const regenerate = card.getByRole("button", { name: "按新配置重新融合" });
  await expect(regenerate).toBeEnabled();
  expect(submissions).toBe(1);
  await regenerate.click();
  await expect.poll(() => submissions).toBe(2);
  await expect(card.locator(".altera-tile-enter")).toHaveCount(3);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("点击探索直接提交一批，失败后仅手动重试，沿用平台可用档", async ({ page }) => {
  const { run, calls, card } = await openCanvas(page);
  expect(calls).toHaveLength(0);
  await run.click();
  await expect.poll(() => calls.length).toBe(1);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(calls[0]).toMatchObject({ task: "generate", quality: "balanced", version: "v1" });
  expect(calls[0]!.body.prompts).toHaveLength(3);
  await card.getByRole("button", { name: "重试", exact: true }).click();
  await expect.poll(() => calls.length).toBe(2);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("连续点击探索只发送一批，生成中可以停止", async ({ page }) => {
  const { run, card } = await openCanvas(page);
  let submissions = 0;
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/v1/explorations", async (route) => {
    submissions++;
    await gate;
    await route.fulfill({ status: 502, json: { error: "测试结束" } });
  });
  try {
    await run.dblclick();
    await expect.poll(() => submissions).toBe(1);
    await card.getByRole("button", { name: "停止", exact: true }).click();
    await expect(run).toBeEnabled();
    expect(submissions).toBe(1);
  } finally {
    release();
  }
});

test("点击探索仍检查登录，未登录不提交云端任务", async ({ page }) => {
  const { run, calls } = await openCanvas(page, 40, true);
  await run.click();
  await expect(page.getByRole("heading", { name: /欢迎来到 Formo|在本机开始创作/ })).toBeVisible();
  expect(calls).toHaveLength(0);
});

async function visitPacks(page: Page) {
  const dialog = page.getByRole("dialog", { name: "积分不足" });
  await expect(dialog.getByRole("button", { name: /确认生成|确认排版/ })).toHaveCount(0);
  await dialog.getByRole("button", { name: process.env.VITE_ENABLE_PURCHASES === "1" ? "去充值" : "查看积分" }).click();
  await expect(dialog).toHaveCount(0);
  const center = page.getByRole("dialog", { name: /^(我的积分|积分与生成设置)$/ });
  await expect(center.getByRole("heading", { name: "我的积分", level: 3 })).toBeVisible();
  const packs = center.getByRole("tab", { name: "积分加油包" });
  if (process.env.VITE_ENABLE_PURCHASES === "1") {
    await expect(packs).toHaveAttribute("aria-selected", "true");
  } else {
    await expect(packs).toHaveCount(0);
    await expect(center.getByText("今日消耗记录")).toBeVisible();
  }
  await center.getByRole("button", { name: "关闭" }).click();
  await expect(center).toHaveCount(0);
}

test("积分不足显示差额，取消和查看积分均不提交生成", async ({ page }) => {
  const { calls, run } = await openCanvas(page, 3);
  await run.click();
  const dialog = page.getByRole("dialog", { name: "积分不足" });
  await expect(dialog).toContainText("视觉探索 · 还差 9 积分");
  await expect(dialog).toContainText("预计消耗 12 积分");
  await expect(dialog).toContainText("当前可用 3 积分");
  await dialog.getByRole("button", { name: "取消" }).click();
  await expect(dialog).toHaveCount(0);
  await run.click();
  await visitPacks(page);
  await expect(run).toBeEnabled();
  await expect(page.locator(".react-flow__node-brief textarea")).toHaveValue(
    "画一张湖面上的白船插画",
  );
  expect(calls).toHaveLength(0);
});

test("余额刚好够时直接生成，服务端预留时余额变化则显示差额且不重试", async ({ page }) => {
  const { calls, run } = await openCanvas(page, 12);
  let submissions = 0;
  await page.route("**/api/v1/explorations", (route) => {
    submissions++;
    return route.fulfill({
      status: 429,
      json: { error: "今日可用积分不足，仍可使用本机编辑", shortfall: { cost: 12, available: 7 } },
    });
  });
  await run.click();
  await expect(page.getByRole("dialog", { name: "积分不足" })).toContainText("还差 5 积分");
  await visitPacks(page);
  expect(submissions).toBe(1);
  expect(calls).toHaveLength(0);
});

test("创意助手的生图指令仍需确认，取消不提交", async ({ page }) => {
  const { calls } = await openCanvas(page);
  await page.route("**/api/v1/assistant", (route) =>
    route.fulfill({
      json: {
        reply: "画一张白船插画。",
        trace: [],
        actions: [{ type: "generate_visual", prompt: "画一张湖面上的白船插画" }],
      },
    }),
  );
  await page.getByRole("button", { name: "打开 AI 创意助手" }).click();
  await page.getByLabel("向 AI 创意助手发送指令").fill("画一张湖面上的白船插画");
  await page.getByRole("button", { name: "发送指令", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "视觉探索" });
  await expect(dialog).toContainText("studio-image");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  expect(calls).toHaveLength(0);
});

test("分享页智能排版使用相同的积分确认，窄屏展开后可取消", async ({ page }) => {
  const id = "a".repeat(32);
  let submissions = 0;
  let available = 28;
  await page.setViewportSize({ width: 320, height: 568 });
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/v1/shares/" + id) {
      return route.fulfill({
        json: {
          id,
          expiresAt: Date.now() + 86400000,
          recipe: {
            schema: "altera.share.v1",
            directions: [
              {
                layout: "split",
                layoutVariant: "reverse",
                typography: "balanced",
                ratio: "4:5",
                colors: ["#ABCDEF"],
                bg: "#123456",
                fg: "#FFFFFF",
                accent: "#ABCDEF",
                layerColors: {},
              },
            ],
            references: [],
          },
        },
      });
    }
    if (path === "/api/v1/capabilities") {
      const plan = { model: "studio-plan", provider: "Test", version: "p1", units: 2 };
      return route.fulfill({
        json: {
          catalog: { fast: {}, balanced: { plan }, high: {} },
          usage: { available, held: 0, limit: 40, recent: [] },
          maxTask: 40,
        },
      });
    }
    if (path === "/api/v1/explorations") submissions++;
    return route.fulfill({ status: 404 });
  });
  await page.goto("/share.html#" + id);
  await page.getByRole("button", { name: "在当前页换字试一次" }).click();
  await page.getByLabel(/标题（必填）/).fill("冬日海报");
  const prepare = page.getByRole("button", { name: "查看智能排版用量" });
  await prepare.click();
  const dialog = page.getByRole("dialog", { name: "智能排版" });
  await expect(dialog).toContainText("预计消耗 2 积分");
  await expect(dialog).toContainText("当前可用 28 积分");
  await dialog.locator("summary").click();
  await expect(dialog.getByText(/studio-plan/)).toBeVisible();
  await expect(dialog.getByRole("button", { name: "确认排版" })).toBeInViewport();
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBeTruthy();
  await dialog.getByRole("button", { name: "关闭" }).click();
  await expect(dialog).toHaveCount(0);
  expect(submissions).toBe(0);
  available = 0;
  await prepare.click();
  await expect(page.getByRole("dialog", { name: "积分不足" })).toContainText("还差 2 积分");
  await visitPacks(page);
  expect(submissions).toBe(0);
  available = 28;
  await prepare.click();
  await dialog.getByRole("button", { name: "确认排版" }).click();
  await expect.poll(() => submissions).toBe(1);
});

for (const multi of [true, false]) {
  test(
    multi
      ? "老画布主图和情绪板分别发送，优先兼容多图的档位"
      : "单图档位在节点上提示未发送的情绪板，点击探索只提交主图",
    async ({ page }) => {
      const requests: {
        task: string;
        quality: string;
        body: { image: string; styleImages?: string[]; prompts: string[] };
      }[] = [];
      const single = { provider: "Test", model: "single", version: "one", units: 5 };
      const dual = {
        provider: "OpenRouter",
        model: "google/gemini-2.5-flash-image",
        version: "two",
        units: 4,
      };
      await page.route("**/api/**", (route) => {
        const path = new URL(route.request().url()).pathname;
        if (path === "/api/v1/capabilities")
          return route.fulfill({
            json: {
              catalog: {
                balanced: { edit: single, generate: single },
                fast: multi ? { edit: dual } : {},
                high: {},
              },
              usage: { available: 40, limit: 40, held: 0, recent: [] },
              maxTask: 40,
            },
          });
        if (path === "/api/v1/explorations") requests.push(route.request().postDataJSON());
        return route.fulfill({ status: 502, json: { error: "测试终止" } });
      });
      await page.goto("/#/workspace");
      await page.getByRole("button", { name: "新建项目" }).first().click();
      await expect(page.getByRole("button", { name: /写下需求/ })).toBeVisible();
      const projectUrl = page.url();
      const projectId = new URL(projectUrl).hash.split("/")[2]!;
      await page.getByRole("button", { name: "返回工作台" }).click();
      await expect(page.getByRole("button", { name: "新建项目" }).first()).toBeVisible();
      await page.reload();
      await page.evaluate(async (id) => {
        // Seed a real recovery record without depending on Vite serving TypeScript sources.
        const asset = {
          id: 81,
          kind: "asset",
          name: "主图",
          role: "只作参考",
          dimensions: ["palette", "composition", "mood"],
          image: "/website/previews/poppy.jpg",
          x: 140,
          y: 70,
          width: 300,
        };
        const style = {
          id: 82,
          kind: "style",
          images: ["/website/previews/alps.jpg"],
          x: 140,
          y: 440,
          width: 300,
        };
        const gen = {
          id: 83,
          kind: "generate",
          x: 620,
          y: 195,
          width: 490,
          mode: "visual",
          directionCount: 1,
        };
        localStorage.setItem("altera_workspace_fallback_v1:" + id, JSON.stringify({
            schema: "altera.workspace.v1",
            graphVersion: 2,
            savedAt: Date.now(),
            projectName: "主图和情绪板",
            techniques: [],
            nodes: [asset, style, gen],
            edges: [
              { from: 81, to: 83 },
              { from: 82, to: 83 },
            ],
        }));
      }, projectId);
      await page.goto(projectUrl);
      const card = page.locator(".react-flow__node-generate");
      await expect(card).toContainText(multi ? "预计 4 积分" : "预计 5 积分");
      if (!multi) await expect(card).toContainText("风格参考图不会发送");
      expect(requests).toHaveLength(0);
      await card.getByRole("button", { name: "开始探索", exact: true }).click();
      await expect.poll(() => requests.length).toBe(1);
      await expect(page.getByRole("dialog", { name: "视觉探索" })).toHaveCount(0);
      const [request] = requests;
      expect(request!.task).toBe("edit");
      expect(request!.quality).toBe(multi ? "fast" : "balanced");
      expect(request!.body.image).toMatch(/^data:image/);
      expect(request!.body.styleImages ?? []).toHaveLength(multi ? 1 : 0);
      // The fixtures are warm poppies and a blue mountain. Verify actual image order after encoding.
      const colors = await page.evaluate(
        async (images) =>
          Promise.all(
            images.map(async (src) => {
              const image = new Image();
              image.src = src;
              await image.decode();
              const canvas = document.createElement("canvas");
              canvas.width = canvas.height = 1;
              const ctx = canvas.getContext("2d")!;
              ctx.drawImage(image, 0, 0, 1, 1);
              const [red, , blue] = ctx.getImageData(0, 0, 1, 1).data;
              return red! > blue! ? "warm" : "cool";
            }),
          ),
        [request!.body.image, ...(request!.body.styleImages ?? [])],
      );
      expect(colors).toEqual(multi ? ["warm", "cool"] : ["warm"]);
      expect(request!.body.prompts[0]).toContain("same subjects");
      if (multi) {
        expect(request!.body.styleImages![0]).toMatch(/^data:image\/jpeg/);
        expect(request!.body.prompts[0]).toContain("Image 2");
      } else expect(request!.body.prompts[0]).not.toContain("Image 2");
    },
  );
}
