// Exercise the actual same-origin API on loopback. The upstream is always injected.
import { test } from "node:test";
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: { getItem: () => null },
});
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { createPlatform } from "../server/platform.ts";
import { Budget } from "../server/budget.ts";
import { buildCatalog } from "../server/catalog.ts";
import { quote, preferences, effectiveConfig } from "../src/core/platform.ts";
const both = {
  ALTERA_PLATFORM_ENABLED: "1",
  SILICONFLOW_API_KEY: "sf-test-only",
  DASHSCOPE_API_KEY: "dash-test-only",
};
const body = {
  directionCount: 2,
  max_tokens: 900,
  messages: [
    { role: "system", content: "返回方向" },
    { role: "user", content: "两个创意" },
  ],
};
const ok = () =>
  Response.json({
    choices: [
      {
        message: {
          content: JSON.stringify({ directions: [{ concept: "one" }, { concept: "two" }] }),
        },
      },
    ],
    usage: { prompt_tokens: 9, completion_tokens: 11 },
    private: "upstream-only",
  });
const img =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRz0AAAAASUVORK5CYII=";
const png = "data:image/png;base64," + img;

async function fixture(t, env = both, callback = ok) {
  const calls = [];
  const transport = (url, options) => {
    calls.push({ url, ...options });
    return callback(calls.length, options);
  };
  const server = createServer(createPlatform(env, { file: ":memory:", transport }));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  const origin = "http://127.0.0.1:" + server.address().port;
  async function send(path, post, cookie = "", headers = {}) {
    const response = await fetch(origin + path, {
      method: post ? "POST" : "GET",
      headers: { origin, cookie, "Content-Type": "application/json", ...headers },
      body: post ? JSON.stringify(post) : undefined,
    });
    return {
      status: response.status,
      cookie: response.headers.get("set-cookie")?.split(";")[0],
      data: await response.json(),
    };
  }
  const { data: cap, cookie } = await send("/capabilities");
  const job = (task = "plan", input = body, quality = "balanced") => ({
    task,
    quality,
    requestId: randomUUID(),
    body: input,
    version: cap.catalog[quality][task]?.version,
  });
  return {
    origin,
    calls,
    cap,
    job,
    send,
    cookie,
    post: (req, headers) => send("/explorations", req, cookie, headers),
    get: async (path = "/usage") => (await send(path, null, cookie)).data,
  };
}
test("未开启或未接入平台时不向访客宣告云端能力", async (t) => {
  for (const env of [{ ...both, ALTERA_PLATFORM_ENABLED: "0" }, { ALTERA_PLATFORM_ENABLED: "1" }]) {
    const f = await fixture(t, env);
    assert.deepEqual(f.cap.catalog, { fast: {}, balanced: {}, high: {} });
    assert.equal(f.cookie, undefined);
    assert.equal((await f.post(f.job())).status, 503);
    assert.equal(f.calls.length, 0);
  }
});
test("新用户默认均衡，保留已启用的自带密钥。切换智能选择与仅本机后不混入密钥", () => {
  const dev = { apiKey: "key-test", enabled: true, baseUrl: "https://unused.invalid" };
  assert.deepEqual(preferences({ enabled: false }), { mode: "smart", quality: "balanced" });
  assert.equal(preferences(dev).mode, "developer");
  const { catalog } = buildCatalog(both);
  const service = { catalog, maxTask: 10 };
  const p = effectiveConfig("smart", "high", dev, service);
  assert.equal(p.apiKey, "");
  assert.equal(p.enabled, true);
  assert.equal(effectiveConfig("developer", "high", dev, service), dev);
  assert.equal(effectiveConfig("local", "high", dev, service).enabled, false);
  assert.equal(quote(p.platform, "generate", 2).cost, 10);
  assert.throws(() => quote(p.platform, "edit", 3), /上限/);
  assert.throws(() => quote(p.platform, "mask"), /选区重绘/);
});
test("白名单按任务与偏好选模，禁用和覆盖仅影响目标档位", () => {
  const { catalog: c } = buildCatalog({
    ...both,
    ALTERA_SF_GENERATE_HIGH: "image-pro",
    ALTERA_SF_GENERATE_HIGH_UNITS: "9",
    ALTERA_SF_EDIT_FAST: "-",
    ALTERA_SF_MASK: "bad model",
  });
  assert.equal(c.fast.plan.model, "qwen-flash");
  assert.equal(c.high.plan.model, "qwen-max");
  assert.equal(c.balanced.plan.provider, "硅基流动");
  assert.equal(c.fast.edit, undefined);
  assert.match(c.balanced.edit.model, /Edit/);
  assert.equal(c.high.generate.units, 9);
  assert.equal(c.high.generate.model, "image-pro");
  assert.equal(c.high.mask, undefined);
  assert.notEqual(c.balanced.plan.version, c.fast.plan.version);
  assert.doesNotMatch(JSON.stringify(c), /test-only/);
});
test("服务端固定模型和地址，忽略越权参数，重复请求和跨访客状态隔离", async (t) => {
  const f = await fixture(t);
  const req = f.job("plan", {
    ...body,
    model: "wrong",
    apiKey: "wrong",
    baseUrl: "https://unused.invalid",
    extra: "wrong",
    max_tokens: 999999,
  });
  const { data, status } = await f.post(req);
  assert.equal(status, 200);
  assert.doesNotMatch(JSON.stringify([f.cap, data]), /test-only|upstream-only|wrong/);
  assert.equal(f.calls[0].url, "https://api.siliconflow.cn/v1/chat/completions");
  assert.equal(f.calls[0].headers.Authorization, "Bearer sf-test-only");
  const params = JSON.parse(f.calls[0].body);
  assert.equal(params.max_tokens, 900);
  assert.equal(params.model, f.cap.catalog.balanced.plan.model);
  assert.doesNotMatch(f.calls[0].body, /wrong/);
  assert.equal(data.usage.available, 39);
  assert.equal((await f.post(req)).status, 409);
  assert.equal((await f.post({ ...req, body })).status, 409);
  const path = "/explorations/" + req.requestId;
  assert.equal((await f.get(path)).status, "ready");
  assert.equal((await f.send(path)).status, 404);
  assert.equal((await f.send("/explorations", f.job(), f.cookie + "x")).status, 401);
  assert.equal(f.calls.length, 1);
});
test("来源、模型版本、任务和图片不匹配时零调用", async (t) => {
  const f = await fixture(t);
  assert.equal((await f.post(f.job(), { origin: "https://unused.invalid" })).status, 403);
  assert.equal((await f.post({ ...f.job(), quality: "high" })).status, 409);
  assert.equal((await f.post({ ...f.job(), task: "edit" })).status, 409);
  for (const req of [
    f.job("edit", { prompts: ["a"] }),
    f.job("generate", { image: png, prompts: ["a"] }),
    f.job("generate", { prompts: ["a", "a"] }),
    f.job("plan", { ...body, directionCount: 5 }),
  ]) {
    assert.equal((await f.post(req)).status, 400);
  }
  assert.equal(f.calls.length, 0);
});
test("限流时仅改用一次已披露的备用模型，用户只消耗一次试用点数", async (t) => {
  const f = await fixture(t, both, (i) =>
    i === 1 ? new Response("private", { status: 429 }) : ok(),
  );
  const { data, status } = await f.post(f.job());
  assert.equal(status, 200);
  assert.equal(f.calls.length, 2);
  assert.equal(f.calls[1].headers.Authorization, "Bearer dash-test-only");
  assert.equal(data.model, "qwen-plus");
  assert.equal(data.backup, true);
  assert.equal(data.usage.recent[0].backup, true);
  assert.equal(data.usage.available, 39);
});
test("二次限流、上游错误、超时和无效格式不会无限重试或扣访客点数", async (t) => {
  for (const [attempts, reply] of [
    [2, () => new Response("private", { status: 429 })],
    [1, () => new Response("private", { status: 500 })],
    [
      1,
      () => {
        throw new Error("private");
      },
    ],
    [1, () => Response.json({ choices: [] })],
  ]) {
    const f = await fixture(t, both, reply);
    const result = await f.post(f.job());
    assert.equal(result.status, 502);
    assert.doesNotMatch(JSON.stringify(result.data), /private/);
    assert.equal(f.calls.length, attempts);
    const usage = await f.get();
    assert.equal(usage.available, 40);
    assert.equal(usage.held, 0);
  }
});
test("多图按方向返回，未生成、重复和无效图片不消耗访客点数", async (t) => {
  const f = await fixture(t, both, (i) =>
    Response.json(i === 2 ? {} : { data: [{ b64_json: i === 4 ? "notAnImage" : img }] }),
  );
  const { data, status } = await f.post(f.job("generate", { prompts: ["a", "b", "c", "d"] }));
  assert.equal(status, 200);
  assert.equal(f.calls.length, 4);
  assert.equal(data.items.length, 4);
  assert.ok(data.items[0].data);
  assert.match(data.items[2].error, /重复/);
  assert.equal(data.usage.recent[0].status, "partial");
  assert.equal(data.usage.available, 35);
  assert.equal(data.usage.held, 0);
});
test("原生遮罩走 multipart 接口，原图回传直接拒绝", async (t) => {
  const f = await fixture(t, { ...both, ALTERA_SF_MASK: "fixture-mask" }, () =>
    Response.json({ data: [{ b64_json: img }] }),
  );
  const job = f.job("mask", { prompts: ["modify"], image: png, mask: png });
  const result = await f.post(job);
  assert.equal(result.status, 502);
  assert.match(result.data.error, /重复/);
  assert.match(f.calls[0].url, /images\/edits$/);
  assert.equal(f.calls[0].body.get("model"), "fixture-mask");
  assert.equal(f.calls[0].body.get("mask").type, "image/png");
  assert.equal((await f.get()).available, 40);
});
test("锁定单次、每日、平台预算和并发，运行中的占用可查询", async (t) => {
  const gate = Promise.withResolvers(),
    start = Promise.withResolvers();
  const f = await fixture(
    t,
    {
      ...both,
      ALTERA_MAX_TASK_UNITS: "2",
      ALTERA_DAILY_GUEST_UNITS: "1",
      ALTERA_MAX_CONCURRENT: "1",
    },
    async () => {
      start.resolve();
      await gate.promise;
      return ok();
    },
  );
  const task = f.post(f.job());
  await start.promise;
  try {
    assert.equal((await f.get()).held, 1);
    assert.equal((await f.post(f.job())).status, 429);
    const other = await f.send("/capabilities");
    assert.equal((await f.send("/explorations", f.job(), other.cookie)).status, 429);
  } finally {
    gate.resolve();
  }
  assert.equal((await task).status, 200);
  assert.equal((await f.post(f.job())).status, 429);
  assert.equal((await f.post(f.job("generate", { prompts: ["one"] }))).status, 429);
  assert.equal(f.calls.length, 1);
  const global = await fixture(t, { ...both, ALTERA_DAILY_PLATFORM_UNITS: "2" });
  assert.equal((await global.post(global.job())).status, 200);
  assert.equal((await global.post(global.job())).status, 429);
  assert.equal(global.calls.length, 1);
});
test("意外中断后释放过期预留，保留请求编号和平台风险用量，按北京时间换日", () => {
  const b = new Budget(":memory:", { ALTERA_DAILY_PLATFORM_UNITS: "1" });
  try {
    const time = Date.parse("2026-12-13T15:53:00Z");
    const rec = { id: "a", task: "plan", user: "guest", hash: "x", model: "m", units: 1, upper: 1 };
    b.reserve(rec, time);
    assert.equal(b.usage("guest", time).held, 1);
    assert.equal(b.usage("guest", time + 301000).held, 0);
    assert.equal(b.status("guest", "a").status, "unknown");
    assert.throws(() => b.reserve({ ...rec, id: "b" }, time + 302000), /平台/);
    b.reserve({ ...rec, id: "b" }, time + 420000);
    assert.equal(b.usage("guest", time + 420000).available, 39);
    assert.throws(() => b.reserve(rec, time + 420000), /已经受理/);
  } finally {
    b.db.close();
  }
});
test("预留主备最高用量，按实际成功的模型结算", async (t) => {
  const env = { ...both, ALTERA_SF_PLAN_UNITS: "2", ALTERA_DASH_PLAN_UNITS: "6" };
  for (const fallback of [false, true]) {
    const f = await fixture(t, env, (i) =>
      fallback && i === 1 ? new Response(null, { status: 429 }) : ok(),
    );
    assert.equal(f.cap.catalog.balanced.plan.units, 6);
    const { data } = await f.post(f.job());
    assert.equal(data.usage.available, fallback ? 34 : 38);
  }
});
test("读图拆解只接收内嵌缩略图，按一次分析计点，拒绝远程 URL", async (t) => {
  const f = await fixture(t, both, () =>
    Response.json({ choices: [{ message: { content: JSON.stringify({ paletteName: "薄雾" }) } }] }),
  );
  const analyze = (url) =>
    f.job("vision", {
      max_tokens: 240,
      messages: [
        body.messages[0],
        {
          role: "user",
          content: [
            { type: "text", text: "读图" },
            { type: "image_url", image_url: { url } },
          ],
        },
      ],
    });
  assert.equal((await f.post(analyze("https://unused.invalid/a.jpg"))).status, 400);
  const { data } = await f.post(analyze("data:image/jpeg;base64,/9j/AA=="));
  assert.equal(data.usage.available, 38);
  assert.equal(f.calls.length, 1);
  assert.equal(JSON.parse(f.calls[0].body).max_tokens, 240);
});
test("用户取消时不自动重发，释放访客预留", { timeout: 5000 }, async (t) => {
  const started = Promise.withResolvers(),
    ended = Promise.withResolvers();
  const f = await fixture(t, both, async (_, init) => {
    started.resolve();
    await once(init.signal, "abort");
    ended.resolve();
    throw new Error("aborted");
  });
  const ctrl = new AbortController();
  const req = f.job();
  const pending = fetch(f.origin + "/explorations", {
    method: "POST",
    headers: { origin: f.origin, cookie: f.cookie, "Content-Type": "application/json" },
    body: JSON.stringify(req),
    signal: ctrl.signal,
  });
  await started.promise;
  ctrl.abort();
  await assert.rejects(pending, { name: "AbortError" });
  await ended.promise;
  assert.equal((await f.get("/explorations/" + req.requestId)).status, "cancelled");
  assert.equal((await f.get()).available, 40);
  assert.equal(f.calls.length, 1);
});
