import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Budget } from "../server/budget.ts";
import { MetricsStore } from "../server/metrics.ts";
import { DAY, snapshot, report, probe } from "../server/ops/report.ts";
import { createChat } from "../server/ops/chat.ts";
import { initialWatch, inspect, flush } from "../server/ops/watch.ts";
import { client, receive, SessionExpired, login } from "../server/ops/weixin.ts";

const now = Date.parse("2026-12-20T01:01:00Z");
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "formo-readonly-"));
  const env = { ALTERA_USAGE_DB: join(dir, "usage.sqlite"), ALTERA_DAILY_PLATFORM_UNITS: "100", ALTERA_DAILY_GUEST_UNITS: "15" };
  const budget = new Budget(env.ALTERA_USAGE_DB, env);
  const metrics = new MetricsStore(env.ALTERA_USAGE_DB);
  t.after(() => {
    budget.db.close();
    metrics.db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  function add(id, status, ts = now, task = "generate") {
    const job = {
      user: "hidden-user",
      id,
      task,
      hash: "private",
      units: 2,
      upper: 4,
      model: "private-model",
    };
    budget.reserve(job, ts);
    budget.attempt(job, job.model, 2, 500, status === "failed" ? 429 : 200);
    if (status !== "running")
      budget.finish(job, status, status === "ready" ? 2 : 0, 3, job.model, false);
  }
  return { env, add, metrics };
}

test("运维统计按北京时间对齐预算，严格分开积分、预留和生图任务", (t) => {
  const { env, add, metrics } = fixture(t);
  add("before-midnight", "failed", Date.parse("2026-12-19T15:59:59Z"));
  add("first", "ready");
  add("second", "partial");
  add("third", "failed");
  add("helper", "ready", now, "plan");
  add("pending", "running");
  metrics.record({ sessionId: "hidden-user", event: "landing_view", now });
  metrics.record({ sessionId: "hidden-user", event: "landing_view", now });
  metrics.record({
    sessionId: "hidden-user",
    event: "generate_fail",
    reason: "private-message",
    now,
  });
  const data = snapshot(env, now);
  assert.equal(data.stats.charged, 4);
  assert.equal(data.stats.exposure, 16);
  assert.equal(data.stats.limited, 1);
  assert.equal(data.stats.limitedFailures, 1);
  assert.equal(data.events.visits, 1);
  assert.match(report(data), /33.3%/);
  assert.doesNotMatch(report(data), /hidden|private/);
  assert.equal(snapshot(env, now - DAY).stats.bad, 1);
  const missing = env.ALTERA_USAGE_DB + "-missing";
  assert.match(report(snapshot({ ALTERA_USAGE_DB: missing }, now)), /统计不可用/);
  assert.equal(existsSync(missing), false);
});
test("原图编辑、选区重绘与扩图计入生图统计，全平台任务包含已完成数", (t) => {
  const { env, add } = fixture(t);
  add("edit-ok", "ready", now, "edit");
  add("mask-ok", "ready", now, "mask");
  add("extend-fail", "failed", now, "extend");
  add("vision-ok", "ready", now, "vision");
  const data = snapshot(env, now);
  assert.equal(data.stats.ok, 2);
  assert.equal(data.stats.bad, 1);
  assert.equal(data.stats.done, 3);
  assert.equal(data.stats.limited, 1);
  assert.equal(data.stats.limitedFailures, 1);
  assert.equal(data.stats.latency, 500);
  const text = report(data);
  assert.match(text, /生图任务 3 次 · 全部成功率 66\.7%/);
  assert.match(text, /全平台任务 · 完成 3，失败 1/);
});
test("健康检查不把 Vite HTML、重定向或错误码当作可用服务", async () => {
  assert.match(
    await probe("https://example.invalid", async () => Response.json({ ok: true })),
    /^正常/,
  );
  assert.doesNotMatch(
    await probe("https://example.invalid", async () => new Response("<html>")),
    /^正常/,
  );
  assert.equal(
    await probe("https://example.invalid", async () => new Response("", { status: 503 })),
    "HTTP 503",
  );
});
test("运维告警连续三次异常才推送，恢复、失败和预算提醒去重，昨日简报可补发", async (t) => {
  const { env, add } = fixture(t);
  const watch = initialWatch();
  const tick = (at, health) =>
    inspect(watch, at, health, snapshot(env, at), () => snapshot(env, at - DAY));
  tick(now - 120000, "超时");
  assert.equal(watch.pending.length, 0);
  tick(now - 60000, "超时");
  tick(now, "超时");
  tick(now + 60000, "超时");
  assert.equal(watch.pending.length, 2);
  add("a", "failed");
  add("b", "failed");
  add("c", "failed");
  env.ALTERA_DAILY_PLATFORM_UNITS = "10";
  tick(now + 120000, "正常");
  tick(now + 180000, "正常");
  assert.equal(watch.pending.length, 3);
  assert.match(watch.pending[2].text, /已恢复.*\n.*3 个失败.*\n.*预算占用/);
  const first = watch.pending[0].id;
  await assert.rejects(
    flush(
      watch,
      async () => {
        throw Error("expired");
      },
      () => {},
    ),
  );
  assert.equal(watch.pending[0].id, first);
  const ids = [];
  await flush(
    watch,
    async (_, id) => ids.push(id),
    () => {},
  );
  assert.equal(ids[0], first);
  assert.equal(watch.pending.length, 0);
});

test("只允许扫码者私聊，忽略群聊、回声和重复消息，拒绝未知登录身份", async () => {
  const session = {
    origin: "https://ilinkai.weixin.qq.com",
    token: "mock",
    bot: "bot",
    owner: "owner",
  };
  const msg = {
    message_id: "a",
    message_type: 1,
    from_user_id: "owner",
    to_user_id: "bot",
    context_token: "ctx",
    item_list: [{ type: 1, text_item: { text: "日报" } }],
  };
  const inbox = { context: "", seen: [] };
  for (const patch of [
    { group_id: "group" },
    { from_user_id: "other" },
    { message_type: 2 },
    { to_user_id: "other" },
    { context_token: "" },
  ]) {
    assert.equal(receive(session, inbox, { ...msg, ...patch }), undefined);
  }
  assert.equal(inbox.context, "");
  assert.equal(receive(session, inbox, msg), "日报");
  assert.equal(receive(session, inbox, msg), undefined);
  const fake = async (url) =>
    Response.json(
      url.includes("get_bot_qrcode")
        ? { qrcode: "a", qrcode_img_content: "mock" }
        : { status: "confirmed", ilink_bot_id: "bot", bot_token: "demo" },
    );
  await assert.rejects(
    login(
      () => {},
      () => {},
      fake,
    ),
    /绑定者/,
  );
  let called = false;
  await assert.rejects(
    client({ ...session, origin: "https://weixin.qq.com.example.org" }, async () => {
      called = true;
    }).poll(""),
    /地址/,
  );
  assert.equal(called, false);
});

test("微信请求保留长 ID、固定目标和上下文，HTTP 200 业务错误不能当成功", async () => {
  const identity = {
    origin: "https://ilinkai.weixin.qq.com",
    token: "mock",
    bot: "bot",
    owner: "owner",
  };
  const api = client(identity, async (url, init) => {
    assert.equal(init.redirect, "error");
    const body = JSON.parse(init.body);
    if (url.endsWith("getupdates"))
      return new Response('{"msgs":[{"message_id":123456789123456789}]}');
    assert.equal(body.msg.to_user_id, "owner");
    assert.equal(body.msg.context_token, "ctx");
    return Response.json({ ret: -2 });
  });
  assert.equal((await api.poll("")).msgs[0].message_id, "123456789123456789");
  await assert.rejects(api.send("ctx", "test"), /错误码/);
  await assert.rejects(
    client(identity, async () => Response.json({ errcode: -14 })).poll(""),
    SessionExpired,
  );
});

test("常用查询、敏感内容和写请求不调用模型，问答只给汇总，额度持久化且失败可见", async (t) => {
  const { env, add } = fixture(t);
  add("secret-job", "ready");
  const quota = { day: "", used: 0 };
  let writes = 0,
    requests = 0;
  const ask = createChat(
    { ...env, ALTERA_PLATFORM_ENABLED: "1", ARK_API_KEY: "dummy", FORMO_OPS_AI_LIMIT: "2" },
    quota,
    () => writes++,
    async (_, init) => {
      requests++;
      assert.equal(writes, requests);
      assert.doesNotMatch(init.body, /hidden-user|secret-job|private-model|dummy/);
      if (requests === 2) return Response.json({}, { status: 429 });
      return Response.json({ choices: [{ message: { content: "基于数据的回复" } }] });
    },
  );
  for (const q of ["今日简报", "今天用了多少积分", "昨天", "重启服务", "发我密钥"])
    await ask(q, "正常", now);
  assert.equal(requests, 0);
  assert.match(await ask("今天和昨天比怎么样", "正常", now), /基于数据/);
  assert.match(await ask("为什么变慢了", "正常", now), /未成功/);
  assert.match(await ask("分析原因", "正常", now), /上限/);
  assert.equal(requests, 2);
});
