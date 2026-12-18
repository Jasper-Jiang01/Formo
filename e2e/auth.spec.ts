import { expect, test } from "@playwright/test";

test("官网打开登录，按屏幕尺寸展示无字品牌图", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await expect(page).toHaveURL(/#\/login$/);
  const showcase = page.locator(".auth-showcase");
  await expect(showcase).toHaveText("");
  await expect(showcase.locator("button")).toHaveCount(0);
  const image = showcase.locator("img");
  for (const [width, height, filename] of [
    [1366, 768, "formo-materials.jpg"],
    [390, 844, "formo-materials-wide.jpg"],
  ] as const) {
    await page.setViewportSize({ width, height });
    await expect(image).toBeVisible();
    await expect
      .poll(() =>
        image.evaluate(
          (img, name) =>
            img instanceof HTMLImageElement &&
            img.complete &&
            img.naturalWidth > 0 &&
            img.currentSrc.endsWith(name),
          filename,
        ),
      )
      .toBe(true);
  }
  await page.getByRole("button", { name: "返回工作台" }).click();
  await expect(page).toHaveURL(/#\/workspace$/);
});

test("品牌图分层错峰悬浮，减少动态效果时保留静态原图", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/#/login");
  const art = page.locator(".auth-sculpture");
  const layers = art.locator("span");
  await expect(layers).toHaveCount(3);
  for (const width of [1366, 390]) {
    await page.setViewportSize({ width, height: 844 });
    const phases = await layers.evaluateAll((nodes) =>
      nodes.map((node) => {
        const style = getComputedStyle(node);
        return {
          delay: style.animationDelay,
          moving: node.getAnimations()[0]?.playState === "running",
          mask: style.maskImage,
        };
      }),
    );
    expect(new Set(phases.map((layer) => layer.delay)).size).toBe(3);
    expect(phases.every((layer) => layer.moving && layer.mask !== "none")).toBe(true);
  }
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect.poll(() => art.evaluate((el) => el.getAnimations({ subtree: true }).length)).toBe(0);
  await expect(art.locator("img")).toBeVisible();
});

test("鼠标在主视觉上移动时各层跟随，离开后复位，减少动态效果时不跟随", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/#/login");
  const art = page.locator(".auth-art");
  const offsets = () =>
    art
      .locator("span")
      .evaluateAll((layers) =>
        layers.map((layer) => Number.parseFloat(getComputedStyle(layer).translate) || 0),
      );
  await art.hover({ position: { x: 550, y: 120 } });
  await expect
    .poll(async () => {
      const [petal, glass, fiber] = await offsets();
      return glass > 0 && petal > glass && fiber > petal;
    })
    .toBe(true);
  await art.hover({ position: { x: 70, y: 560 } });
  await expect.poll(async () => (await offsets()).every((x) => x < 0)).toBe(true);
  await page.mouse.move(970, 100);
  await expect.poll(offsets).toEqual([0, 0, 0]);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await art.hover({ position: { x: 550, y: 120 } });
  await expect(art.locator(".auth-sculpture")).toHaveCSS("translate", "-50% -50%");
  expect(await offsets()).toEqual([0, 0, 0]);
});

test("登录各屏幕尺寸不横向溢出，小屏保留返回工作台入口", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/#/login");
  const panel = page.locator(".auth-page");
  await expect(panel).toBeVisible();
  for (const [width, height] of [
    [1920, 1180],
    [1440, 900],
    [1366, 768],
    [1024, 768],
    [860, 700],
    [768, 1024],
    [390, 844],
    [375, 667],
    [320, 568],
  ] as const) {
    await page.setViewportSize({ width, height });
    expect(await panel.evaluate((el) => el.scrollWidth)).toBe(width);
    const primary = page.locator(".auth-actions .studio-primary");
    await expect(primary).toBeInViewport();
    expect(await primary.evaluate((el) => el.clientHeight)).toBeGreaterThanOrEqual(44);
    await expect
      .poll(() =>
        page
          .locator(".auth-icon")
          .evaluateAll((images) =>
            images.every(
              (img) =>
                img instanceof HTMLImageElement &&
                img.complete &&
                img.naturalWidth > 0 &&
                img.getBoundingClientRect().width === img.naturalWidth,
            ),
          ),
      )
      .toBe(true);
  }
  if (await page.getByRole("heading", { name: "欢迎来到 Formo" }).isVisible()) {
    await expect(page.getByRole("button", { name: "微信登录" })).toBeVisible();
    await expect(page.getByText("无需账号也可以使用本机画布。")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "以本机模式继续" })).toHaveCount(0);
    await expect(
      page.getByRole("contentinfo").getByRole("button", { name: "登录帮助" }),
    ).toBeInViewport();
  }
  await page.getByRole("button", { name: "返回工作台" }).click();
  await expect(page).toHaveURL(/#\/workspace$/);
});

test("失败重试、登录帮助和本机模式保留工作台入口", async ({ page }) => {
  await page.goto("/?error=access_denied&error_description=Cancelled#/login");
  await expect(page.getByRole("alert")).toContainText("已取消登录");
  await expect(page).toHaveURL(/\/#\/login$/);
  if (!(await page.getByRole("button", { name: "选择其他登录方式" }).count())) {
    await page.getByRole("button", { name: "以本机模式继续" }).click();
    await expect(page).toHaveURL(/#\/workspace$/);
    return;
  }
  await page.getByRole("button", { name: "选择其他登录方式" }).click();
  if (await page.getByRole("heading", { name: "欢迎来到 Formo" }).isVisible()) {
    await page.getByRole("button", { name: "登录帮助" }).click();
    await expect(page.getByRole("heading", { name: "扫码没有反应" })).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByRole("heading", { name: "微信无法登录" })).toBeVisible();
    await page.getByRole("button", { name: "查看本机模式" }).click();
  }
  await expect(page.getByRole("heading", { name: "在本机开始创作" })).toBeVisible();
  await page.getByRole("button", { name: "进入本机工作台" }).click();
  await expect(page).toHaveURL(/#\/workspace$/);
});

test("账号入口遵循授权渠道，回调等待后提供重试", async ({ page, baseURL }) => {
  await page.route("**/.well-known/openid-configuration", (route) =>
    route.fulfill({
      headers: { "access-control-allow-origin": "*" },
      json: {
        authorization_endpoint: baseURL + "/mock-authorize",
        token_endpoint: baseURL + "/mock-token",
      },
    }),
  );
  let hint: string | null = null;
  await page.route("**/mock-authorize?*", (route) => {
    const url = new URL(route.request().url());
    hint = url.searchParams.get("login_hint");
    return route.fulfill({
      status: 302,
      headers: { location: "/?code=mock&state=" + url.searchParams.get("state") + "#/login" },
    });
  });
  let release = () => {};
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/mock-token", async (route) => {
    await pending;
    await route.fulfill({ status: 400, json: { error_description: "授权已过期" } });
  });
  await page.goto("/#/login");
  await expect(page.locator(".auth-body")).toBeVisible();
  test.skip(
    await page.getByRole("heading", { name: "在本机开始创作" }).isVisible(),
    "未配置在线登录",
  );
  for (const [button, channel] of [
    ["登录 / 注册", null],
    ["微信扫码", "wechat"],
    ["手机号", "phone"],
    ["QQ 登录", "qq"],
  ] as const) {
    await page.getByRole("button", { name: button }).click();
    if (channel === null) {
      await expect(page.getByRole("progressbar", { name: "正在登录" })).toBeVisible();
      release();
    }
    await expect(page.getByRole("alert")).toContainText("登录链接已过期");
    expect(hint).toBe(channel);
    await page.getByRole("button", { name: "重新登录" }).click();
  }
});

test("断网后重试保留手机端微信渠道，授权成功再进入工作台", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/#/login");
  await expect(page.locator(".auth-body")).toBeVisible();
  test.skip(
    await page.getByRole("heading", { name: "在本机开始创作" }).isVisible(),
    "未配置在线登录",
  );
  let attempts = 0;
  await page.route("**/.well-known/openid-configuration", (route) => {
    if (++attempts === 1) return route.abort();
    return route.fulfill({
      headers: { "access-control-allow-origin": "*" },
      json: {
        authorization_endpoint: baseURL + "/mock-authorize",
        token_endpoint: baseURL + "/mock-token",
        userinfo_endpoint: baseURL + "/mock-user",
      },
    });
  });
  let hint: string | null = null;
  await page.route("**/mock-authorize?*", (route) => {
    const url = new URL(route.request().url());
    hint = url.searchParams.get("login_hint");
    return route.fulfill({
      status: 302,
      headers: { location: "/?code=mock&state=" + url.searchParams.get("state") + "#/login" },
    });
  });
  await page.route("**/mock-token", (route) => route.fulfill({ json: { access_token: "mock" } }));
  await page.route("**/mock-user", (route) =>
    route.fulfill({ json: { sub: "mock-user", name: "测试用户" } }),
  );
  await page.getByRole("button", { name: "微信登录" }).click();
  await expect(page.getByRole("alert")).toContainText("暂时无法连接");
  await page.getByRole("button", { name: "重试" }).click();
  await expect(page).toHaveURL(/#\/workspace$/);
  expect(hint).toBe("wechat");
});

test("等待授权时可返回登录，停止本次请求并清理回调地址", async ({ page, baseURL }) => {
  await page.goto("/#/login");
  await expect(page.locator(".auth-body")).toBeVisible();
  test.skip(
    await page.getByRole("heading", { name: "在本机开始创作" }).isVisible(),
    "未配置在线登录",
  );
  await page.evaluate((origin) => {
    sessionStorage.setItem(
      "altera_oidc_tx_v1",
      JSON.stringify({
        state: "mock-state",
        codeVerifier: "mock",
        createdAt: Date.now(),
        channel: "phone",
        tokenEndpoint: origin + "/mock-token",
        redirectUri: origin + "/",
      }),
    );
  }, baseURL);
  let release = () => {};
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/mock-token", async (route) => {
    await pending;
    await route.fulfill({ status: 400, json: { error: "invalid_grant" } });
  });
  const cancelled = page.waitForEvent("requestfailed", (request) =>
    request.url().endsWith("/mock-token"),
  );
  await page.goto("/?code=mock&state=mock-state");
  await expect(page.getByRole("progressbar")).toBeVisible();
  await page.getByRole("button", { name: "返回登录" }).click();
  release();
  await cancelled;
  await expect(page).toHaveURL(/\/#\/login$/);
  await expect(page.getByRole("heading", { name: "欢迎来到 Formo" })).toBeVisible();
  expect(await page.evaluate(() => sessionStorage.getItem("altera_oidc_tx_v1"))).toBeNull();
});
