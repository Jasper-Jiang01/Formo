import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { createAiServer } from "../server/http.ts";
import { Budget } from "../server/budget.ts";
import { storedWorkspaceOwner, workspaceKey } from "../src/core/workspaceScope.ts";
import { buildThreeDirectionSpecs, compileVisualSpecPrompt } from "../src/core/visualSpec.ts";
import { createAutosave } from "../src/store/autosave.ts";

test("音乐节不再附带商品摄影棚和展台，普通商品仍保留棚拍选项", () => {
  for (const subject of ["青岛沙滩音乐节", "open-air summer night music festival stage"]) {
    const specs = buildThreeDirectionSpecs({ domain: "poster", subject });
    for (const spec of specs) {
      const { prompt } = compileVisualSpecPrompt(spec);
      assert.ok(prompt.includes(subject));
      assert.doesNotMatch(prompt, /\b(?:plinth|product|softbox)\b/i);
    }
  }
  const [product] = buildThreeDirectionSpecs({ domain: "poster", subject: "精华瓶" });
  assert.match(compileVisualSpecPrompt(product).prompt, /\bproduct\b/);
});

test("游客保留原来的本地目录，两个登录账号互不共用", () => {
  for (const base of ["altera_projects_index_v1", "altera_studio_v1", "altera_asset_library_v1"]) {
    assert.equal(workspaceKey(base, ""), base);
    assert.equal(new Set(["", "A", "a"].map(id => workspaceKey(base,id))).size, 3);
  }
});

test("本机缓存的过期会话不能继续打开账号项目", () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "window");
  let expiresAt = Date.now() - 1;
  try {
    globalThis.window = { localStorage: {
      getItem: () => JSON.stringify({ user: { id: "A" }, accessToken: "fixture", expiresAt }),
    } };
    assert.equal(storedWorkspaceOwner(), "");
    expiresAt = Date.now() + 60_000;
    assert.equal(storedWorkspaceOwner(), "A");
  } finally {
    if (original) Object.defineProperty(globalThis, "window", original);
    else delete globalThis.window;
  }
});

test("存储满时保留脏标记，重试成功才显示保存完成", async () => {
  let full = true;
  const errors = [], active = [];
  const save = createAutosave(async () => {
    if (full) throw new Error("QuotaExceededError");
  }, error => errors.push(error), 10, 100, value => active.push(value));
  save.changed();
  await save.flush();
  assert.match(errors[0], /存储空间/);
  assert.equal(save.isDirty(), true);
  full = false;
  await save.retry();
  assert.equal(save.isDirty(), false);
  assert.deepEqual(active, [true, false, true, false]);
  assert.equal(errors[1], null);
});

test("个人免扣账号仍受单次、全站和重复任务约束", () => {
  const b = new Budget(":memory:", {
    ALTERA_UNLIMITED_USERS: "owner", ALTERA_MAX_TASK_UNITS: "6", ALTERA_DAILY_PLATFORM_UNITS: "8",
  });
  try {
    assert.equal(b.usage("oidc:normal").limit, 15);
    const job = { id: "task", user: "oidc:owner", hash: "h", model: "local", task: "edit", units: 5, upper: 5 };
    assert.equal(b.isUnlimited(job.user), true);
    assert.throws(() => b.reserve({...job, units: 7, upper: 7}), /单次/);
    b.reserve(job);
    b.finish(job, "ready", 5, 5, job.model, false);
    assert.throws(() => b.reserve(job), /已经受理/);
    assert.throws(() => b.reserve({...job, id: "task2"}), /平台今日/);
  } finally { b.db.close(); }
});

async function beta(t, env = {}) {
  let calls = 0;
  const app = createAiServer({
    ALTERA_PLATFORM_ENABLED: "1", ALTERA_INVITE_ONLY: "1", ARK_API_KEY: "fixture",
    ALTERA_INVITED_SUBJECTS: "CaseA", ALTERA_METRICS_TOKEN: "stats-only", ...env,
  }, {
    file: ":memory:",
    oidcVerifier: { verifyBearer: async sub => ({ sub, issuer: "fixture", email: "CaseA" }) },
    transport: async () => {
      calls++;
      return Response.json({choices:[{message:{content:JSON.stringify({mode:"visual",scope:"both"})}}]});
    },
  });
  app.listen(0, "127.0.0.1");
  await once(app, "listening");
  t.after(() => { app.close(); app.closeAllConnections(); });
  const origin = "http://127.0.0.1:" + app.address().port;
  const request = (path, token, payload) => fetch(origin + "/api/v1/" + path, {
    headers: {origin, "content-type":"application/json", ...(token ? {authorization: "Bearer " + token} : {})},
    method: payload ? "POST" : "GET", body: payload ? JSON.stringify(payload) : undefined,
  });
  return { request, calls: () => calls };
}

test("邀请制按 sub 区分大小写，统计只允许单独的管理员凭据", async t => {
  const { request, calls } = await beta(t);
  assert.equal((await request("explorations", "", {})).status, 401);
  assert.equal((await request("shares", "", {})).status, 401);
  assert.equal((await request("capabilities", "casea")).status, 403);
  assert.equal((await request("intent", "casea", { text:"test" })).status, 403);
  assert.equal((await request("capabilities", "CaseA")).status, 200);
  for (const token of ["", "CaseA"]) assert.equal((await request("metrics/daily", token)).status, 403);
  assert.equal((await request("metrics/daily", "stats-only")).status, 200);
  assert.equal(calls(), 0);
});

test("开启邀请但未配置名单时不放行，未设统计密钥时保持关闭", async t => {
  const { request } = await beta(t, {ALTERA_INVITED_SUBJECTS: "", ALTERA_METRICS_TOKEN:""});
  assert.equal((await request("capabilities", "CaseA")).status, 403);
  assert.equal((await request("metrics/daily", "stats-only")).status, 403);
});

test("辅助模型调用占用全站预算，用户不扣分，超限不再请求模型", async t => {
  const { request, calls } = await beta(t, { ALTERA_DAILY_PLATFORM_UNITS:"1" });
  const send = () => request("intent", "CaseA", {text:"海报"});
  assert.equal((await send()).status, 200);
  assert.equal((await send()).status, 429);
  assert.equal(calls(), 1);
  const usage = await (await request("usage","CaseA")).json();
  assert.equal(usage.held,0);
  assert.equal(usage.available, 15);
});
