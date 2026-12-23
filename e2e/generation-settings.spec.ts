import { expect, test, type Page } from "@playwright/test";

test.use({ reducedMotion: "reduce", viewport: { width: 1440, height: 900 } });

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("altera_auth_session_v1", JSON.stringify({
      user: { id: "credit-fixture", name: "积分测试" }, accessToken: "fixture", expiresAt: Date.now() + 3600000,
    }));
  });
});

async function openCredits(
  page: Page,
  options: { login?: boolean; unlimited?: boolean; offline?: boolean; payment?: boolean } = {},
) {
  const posts: string[] = [];
  const offer = { model: "studio", provider: "Test", version: "1", units: 4 };
  const time = Date.parse("2026-12-18T08:21:00Z");
  const usage = {
    available: options.unlimited ? 999999 : 27,
    limit: options.unlimited ? 999999 : 40,
    held: 1,
    spent: 12,
    resetsAt: "2026-12-18T16:00:00Z",
    recent: [
      { id: "held", time, task: "vision", status: "running", units: 1 },
      { id: "failed", time: time - 60000, task: "edit", status: "failed", units: 0 },
      { id: "paid", time: time - 420000, task: "generate", status: "ready", units: 12 },
    ],
  };
  await page.route("**/api/**", (route) => {
    if (route.request().method() === "POST") posts.push(route.request().url());
    if (options.payment && route.request().url().includes("/payments/")) return route.fallback();
    if (options.offline || !route.request().url().includes("/capabilities"))
      return route.fulfill({ status: 503 });
    return route.fulfill({
      json: {
        catalog: {
          fast: { generate: offer, edit: offer, vision: { ...offer, units: 1 } },
          balanced: { generate: { ...offer, units: 7 } },
          high: {},
        },
        tier: { id: "free", label: "免费体验", allowedQualities: ["fast"], maxDirections: 3 },
        authRequired: options.login,
        authenticated: !options.login,
        payments: options.payment ? { enabled: true, channels: ["alipay"] } : undefined,
        usage,
        maxTask: options.payment ? 0 : 30,
      },
    });
  });
  await page.goto("/#/project/default");
  await page
    .getByRole("button", { name: /我的积分/ })
    .first()
    .click();
  const dialog = page.getByRole("dialog", { name: "我的积分" });
  await expect(dialog.getByRole("tab", { name: "充值积分" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  return { dialog, usage, posts };
}

test("我的积分直接展示四档充值包，切换套餐及查看明细不提交云端任务", async ({ page }, info) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: async (value: string) => sessionStorage.setItem("copied", value) },
    });
  });
  const { dialog, usage, posts } = await openCredits(page);
  await expect(dialog.getByRole("meter")).toHaveAttribute("aria-valuenow", "68");
  await expect(dialog).toContainText("已用 12");
  await expect(dialog).toContainText("预留中 1");
  await expect(dialog).toContainText("每日 00:00 重置");
  await expect(dialog.getByText(/生成画质|保存设置|快速预览|日常创作|细节优先/)).toHaveCount(0);
  const packs = dialog.getByRole("radio");
  await expect(packs).toHaveCount(4);
  await expect(packs.first()).toBeChecked();
  await dialog.getByText("¥39", { exact: true }).first().click();
  await expect(packs.nth(1)).toBeChecked();
  await expect(dialog).toContainText("创作加油包");
  await dialog.screenshot({ path: info.outputPath("credits.png") });
  const copy = dialog.getByRole("button", { name: "复制充值申请" });
  if (await copy.count()) {
    await copy.click();
    await expect(dialog).toContainText("尚未扣款");
    expect(await page.evaluate(() => sessionStorage.getItem("copied"))).toContain(
      "350 积分（含赠 30）· ¥39",
    );
    await dialog.getByText("¥99", { exact: true }).first().click();
    await expect(copy).toBeVisible();
  } else
    await expect(dialog.getByRole("link", { name: "前往充值" })).toHaveAttribute(
      "href",
      /^https:\/\//,
    );
  await dialog.getByRole("tab", { name: "使用记录" }).click();
  await expect(dialog).toContainText("16:21");
  await expect(dialog).toContainText("预留 1 积分");
  await expect(dialog).toContainText("未扣费");
  await expect(dialog).toContainText("−12 积分");
  await dialog.screenshot({ path: info.outputPath("history.png") });
  await dialog.getByRole("tab", { name: "使用记录" }).press("ArrowRight");
  await expect(dialog).toContainText("4 积分 / 张");
  await expect(dialog).not.toContainText("7 积分");
  await dialog.getByRole("tab", { name: "充值积分" }).click();
  await expect(packs.nth((await copy.count()) ? 2 : 1)).toBeChecked();
  usage.available = 30;
  usage.spent = 9;
  await dialog.getByRole("button", { name: "刷新积分" }).click();
  await expect(dialog.getByRole("meter")).toHaveAttribute("aria-valuenow", "75");
  await dialog.getByRole("button", { name: "关闭" }).click();
  await expect(dialog).toBeHidden();
  expect(posts.filter((url) => url.includes("explorations") || url.includes("ai-proxy"))).toEqual(
    [],
  );
});

test("窄屏下积分包无横向溢出，剪贴板不可用时可以手动复制", async ({ page }, info) => {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "clipboard", { value: undefined }),
  );
  const { dialog } = await openCredits(page);
  await page.setViewportSize({ width: 320, height: 568 });
  await expect(dialog.getByRole("radio")).toHaveCount(4);
  expect(
    await dialog.evaluate(
      (el) =>
        el.querySelector('[role="tabpanel"]')!.getBoundingClientRect().bottom <=
        el.getBoundingClientRect().bottom,
    ),
  ).toBe(true);
  await page.screenshot({ path: info.outputPath("mobile.png") });
  const copy = dialog.getByRole("button", { name: "复制充值申请" });
  if (await copy.count()) {
    await copy.click();
    await expect(dialog.getByLabel("申请内容")).toHaveValue(/轻量体验包/);
  }
  expect(
    await dialog.evaluate((el) =>
      Array.from(el.querySelectorAll("fieldset,[role=tablist],[role=tabpanel]")).every(
        (child) => child.scrollWidth <= child.clientWidth,
      ),
    ),
  ).toBe(true);

  await dialog.getByRole("button", { name: "关闭" }).click();
  await expect(dialog).toBeHidden();
});

test("未登录时不展示访客余额或私人记录", async ({ page }) => {
  const { dialog } = await openCredits(page, { login: true });
  await expect(dialog.getByRole("button", { name: "去登录" })).toBeVisible();
  await expect(dialog.getByRole("meter")).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "复制充值申请" })).toBeDisabled();
  await dialog.getByRole("tab", { name: "使用记录" }).click();
  await expect(dialog).toContainText("登录后查看使用记录");
  await expect(dialog).not.toContainText("−12 积分");
});

test("无限积分账号显示实际消耗，隐藏重复充值操作", async ({ page }) => {
  const { dialog } = await openCredits(page, { unlimited: true });
  await expect(dialog).toContainText("无需充值");
  await expect(dialog).toContainText("已用 12");
  await expect(dialog).not.toContainText("999999");
  await expect(dialog.getByRole("radio")).toHaveCount(0);
});

test("断网时可重试，恢复后重新读取真实余额", async ({ page }) => {
  const options = { offline: true };
  const { dialog } = await openCredits(page, options);
  await expect(dialog).toContainText("暂时无法连接平台");
  options.offline = false;
  await dialog.getByRole("button", { name: "刷新积分" }).click();
  await expect(dialog.getByRole("meter")).toHaveAttribute("aria-valuenow", "68");
});

test("工作台左栏可直接进入充值，不需要先打开个人菜单", async ({ page }, info) => {
  await page.route("**/api/v1/capabilities", (route) =>
    route.fulfill({
      json: {
        catalog: { fast: {}, balanced: {}, high: {} },
        maxTask: 30,
        usage: { available: 30, limit: 40, held: 0, recent: [], resetsAt: "2026-12-18T16:00:00Z" },
      },
    }),
  );
  await page.goto("/#/workspace");
  const entry = page.locator("aside").getByRole("button", { name: /我的积分.*充值/ });
  await expect(entry).toBeInViewport();
  await entry.screenshot({ path: info.outputPath("entry.png") });
  await entry.click();
  const dialog = page.getByRole("dialog", { name: "我的积分" });
  await expect(dialog.getByRole("tab", { name: "充值积分" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(dialog.getByRole("radio")).toHaveCount(4);
  await dialog.getByRole("button", { name: "关闭" }).click();
  await expect(dialog).toHaveCount(0);
});

test("关闭 AI 也能查单，旧订单延迟到账不会让新订单显示成功", async ({ page }) => {
  const order = { credits: 80, amount: 9.9, channel: "alipay", packName: "轻量体验包", createdAt: Date.now() };
  let created = 0;
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/payments/create", route =>
    route.fulfill({ json: { ...order, orderId: "FM" + ++created, payUrl: "https://example.invalid" } }));
  await page.route("**/payments/status?*", async route => {
    const orderId = new URL(route.request().url()).searchParams.get("orderId");
    if (orderId === "FM1") await wait;
    await route.fulfill({ json: { ...order, orderId, status: orderId === "FM1" ? "paid" : "pending" } });
  });
  await page.route("**/payments/history", route => route.fulfill({ json: {
    orders: [{ ...order, orderId: "FM1", status: "paid" }, { ...order, orderId: "FM2", status: "pending" }],
    ledger: [{ id: 1, time: Date.now(), delta: 80, balance: 95, kind: "recharge" }],
  } }));
  const { dialog } = await openCredits(page, { payment: true });
  await expect(dialog.getByRole("meter")).toBeVisible();
  const pay = dialog.getByRole("button", { name: /使用支付宝支付/ });
  await pay.click();
  const requested = page.waitForRequest("**/payments/status?orderId=FM1");
  await dialog.getByText("已付款，刷新状态").click();
  await requested;
  await dialog.getByText("返回重选").click();
  await pay.click();
  await expect(dialog).toContainText("FM2");
  const response = page.waitForResponse("**/payments/status?orderId=FM1");
  release();
  await response;
  await dialog.getByText("已付款，刷新状态").click();
  await expect(dialog).toContainText("暂未确认到账");
  await expect(dialog).not.toContainText("支付成功");
  await dialog.getByRole("tab", { name: "充值记录" }).click();
  await expect(dialog).toContainText("80 积分 · ¥9.9 · 已到账");
  await expect(dialog).toContainText("+80 · 余额 95");
  await expect(dialog.getByText("核实到账")).toHaveCount(1);
});
