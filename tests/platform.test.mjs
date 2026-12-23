// Exercise the actual same-origin API on loopback. The upstream is always injected.
import { test } from "node:test";
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: { getItem: () => null },
});
import assert from "node:assert/strict";
import { createAiServer } from "../server/http.ts";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { Budget } from "../server/budget.ts";
import { buildCatalog } from "../server/catalog.ts";
import { quote, preferences, effectiveConfig } from "../src/core/platform.ts";
const both = {
  ALTERA_PLATFORM_ENABLED: "1",
  SILICONFLOW_API_KEY: "sf-test-only",
  DASHSCOPE_API_KEY: "dash-test-only",
};
const body = {
  operation: "directions", mode: "poster", directionCount: 2,
  briefTitle: "校园活动", briefText: "两个创意", idea: "春日",
  paletteName: "清新", moodTags: [], note: "", references: [],
};
const proposals = ["hero", "ticket"].map((layout) => ({
  concept: "方向" + layout, rationale: "突出主题", layout,
  title: "活动", sub: "", cta: "", badge: "", idea: "春日",
}));
const legacyMessages = [{ role: "system", content: "客户端提示" }, { role: "user", content: "两个创意" }];
const ok = () =>
  Response.json({
    choices: [
      {
        message: {
          content: JSON.stringify({ directions: proposals }),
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
  const server = createAiServer({ ALTERA_DAILY_GUEST_UNITS: "40", ALTERA_WELCOME_CREDITS: "0", ...env }, { file: ":memory:", transport });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  const origin = "http://127.0.0.1:" + server.address().port;
  async function send(path, post, cookie = "", headers = {}) {
    const response = await fetch(origin + "/api/v1" + path, {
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
test("服务端固定模型和地址，拒绝越权参数，重复请求和跨访客状态隔离", async (t) => {
  const f = await fixture(t);
  const invalid = f.job("plan", {
    ...body,
    model: "wrong",
    apiKey: "wrong",
    baseUrl: "https://unused.invalid",
    extra: "wrong",
    max_tokens: 999999,
  });
  assert.equal((await f.post(invalid)).status, 400);
  assert.equal(f.calls.length, 0);
  const req = f.job();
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
  const replay = await f.post(req);
  assert.equal(replay.status, 200);
  assert.equal(replay.data.recovered, true);
  assert.equal(replay.data.requestId, req.requestId);
  assert.deepEqual(replay.data.items, data.items);
  assert.equal(replay.data.usage.available, data.usage.available);
  assert.equal(f.calls.length, 1);
  assert.equal((await f.post({ ...req, body: { ...body, note: "新内容" } })).status, 409);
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
    f.job("plan", { ...body, directionCount: 13 }),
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
  const personal = await f.post(f.job());
  assert.equal(personal.status, 429);
  assert.deepEqual(personal.data.shortfall, { cost: 1, available: 0 });
  const capped = await f.post(f.job("generate", { prompts: ["one"] }));
  assert.equal(capped.status, 429);
  assert.equal(capped.data.shortfall, undefined);
  assert.equal(f.calls.length, 1);
  const global = await fixture(t, { ...both, ALTERA_DAILY_PLATFORM_UNITS: "2" });
  assert.equal((await global.post(global.job())).status, 200);
  const exhausted = await global.post(global.job());
  assert.equal(exhausted.status, 429);
  assert.equal(exhausted.data.shortfall, undefined);
  assert.equal(global.calls.length, 1);
});
test("意外中断后释放过期预留，保留请求编号和平台风险用量，按北京时间换日", () => {
  const b = new Budget(":memory:", { ALTERA_DAILY_PLATFORM_UNITS: "1", ALTERA_DAILY_GUEST_UNITS: "40", ALTERA_WELCOME_CREDITS: "0" });
  try {
    const time = Date.parse("2026-12-13T15:53:00Z");
    const rec = { id: "a", task: "plan", user: "guest", hash: "x", model: "m", units: 1, upper: 1 };
    b.reserve(rec, time);
    assert.equal(b.usage("guest", time).held, 1);
    assert.equal(b.usage("guest", time).spent, 0);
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
test("无限额度的今日消耗包含前六条以外的记录，进行中金额只计入预留", () => {
  const budget = new Budget(":memory:", { ALTERA_UNLIMITED_USERS: "studio" });
  try {
    const now = Date.parse("2026-12-18T04:00:00Z");
    for (let i = 0; i < 9; i++) {
      const record = { user: "studio", task: "plan", id: String(i), hash: "x", model: "m", units: 2, upper: 2 };
      budget.reserve(record, now + i);
      if (i < 8) budget.finish(record, "ready", 2, 2, "m", false);
    }
    const usage = budget.usage("studio", now + 10);
    assert.equal(usage.recent.length, 6);
    assert.equal(usage.spent, 16);
    assert.equal(usage.held, 2);
    assert.equal(usage.available, 999999);
  } finally {
    budget.db.close();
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
    assert.equal(data.usage.spent, fallback ? 6 : 2);
  }
});
test("读图拆解只接收内嵌缩略图，按一次分析计点，拒绝远程 URL", async (t) => {
  const f = await fixture(t, both, () =>
    Response.json({ choices: [{ message: { content: JSON.stringify({ paletteName: "薄雾", layouts: ["大图沉浸"], moodTags: ["柔光"] }) } }] }),
  );
  const analyze = (image) => f.job("vision", { operation: "analyze", image });
  assert.equal((await f.post(analyze("https://unused.invalid/a.jpg"))).status, 400);
  const { data } = await f.post(analyze("data:image/jpeg;base64,/9j/AA=="));
  assert.equal(data.usage.available, 38);
  assert.equal(f.calls.length, 1);
  assert.equal(JSON.parse(f.calls[0].body).max_tokens, 600);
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
  const pending = fetch(f.origin + "/api/v1/explorations", {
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

test("整理和润色使用服务端提示，按返回结构结算，拒绝错误任务和自带提示", async (t) => {
  const results = [{ summary: "整理后的需求", private: "不返回" }, { text: "更简洁" }, { directions: [] }];
  const f = await fixture(t, both, (i) =>
    Response.json({ choices: [{ message: { content: JSON.stringify(results[i - 1]) } }] }),
  );
  const organize = { operation: "organize", docContent: "附件要求", text: "补充" };
  const polish = { operation: "polish", text: "原文", style: "concise" };
  for (const req of [
    f.job("plan", { ...organize, messages: legacyMessages }),
    f.job("vision", polish),
    f.job("plan", { ...polish, style: "other" }),
  ]) assert.equal((await f.post(req)).status, 400);
  assert.equal(f.calls.length, 0);
  const first = await f.post(f.job("plan", organize));
  assert.equal(first.status, 200);
  assert.doesNotMatch(JSON.stringify(first.data), /不返回/);
  assert.match(JSON.parse(f.calls[0].body).messages[1].content, /附件要求[\s\S]*补充/);
  assert.equal((await f.post(f.job("plan", polish))).status, 200);
  assert.equal((await f.post(f.job("plan", polish))).status, 502);
  assert.equal((await f.get()).available, 38);
});

test("独立 API 只挂载平台路由，不公开开发代理、OCR、静态文件或用量库", async (t) => {
  const f = await fixture(t);
  assert.deepEqual(await (await fetch(f.origin + "/healthz")).json(), { ok: true });
  for (const path of ["/api/ai-proxy", "/api/vision", "/index.html", "/runtime/altera-usage.sqlite",
    "/api/v10/capabilities", "/capabilities"]) {
    assert.equal((await fetch(f.origin + path)).status, 404);
  }
  assert.equal(f.calls.length, 0);
});

test("规划和读图拒绝未声明字段、旧消息、远程参考及数量冲突，校验失败不预留", async (t) => {
  const f = await fixture(t);
  const image = "data:image/jpeg;base64,/9j/AA==";
  const reference = { image, scope: "质感" };
  for (const job of [
    f.job("plan", { messages: legacyMessages, directionCount: 2 }),
    f.job("plan", { ...body, messages: legacyMessages }),
    f.job("plan", { ...body, system: "自带提示" }),
    f.job("plan", { ...body, references: [reference] }),
    f.job("vision", { ...body, references: [{ ...reference, image: "https://unused.invalid" }] }),
    f.job("vision", { ...body, references: [reference, reference] }),
    f.job("vision", { operation: "analyze", image, messages: legacyMessages }),
    f.job("plan", { operation: "analyze", image }),
    f.job("plan", { ...body, mode: "visual", lockedFacts: { title: "隐藏文案" } }),
    f.job("plan", { ...body, allowedLayouts: ["unknown"] }),
  ]) assert.equal((await f.post(job)).status, 400);
  assert.equal(f.calls.length, 0);
  assert.deepEqual((await f.get()).recent, []);
});

test("平台构造系统提示、引用用途和版本，服务端还原锁定文案，仅透传有效字段", async (t) => {
  const f = await fixture(t, both, () => Response.json({
    choices: [{ message: { content: JSON.stringify({
      directions: proposals.map((d) => ({ ...d, hidden: "不返回", accent: "#123456" })),
      private: "不返回",
    }) } }],
  }));
  const input = { ...body, lockedFacts: { title: "夜市", cta: "立即报名" },
    references: [{ image: "data:image/jpeg;base64,/9j/AA==", scope: "只作参考 · 质感" }],
    note: "仅作用户内容" };
  assert.equal(f.cap.catalog.balanced.vision.promptVersion, "canvas.v1");
  const { data, status } = await f.post(f.job("vision", input));
  assert.equal(status, 200);
  const { messages, response_format } = JSON.parse(f.calls[0].body);
  assert.equal(response_format, undefined);
  assert.equal(messages[0].role, "system");
  assert.doesNotMatch(messages[0].content, /仅作用户内容/);
  const fields = JSON.parse(messages[1].content[0].text);
  assert.deepEqual(fields.referenceScopes, ["只作参考 · 质感"]);
  assert.equal(fields.note, input.note);
  assert.equal(messages[1].content[1].image_url.url, input.references[0].image);
  const content = data.items[0].choices[0].message.content;
  assert.doesNotMatch(content, /不返回|accent/);
  for (const d of JSON.parse(content).directions) {
    assert.equal(d.title, "夜市");
    assert.equal(d.cta, "立即报名");
  }
});

test("平台格式错误、重复结果、非法词典或超出指定版式均不扣访客点数，不静默换模型", async (t) => {
  const results = [
    { directions: [{}] },
    { directions: proposals.slice(0, 1) },
    { directions: [proposals[0], proposals[0]] },
    { directions: [proposals[0], { ...proposals[1], layout: "unknown" }] },
    { directions: proposals },
    { paletteName: "暖光", layouts: ["大图沉浸"], moodTags: ["未定义标签"] },
  ];
  const f = await fixture(t, both, (i) => Response.json({
    choices: [{ message: { content: JSON.stringify(results[i - 1]) } }],
  }));
  for (const [i] of results.entries()) {
    const job = i === 5 ? f.job("vision", { operation: "analyze", image: "data:image/jpeg;base64,/9j/AA==" })
      : f.job("plan", i === 4 ? { ...body, allowedLayouts: ["hero"] } : body);
    assert.equal((await f.post(job)).status, 502);
    assert.equal(f.calls.length, i + 1);
  }
  assert.equal((await f.get()).available, 40);
  assert.equal((await f.get()).held, 0);
});

test("结构化解码按候选服务单独启用，报价版本随能力变化，备用模型不误用参数", async (t) => {
  const f = await fixture(t, { ...both, ALTERA_SF_PLAN_JSON_SCHEMA: "1" },
    (i) => i === 1 ? new Response(null, { status: 429 }) : ok());
  const previous = buildCatalog(both).catalog.balanced.plan.version;
  assert.notEqual(f.cap.catalog.balanced.plan.version, previous);
  assert.equal((await f.post({ ...f.job(), version: previous })).status, 409);
  assert.equal((await f.post(f.job())).status, 200);
  const [first, second] = f.calls.map((call) => JSON.parse(call.body));
  assert.equal(first.response_format.type, "json_schema");
  const schema = first.response_format.json_schema.schema.properties.directions;
  assert.equal(schema.minItems, 2);
  assert.equal(schema.maxItems, 2);
  assert.deepEqual(schema.items.properties.layout.enum, ["hero", "ticket", "split", "grid"]);
  assert.equal(second.response_format, undefined);
});

test("客户端与独立服务联调，读图和带图规划共用真实任务协议", async (t) => {
  const { analyzeImageWithVlm, generateDirectionsWithAi } = await import("../src/core/aiClient.ts");
  const image = "data:image/jpeg;base64,/9j/AA==";
  const analysis = { paletteName: "薄雾", layouts: ["大图沉浸"], moodTags: ["柔光"] };
  const f = await fixture(t, { ...both, ALTERA_AGENT_HARNESS: "0" }, (i) => i === 1
    ? Response.json({ choices: [{ message: { content: JSON.stringify(analysis) } }] })
    : ok());
  const client = effectiveConfig("smart", "balanced", {}, f.cap);
  const direct = globalThis.fetch;
  const submitted = [];
  t.mock.method(globalThis, "fetch", (path, init) => {
    assert.equal(path, "/api/v1/explorations");
    const job = JSON.parse(init.body);
    submitted.push(job);
    return direct(f.origin + path, {
      ...init, headers: { ...init.headers, origin: f.origin, cookie: f.cookie },
    });
  });
  const result = await analyzeImageWithVlm(image, client);
  assert.deepEqual(result.data, analysis, result.error);
  const request = {
    ...body, lockedFacts: { title: "必须保留" },
    references: [{ image, scope: "质感", required: false, private: "不外发" }],
  };
  const plan = await generateDirectionsWithAi(request, 2, client);
  assert.equal(plan.data?.length, 2, plan.error);
  assert.ok(plan.data.every((item) => item.title === "必须保留"));
  assert.deepEqual(submitted.map((j) => j.task), ["vision", "vision"]);
  assert.deepEqual(submitted.map((j) => j.body.operation), ["analyze", "directions"]);
  assert.doesNotMatch(JSON.stringify(submitted), /messages|apiKey|baseUrl|test-only|不外发/);
  assert.equal(f.calls.length, 2);
});

const exampleRecipe = {
  schema: "altera.share.v1",
  directions: [{
    layout: "split", layoutVariant: "reverse", typography: "balanced", ratio: "4:5",
    colors: ["#ABCDEF"], bg: "#123456", fg: "#FFFFFF", accent: "#ABCDEF", layerColors: {},
  }],
  references: [{ dimensions: ["palette"], colors: ["#ABCDEF"], layouts: [], moods: [] }],
};
test("无模型也可发布和访问脱敏示例，访客不能管理链接，撤销立即生效", async (t) => {
  const f = await fixture(t, {});
  const author = await f.send("/shares");
  const guest = await f.send("/shares");
  assert.ok(author.cookie && guest.cookie && author.cookie !== guest.cookie);
  const created = await f.send("/shares", exampleRecipe, author.cookie);
  assert.equal(created.status, 201);
  assert.match(created.data.id, /^[a-f0-9]{32}$/);
  assert.ok(created.data.expiresAt > Date.now());
  const path = "/shares/" + created.data.id;
  const read = await f.send(path);
  assert.deepEqual(read.data, { ...created.data, recipe: exampleRecipe });
  assert.deepEqual((await f.send("/shares", null, guest.cookie)).data, []);
  assert.deepEqual((await f.send("/shares", null, author.cookie)).data, [created.data]);
  assert.equal((await f.send(path + "/revoke", {}, guest.cookie)).status, 404);
  assert.equal((await f.send(path, exampleRecipe, author.cookie)).status, 404);
  assert.equal((await f.send(path + "/revoke", {}, author.cookie)).status, 200);
  assert.equal((await f.send(path)).status, 404);
  assert.deepEqual((await f.send("/shares", null, author.cookie)).data, []);
  assert.equal(f.calls.length, 0);
});

test("分享 API 双重白名单、同源检查、大小上限和过期清理不消耗试用点数", async (t) => {
  const f = await fixture(t);
  const offer = (recipe, headers) => f.send("/shares", recipe, f.cookie, headers);
  assert.equal((await offer(exampleRecipe, { origin: "https://other.invalid" })).status, 403);
  for (const patch of [{ title: "私密" }, { image: "/moon.png" }, { layerColors: { title: "url(test)" } },
    { layoutVariant: "unknown" }, { colors: ["#123456", "私密"] }]) {
    const directions = [{ ...exampleRecipe.directions[0], ...patch }];
    assert.equal((await offer({ ...exampleRecipe, directions })).status, 400);
  }
  assert.equal((await offer({ ...exampleRecipe, apiKey: "fixture" })).status, 400);
  assert.equal((await offer({ ...exampleRecipe, data: "a".repeat(17000) })).status, 413);
  assert.equal((await offer({ ...exampleRecipe, directions: [] })).status, 400);
  assert.deepEqual((await f.send("/shares", null, f.cookie)).data, []);
  const { data } = await offer(exampleRecipe);
  const now = Date.now;
  try {
    Date.now = () => data.expiresAt + 1;
    assert.equal((await f.send("/shares/" + data.id)).status, 404);
  } finally { Date.now = now; }
  assert.equal((await f.send("/shares/" + data.id)).status, 404);
  assert.equal((await f.get()).available, f.cap.usage.available);
  assert.equal(f.calls.length, 0);
});

test("分享数量按会话限制，撤销立即释放名额", async (t) => {
  const f = await fixture(t, {});
  const { cookie } = await f.send("/shares");
  const publish = () => f.send("/shares", exampleRecipe, cookie);
  const first = await publish();
  assert.equal(first.status, 201);
  for (let i = 1; i < 30; i++) assert.equal((await publish()).status, 201);
  assert.equal((await publish()).status, 429);
  const visitor = await f.send("/shares");
  assert.equal((await f.send("/shares", exampleRecipe, visitor.cookie)).status, 201);
  assert.equal((await f.send("/shares/" + first.data.id + "/revoke", {}, cookie)).status, 200);
  assert.equal((await publish()).status, 201);
  assert.equal((await f.send("/shares", null, cookie)).data.length, 30);
  assert.equal(f.calls.length, 0);
});

test("OpenRouter 与国内直连并存时按档位自动分层路由并互为备用", () => {
  const mixed = {
    ALTERA_PLATFORM_ENABLED: "1",
    OPENROUTER_API_KEY: "or-test-only",
    OPENAI_API_KEY: "oa-test-only",
    ARK_API_KEY: "ark-test-only",
    SILICONFLOW_API_KEY: "sf-test-only",
    DASHSCOPE_API_KEY: "dash-test-only",
    ALTERA_OR_PLAN_HIGH: "anthropic/claude-sonnet-4",
  };
  const { catalog: c } = buildCatalog(mixed);
  // 快速档：国内直连优先（低成本）
  assert.equal(c.fast.plan.provider, "阿里云百炼");
  assert.equal(c.fast.plan.model, "qwen-flash");
  assert.match(c.fast.plan.backup, /火山方舟/);
  // 均衡档：规划走 OpenRouter，生图走火山方舟即梦，均有备用
  assert.equal(c.balanced.plan.provider, "OpenRouter");
  assert.equal(c.balanced.plan.model, "google/gemini-2.5-flash");
  assert.match(c.balanced.plan.backup, /火山方舟/);
  assert.equal(c.balanced.generate.provider, "火山方舟");
  assert.match(c.balanced.generate.model, /seedream/);
  assert.match(c.balanced.generate.backup, /硅基流动/);
  // 高质量档（Pro）：规划走 OpenRouter 覆盖模型，生图走 OpenAI gpt-image-1
  assert.equal(c.high.plan.provider, "OpenRouter");
  assert.equal(c.high.plan.model, "anthropic/claude-sonnet-4");
  assert.equal(c.high.plan.units, 3);
  assert.equal(c.high.generate.provider, "OpenAI");
  assert.equal(c.high.generate.model, "gpt-image-1");
  assert.equal(c.high.generate.units, 10);
  assert.match(c.high.generate.backup, /火山方舟/);
  assert.doesNotMatch(JSON.stringify(c), /test-only/);
});

test("OpenAI 与 OpenRouter 协议适配：自动转换生图尺寸参数并附带标识头", async (t) => {
  const env = {
    ALTERA_PLATFORM_ENABLED: "1",
    OPENROUTER_API_KEY: "or-test-only",
    OPENAI_API_KEY: "oa-test-only",
  };
  const f = await fixture(t, env, (i, opts) => {
    if (opts.body && String(opts.body).includes("gpt-image-1")) {
      return Response.json({ data: [{ b64_json: img }] });
    }
    return ok();
  });
  // OpenRouter 规划请求附带 X-Title
  const planRes = await f.post(f.job("plan", body, "balanced"));
  assert.equal(planRes.status, 200);
  assert.equal(f.calls[0].url, "https://openrouter.ai/api/v1/chat/completions");
  assert.equal(f.calls[0].headers["X-Title"], "Altera Studio");

  // OpenAI 生图请求将 image_size 映射为 size 且去掉 negative_prompt
  const genRes = await f.post(
    f.job("generate", { prompts: ["极简科技图标"], image_size: "768x1024" }, "high"),
  );
  assert.equal(genRes.status, 200);
  assert.equal(f.calls[1].url, "https://api.openai.com/v1/images/generations");
  const genBody = JSON.parse(f.calls[1].body);
  assert.equal(genBody.model, "gpt-image-1");
  assert.equal(genBody.size, "1024x1536");
  assert.equal(genBody.image_size, undefined);
  assert.equal(genBody.negative_prompt, undefined);
});

test("单 OPENROUTER_API_KEY 自动路由三档生图模型（Gemini / FLUX / GPT Image）并支持情绪板多图", async (t) => {
  const env = {
    ALTERA_PLATFORM_ENABLED: "1",
    OPENROUTER_API_KEY: "or-single-key",
  };
  const { catalog } = buildCatalog(env);
  assert.equal(catalog.high.plan.model, "openai/gpt-6.3-astra");
  assert.equal(catalog.high.vision.model, "openai/gpt-6.3-astra");
  assert.equal(catalog.fast.edit.model, "google/gemini-2.5-flash-image");
  assert.equal(catalog.balanced.edit.model, "black-forest-labs/flux.2-pro");
  assert.equal(catalog.high.edit.model, "openai/gpt-5-image");

  const outImg =
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
  const f = await fixture(t, env, () =>
    Response.json({
      choices: [
        {
          message: {
            role: "assistant",
            images: [{ image_url: { url: `data:image/png;base64,${outImg}` } }],
          },
        },
      ],
    }),
  );
  const editRes = await f.post(
    f.job(
      "edit",
      {
        image: `data:image/png;base64,${img}`,
        styleImages: [`data:image/png;base64,${img}`],
        prompts: ["参考情绪版的页面结构，修改参考页面的风格"],
        image_size: "768x1024",
      },
      "high",
    ),
  );
  assert.equal(editRes.status, 200);
  assert.equal(f.calls[0].url, "https://openrouter.ai/api/v1/chat/completions");
  const reqBody = JSON.parse(f.calls[0].body);
  assert.equal(reqBody.model, "openai/gpt-5-image");
  assert.deepEqual(reqBody.modalities, ["image", "text"]);
  assert.deepEqual(reqBody.image_config, { aspect_ratio: "3:4" });
  const content = reqBody.messages[0].content;
  assert.equal(content.filter((c) => c.type === "image_url").length, 2);
});

test("服务端 validatedContent 自动兼容超长字段、null 缺省、中文版式别名、多余方向与脏 JSON", async (t) => {
  const quirkyContent = `<think>先想一下</think>
好的，以下是为你生成的 3 套方案：
[
  {
    "concept": "${"超长概念描述".repeat(50)}",
    "rationale": "突出树景氛围",
    "layout": "大图沉浸",
    "title": "森境漫游",
    "sub": null,
    "badge": null
  },
  {
    "concept": "左右分栏",
    "rationale": "信息清晰",
    "layout": "SPLIT",
    "title": "分栏海报",
    "cta": null,
    "idea": "树影",
  },
  {
    "concept": "多出来的一版",
    "rationale": "会被截断保留前 2 个",
    "layout": "grid",
    "title": "第三版"
  }
]`;
  const f = await fixture(t, both, () =>
    Response.json({
      choices: [{ message: { content: quirkyContent } }],
    }),
  );
  const res = await f.post(f.job("plan", body, "balanced"));
  assert.equal(res.status, 200);
  const parsed = JSON.parse(res.data.items[0].choices[0].message.content);
  assert.equal(parsed.directions.length, 2);
  assert.equal(parsed.directions[0].layout, "hero");
  assert.equal(parsed.directions[0].concept.length, 240);
  assert.equal(parsed.directions[0].sub, "");
  assert.equal(parsed.directions[0].cta, "");
  assert.equal(parsed.directions[1].layout, "split");
});

test("POST /api/v1/intent 语义路由零扣点返回 visual/poster 与 scope，上游异常时平滑回退", async (t) => {
  const { isAmbiguousIntent } = await import("../src/core/imageTask.ts");
  assert.equal(isAmbiguousIntent("让她看起来不那么孤单，有点春天的氛围"), true);
  assert.equal(isAmbiguousIntent("在画面中增加一棵树"), false);
  assert.equal(isAmbiguousIntent("做一张音乐节海报"), false);

  let failUpstream = false;
  const f = await fixture(t, both, () => {
    if (failUpstream) return new Response("error", { status: 500 });
    return Response.json({
      choices: [{ message: { content: '{"mode":"visual","scope":"background"}' } }],
    });
  });
  const before = (await f.get()).available;
  const res = await f.send(
    "/intent",
    { text: "让她看起来不那么孤单，有点春天的氛围", hasImage: true },
    f.cookie,
  );
  assert.equal(res.status, 200);
  assert.equal(res.data.mode, "visual");
  assert.equal(res.data.scope, "background");
  assert.equal((await f.get()).available, before);

  failUpstream = true;
  const fallbackRes = await f.send(
    "/intent",
    { text: "整体更有质感一点", hasImage: true },
    f.cookie,
  );
  assert.equal(fallbackRes.status, 200);
  assert.equal(fallbackRes.data.fallback, true);
});

test("主模型 404/限额暂停/401/503 自动切换备用模型，全部失败时返回清晰诊断且不泄露原始上游信息", async (t) => {
  // 1) 404 模型下线自动切备用成功
  const f404 = await fixture(t, both, (i) =>
    i === 1
      ? new Response(
          JSON.stringify({
            error: { code: "InvalidEndpointOrModel.NotFound", message: "secret-internal-404" },
          }),
          { status: 404 },
        )
      : ok(),
  );
  const r404 = await f404.post(f404.job());
  assert.equal(r404.status, 200);
  assert.equal(r404.data.backup, true);
  assert.equal(f404.calls.length, 2);

  // 2) 无备用模型时返回清晰中文诊断，且绝不泄露上游原始文本
  const singleEnv = {
    ALTERA_PLATFORM_ENABLED: "1",
    ARK_API_KEY: "ark-test-only",
  };
  const fQuota = await fixture(t, singleEnv, () =>
    new Response(
      JSON.stringify({
        error: { code: "SetLimitExceeded", message: "secret-internal-quota-detail" },
      }),
      { status: 429 },
    ),
  );
  const rQuota = await fQuota.post(fQuota.job());
  assert.equal(rQuota.status, 502);
  assert.match(rQuota.data.error, /额度已用完|限额保护/);
  assert.doesNotMatch(rQuota.data.error, /secret-internal-quota-detail/);

  const fNotFound = await fixture(t, singleEnv, () =>
    new Response(
      JSON.stringify({
        error: { code: "InvalidEndpointOrModel.NotFound", message: "secret-internal-notfound" },
      }),
      { status: 404 },
    ),
  );
  const rNotFound = await fNotFound.post(fNotFound.job());
  assert.equal(rNotFound.status, 502);
  assert.match(rNotFound.data.error, /未开通或版本已下线/);
  assert.match(rNotFound.data.error, /npm run doctor/);
  assert.doesNotMatch(rNotFound.data.error, /secret-internal-notfound/);

  const fAuth = await fixture(t, singleEnv, () =>
    new Response(
      JSON.stringify({
        error: { code: "AuthenticationError", message: "secret-internal-auth" },
      }),
      { status: 401 },
    ),
  );
  const rAuth = await fAuth.post(fAuth.job());
  assert.equal(rAuth.status, 502);
  assert.match(rAuth.data.error, /密钥无效或无权访问/);
  assert.doesNotMatch(rAuth.data.error, /secret-internal-auth/);
});

test("统一 AI 网关模式（New API / LiteLLM）优先路由虚拟模型别名，支持双保险直连备用与意图保序", async (t) => {
  const { preferCandidateForIntent, normalizeGatewayUrl } = await import("../server/catalog.ts");
  assert.equal(normalizeGatewayUrl("http://127.0.0.1:3000/v1/"), "http://127.0.0.1:3000/v1");
  assert.equal(normalizeGatewayUrl("http://user:pass@127.0.0.1:3000/v1"), undefined);
  assert.equal(normalizeGatewayUrl("ftp://127.0.0.1:3000/v1"), undefined);

  const gwEnv = {
    ALTERA_PLATFORM_ENABLED: "1",
    ALTERA_GATEWAY_URL: "http://127.0.0.1:3000/v1/",
    ALTERA_GATEWAY_KEY: "sk-gateway-secret",
    ALTERA_GATEWAY_NAME: "New API 网关",
    ALTERA_GATEWAY_EDIT_HIGH: "-",
    ARK_API_KEY: "ark-backup-secret",
  };
  const { catalog, plans } = buildCatalog(gwEnv);
  assert.equal(catalog.balanced.plan.provider, "New API 网关");
  assert.equal(catalog.balanced.plan.model, "altera-plan-balanced");
  assert.match(catalog.balanced.plan.backup, /^火山方舟 \//);
  assert.equal(catalog.balanced.edit.provider, "New API 网关");
  assert.equal(catalog.balanced.edit.model, "altera-edit-balanced");
  assert.equal(catalog.high.edit.provider, "火山方舟");

  // 意图路由不得绕过统一网关
  const editPlan = plans.get(catalog.balanced.edit.version);
  const routed = preferCandidateForIntent(editPlan, "balanced", "page_style");
  assert.equal(routed.primary.provider, "New API 网关");
  assert.equal(routed.backup.provider, "火山方舟");

  // 实际请求走网关，网关 503 时自动切换直连备用
  const f = await fixture(t, gwEnv, (i) =>
    i === 1 ? new Response("gateway restarting", { status: 503 }) : ok(),
  );
  const res = await f.post(f.job("plan", body, "balanced"));
  assert.equal(res.status, 200);
  assert.equal(f.calls.length, 2);
  assert.equal(f.calls[0].url, "http://127.0.0.1:3000/v1/chat/completions");
  assert.equal(f.calls[0].headers.Authorization, "Bearer sk-gateway-secret");
  assert.equal(JSON.parse(f.calls[0].body).model, "altera-plan-balanced");
  assert.equal(f.calls[1].url, "https://ark.cn-beijing.volces.com/api/v3/chat/completions");
  assert.equal(res.data.backup, true);
});

test("高并发疯狂发散：支持最高 12 个方向动态扩容 max_tokens，生图按 3 并发池排队防限流", async (t) => {
  let inFlight = 0;
  let maxInFlight = 0;
  const f = await fixture(t, { ...both, ALTERA_DAILY_GUEST_UNITS: "200" }, async (_i, options) => {
    const reqBody = JSON.parse(options.body);
    if (reqBody.messages) {
      assert.ok(reqBody.max_tokens > 900, "多方向规划应动态扩容 max_tokens");
      const many = Array.from({ length: 6 }, (_, idx) => ({
        concept: "方向" + idx,
        rationale: "差异理由" + idx,
        layout: ["hero", "ticket", "split", "grid"][idx % 4],
        title: "活动",
        sub: "",
        cta: "",
        badge: "",
        idea: "春日",
      }));
      return Response.json({
        choices: [{ message: { content: JSON.stringify({ directions: many }) } }],
      });
    }
    inFlight++;
    maxInFlight = Math.max(maxInFlight, inFlight);
    await new Promise((r) => setTimeout(r, 15));
    inFlight--;
    const idx = Number(reqBody.prompt.replace(/\D/g, "")) || 0;
    return Response.json({ data: [{ url: `https://cdn.example.com/img-${idx}.png` }] });
  });

  const planRes = await f.post(f.job("plan", { ...body, directionCount: 6 }, "balanced"));
  assert.equal(planRes.status, 200);

  const imgRes = await f.post(
    f.job(
      "generate",
      { prompts: ["dir 1", "dir 2", "dir 3", "dir 4", "dir 5", "dir 6", "dir 7", "dir 8"] },
      "balanced",
    ),
  );
  assert.equal(imgRes.status, 200);
  assert.equal(imgRes.data.items.length, 8);
  assert.ok(maxInFlight <= 3, `生图并发池应限制 <= 3，实测 ${maxInFlight}`);
});

test("平台配色仅提交结构化颜色与要求，保留用户锁定色", async (t) => {
  const { generatePaletteWithAi } = await import("../src/core/aiClient.ts");
  const f = await fixture(t, both, () => Response.json({
    choices: [{ message: { content: JSON.stringify({
      name: "海岸", colors: ["#334455", "#778899", "#AABBCC"], lockColor: "#AABBCC",
    }) } }],
  }));
  const cfg = effectiveConfig("smart", "balanced", {}, f.cap);
  const direct = globalThis.fetch;
  const submitted = [];
  t.mock.method(globalThis, "fetch", (path, init) => {
    assert.equal(path, "/api/v1/explorations");
    submitted.push(JSON.parse(init.body));
    return direct(f.origin + path, {
      ...init, headers: { ...init.headers, origin: f.origin, cookie: f.cookie },
    });
  });
  const result = await generatePaletteWithAi(cfg, {
    prompt: "海边", colors: ["#112233", "#443322", "#110011"], lockedColors: ["#112233"],
  });
  assert.deepEqual(result.data?.colors, ["#112233", "#778899", "#AABBCC"], result.error);
  assert.equal(submitted.length, 1);
  assert.equal(submitted[0].task, "plan");
  assert.equal(submitted[0].body.operation, "palette");
  assert.doesNotMatch(JSON.stringify(submitted), /messages|apiKey|baseUrl|test-only/);
  assert.equal(f.calls.length, 1);
});

test("多图编辑不会在主备切换时丢掉风格图，单图平台预留前拒绝多图", async (t) => {
  const body = { image: png, styleImages: [png], prompts: ["keep the subject"], intent: "page_style" };
  const single = await fixture(t, both);
  assert.equal((await single.post(single.job("edit", body, "balanced"))).status, 409);
  assert.equal(single.calls.length, 0);
  assert.equal((await single.get()).available, 40);
  const multi = await fixture(t, { ...both, ARK_API_KEY: "test-only" },
    () => new Response(null, { status: 429 }));
  await multi.post(multi.job("edit", body, "balanced"));
  assert.equal(multi.calls.length, 1);
  assert.deepEqual(JSON.parse(multi.calls[0].body).image, [png, png]);
});

test("图片结算按实际字节去重，原样 JPEG 不扣费，同型号方舟默认同价", async (t) => {
  const { readFileSync } = await import("node:fs");
  const jpeg = readFileSync("public-assets/website/previews/poppy.jpg").toString("base64");
  const env = {
    ALTERA_PLATFORM_ENABLED: "1", ARK_API_KEY: "fixture",
    ALTERA_ARK_EDIT: "doubao-seedream-4-0-20260415",
    ALTERA_ARK_GENERATE: "doubao-seedream-4-0-20260415",
  };
  const f = await fixture(t, env, (i) => Response.json({
    data: [{ b64_json: i <= 3 ? jpeg.replace(/=+$/, "") : img }],
  }));
  for (const task of ["edit", "generate"]) {
    assert.equal(f.cap.catalog.high[task].units, 5);
    assert.equal(f.cap.catalog.balanced[task].units, 5);
  }
  const source = "data:image/jpeg;base64," + jpeg;
  const before = (await f.get()).available;
  for (const quality of ["balanced", "high"]) {
    const job = f.job("edit", { prompts: ["换背景"], image: source }, quality);
    assert.equal((await f.post(job)).status, 502);
    const status = await f.get("/explorations/" + job.requestId);
    assert.equal(status.status, "failed");
    assert.equal(status.units, 0);
  }
  assert.equal((await f.get()).available, before);
  const batch = f.job("edit", { prompts: ["蓝", "白", "红"], image: source });
  const result = await f.post(batch);
  assert.equal(result.status, 200);
  assert.equal(result.data.items.filter((item) => item.data).length, 1);
  assert.equal((await f.get("/explorations/" + batch.requestId)).status, "partial");
  assert.equal((await f.get()).available, before - 5);
  // The same different-aspect PNG is not usable for a strict original-frame edit.
  const strict = f.job("edit", { prompts: ["保留比例"], image: source, preserveAspect: true });
  assert.equal((await f.post(strict)).status, 502);
  assert.equal((await f.get()).available, before - 5);
  assert.equal(JSON.parse(f.calls.at(-1).body).preserveAspect, undefined);
});

test("AI 工作流规划按文本任务计费，拒绝客户端提示和越权操作，错误分工不结算", async t => {
  const body = { operation: "workflow", text: "为这款香水做一组产品图", imageCount: 1, main: 1, count: 3, limit: 4 };
  const plan = { mode: "visual", count: 3, ratio: null, axis: "style", divergence: "balanced",
    protectProduct: true, slots: [{ role: "main", dimensions: [] }] };
  const responses = [plan, {...plan, count: 5}, {...plan, slots: []}, {...plan, execute: true}, {clarify: "main"}];
  const f = await fixture(t, both, i =>
    Response.json({ choices: [{ message: { content: JSON.stringify(responses[i-1]) } }] }));
  for (const request of [f.job("plan",{...body, messages:legacyMessages}), f.job("vision",body),
    f.job("plan",{...body,imageCount:5}),f.job("plan",{...body,main:2})])
    assert.equal((await f.post(request)).status,400);
  assert.equal(f.calls.length,0);
  const valid = await f.post(f.job("plan",body));
  assert.equal(valid.status,200,JSON.stringify(valid.data));
  const payload = JSON.parse(f.calls[0].body);
  assert.match(payload.messages[0].content,/工作流规划/);
  assert.ok(payload.max_tokens >= 1200);
  for (let i=0;i<3;i++) assert.equal((await f.post(f.job("plan",body))).status,502);
  const clarify = await f.post(f.job("plan",body));
  assert.equal(clarify.status,422);
  assert.match(clarify.data.error,/哪张是主图/);
  assert.equal(f.calls.length,5);
  assert.equal((await f.get()).available,39);
});

test("读图工作流 · 校验缩略图、任务和分工，单次视觉报价，追问与无效结果不扣积分", async t => {
  const {readFileSync} = await import("node:fs");
  const jpeg = name => "data:image/jpeg;base64," + readFileSync("public-assets/website/previews/" + name + ".jpg").toString("base64");
  const images = [jpeg("alps"),jpeg("poppy")];
  const input = {operation:"workflow",text:"分析这些图片，做一组产品图",imageCount:2,images,main:2,count:3,limit:4};
  const main = {role:"main",dimensions:[]};
  const ref = {role:"traits",dimensions:["lighting"],observed:{lighting:"左侧柔光"}};
  const result = {mode:"visual",count:3,ratio:null,axis:"style",divergence:"balanced",protectProduct:true,slots:[ref,main]};
  const replies = [result, {clarify:"roles"}, {...result,slots:[main,ref]}];
  const f = await fixture(t,both,i => Response.json({choices:[{message:{content:JSON.stringify({workflow:replies[i-1]})}}]}));
  for (const request of [
    f.job("plan",input),f.job("vision",{...input,images:[]}),f.job("vision",{...input,images:images.slice(1)}),
    f.job("vision",{...input,images:[images[0],jpeg("street-poster")]}),
    f.job("vision",{...input,images:[images[0],"https://example.invalid/image.jpg"]}),
    f.job("vision",{...input,messages:legacyMessages}),
  ]) assert.equal((await f.post(request)).status,400);
  assert.equal(f.calls.length,0);
  const valid = await f.post(f.job("vision",input));
  assert.equal(valid.status,200,JSON.stringify(valid.data).slice(0,200));
  const request = JSON.parse(f.calls[0].body);
  assert.equal(request.model,f.cap.catalog.balanced.vision.model);
  assert.ok(request.max_tokens >= 2000);
  const parts = request.messages[1].content;
  assert.deepEqual(parts.filter(c => c.type === "image_url").map(c => c.image_url.url),images);
  assert.deepEqual(parts.slice(1).filter(c => c.type === "text").map(c => c.text),["图 1","图 2"]);
  assert.doesNotMatch(parts[0].text,/base64/);
  assert.doesNotMatch(JSON.stringify(valid.data),/base64/);
  assert.equal((await f.post(f.job("vision",input))).status,422);
  assert.equal((await f.post(f.job("vision",input))).status,502);
  assert.equal((await f.get()).available,40-f.cap.catalog.balanced.vision.units);
});

test("指定画风 · 多图批次仅向每个方向发送属于它的参考图，越界在扣费前拦截", async t => {
  const f = await fixture(t, { ...both, ARK_API_KEY: "test-only" },
    () => Response.json({data:[{b64_json:img}]}));
  const a = "data:image/png;base64,YWJj";
  const b = "data:image/png;base64,YWJk";
  const payload = {image:png, styleImages:[a,b], prompts:["3D","flat","sticker"]};
  assert.equal((await f.post(f.job("edit",{...payload,styleTargets:[0,3]}))).status,400);
  assert.equal(f.calls.length,0);
  await f.post(f.job("edit",{...payload,styleTargets:[0,2]}));
  const images = new Map(f.calls.map(call => {
    const {prompt,image}=JSON.parse(call.body);
    return [prompt,image];
  }));
  assert.deepEqual(images.get("3D"),[png,a]);
  assert.equal(images.get("flat"),png);
  assert.deepEqual(images.get("sticker"),[png,b]);
});

test("模型编排 · 结算前拒绝非法步骤，追问不扣积分，串联方案只计一次",async t => {
  const input = {operation:"workflow",text:"春日品牌包装",imageCount:0,limit:3};
  const plan = {mode:"visual",count:2,ratio:null,axis:"concept",divergence:"balanced",protectProduct:false,slots:[]};
  const responses = [
    {...plan,steps:[{kind:"edit",from:1}]}, {clarify:"goal"},
    {...plan,steps:[{kind:"edit",from:0},{kind:"mockup",from:1,scene:"coffee_cup"}]},
  ];
  const f = await fixture(t,both,i=>Response.json({choices:[{message:{content:JSON.stringify(responses[i-1])}}]}));
  assert.equal((await f.post(f.job("plan",input))).status,502);
  assert.equal((await f.post(f.job("plan",input))).status,422);
  assert.equal((await f.get()).available,40);
  assert.equal((await f.post(f.job("plan",input))).status,200);
  assert.equal((await f.get()).available,39);
});
