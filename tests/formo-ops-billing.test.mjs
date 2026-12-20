import test from "node:test";
import assert from "node:assert/strict";
import { createBilling, recharge } from "../server/ops/billing.ts";
import { createChat } from "../server/ops/chat.ts";
import { initialWatch, inspectFunds, inspect } from "../server/ops/watch.ts";
import { morning } from "../server/ops/brief.ts";

const now = Date.parse("2026-12-20T01:05:00Z");
const keys = () => ({ ak: "test-access-id", sk: "test-secret" });
const row = (ExpenseDate, PayableAmount, ProductZh = "豆包图像创作模型") => ({
  ExpenseDate,
  PayableAmount,
  ProductZh,
  Currency: "CNY",
});
const ok = (Result) => Response.json({ Result });

test("微信查钱走签名只读接口，费用分项兼容退款，和付费对话隔离", async () => {
  const calls = [];
  const billing = createBilling(keys, async (url, init) => {
    calls.push([new URL(url), init]);
    if (init.method === "GET") return ok({ AvailableBalance: "20.00" });
    return ok({
      Total: 4,
      List: [
        row("2026-12-19", "0.60"),
        row("2026-12-20", "1.2100", "豆包图片生成大模型"),
        row("2026-12-20", "-0.01"),
        row("2026-12-19", "9.90", "火山方舟订阅套餐"),
      ],
    });
  });
  const quota = { day: "", used: 0 };
  const ask = createChat(
    { ALTERA_USAGE_DB: "/missing/db", ARK_API_KEY: "test", ALTERA_PLATFORM_ENABLED: "1" },
    quota,
    () => assert.fail(),
    async () => assert.fail(),
    billing,
  );
  assert.equal(await ask("充值入口", "正常", now), recharge);
  assert.equal(calls.length, 0);
  const res = await ask("今天花了多少钱，还剩多少？", "正常", now);
  assert.equal(calls.length, 2);
  for (const [url, init] of calls) {
    assert.equal(url.origin, "https://billing.volcengineapi.com");
    assert.equal(
      url.searchParams.get("Action"),
      init.method === "GET" ? "QueryBalanceAcct" : "ListBillDetail",
    );
    assert.equal(init.redirect, "error");
    assert.match(
      init.headers.authorization,
      /cn-beijing\/billing\/request.*Signature=[0-9a-f]{64}$/,
    );
    assert.doesNotMatch(JSON.stringify(init), /test-secret/);
  }
  for (const value of ["应付 ¥1.20", "¥11.70", "¥1.80", "¥9.90", "余额 ¥20.00", recharge])
    assert.ok(res.includes(value), res);
  assert.match(await ask("早报", "正常", now), /管家早报.*\n[^]*12-19 应付 ¥10.50/);
  assert.equal(quota.used, 0);
});
test("北京时间月初分别读昨日和本月，不把未出账当作零元", async () => {
  const billing = createBilling(keys, async (_, init) => {
    if (!init.body) return ok({ AvailableBalance: "20.01" });
    const { BillPeriod } = JSON.parse(init.body);
    return BillPeriod === "2026-12"
      ? ok({ Total: 1, List: [row("2026-12-31", "1.01")] })
      : ok({ Total: 0, List: [] });
  });
  const res = await billing.summary(Date.parse("2026-12-31T16:01:00Z"), true);
  assert.match(res, /12-31 应付 ¥1.01\n本月已出账应付 暂无记录/);
  assert.doesNotMatch(res, /充值|¥0.00/);
});
test("分页汇总保留精度，缺页时停止报数，余额查询不受账单权限影响", async () => {
  let partial = false;
  const billing = createBilling(keys, async (_, init) => {
    if (!init.body) return ok({ AvailableBalance: "-0.40" });
    const { Offset } = JSON.parse(init.body);
    return ok({
      Total: 301,
      List: Array(Offset ? (partial ? 0 : 1) : 300).fill(row("2026-12-20", "0.005")),
    });
  });
  assert.match(await billing.summary(now), /¥1.51/);
  partial = true;
  assert.match(await billing.summary(now), /应付 查询失败[^]*余额 -¥0.40/);
  const denied = createBilling(keys, async () =>
    Response.json({
      ResponseMetadata: { Error: { Message: "private" } },
      Result: { AvailableBalance: "0" },
    }),
  );
  assert.equal(await denied.check(), null);
  assert.doesNotMatch(await denied.summary(now), /private|¥/);
  assert.match(await createBilling(() => undefined).summary(now), /尚未授权/);
});
test("余额到 20 元只通知一次，失败不误报恢复，充值后能再次提醒", async () => {
  const w = initialWatch();
  for (const AvailableBalance of ["20", "20", "19.9", null, "26", "20.01", "0"]) {
    const b = createBilling(keys, async () => ok({ AvailableBalance }));
    inspectFunds(w, await b.check(), now);
  }
  assert.equal(w.pending.length, 3);
  assert.ok(w.pending[0].text.includes(recharge));
  assert.match(w.pending[1].text, /恢复至 ¥26.00/);
  assert.match(w.pending[2].text, /¥0.00/);
  for (let i = 0; i < 4; i++) inspectFunds(w, null, now);
  assert.equal(w.pending.length, 4);
});
test("早报区分昨日和当前、按天对比，缺样本不计算百分比，推送每日一次", () => {
  const base = {
    day: "2026-12-20",
    ceiling: 600,
    events: { visits: 4, mixes: 1, exports: 0 },
    stats: {
      ok: 0,
      bad: 0,
      partial: 0,
      failed: 0,
      unknown: 0,
      exposure: 0,
      charged: 0,
      latency: null,
      failures: 0,
    },
  };
  const yesterday = {
    ...base,
    day: "2026-12-19",
    stats: {
      ...base.stats,
      ok: 4,
      bad: 4,
      limitedFailures: 4,
      limited: 12,
      upstream: 0,
      latency: 7400,
      failed: 12,
    },
  };
  const prev = { ...base, stats: { ...base.stats, ok: 1 } };
  const w = initialWatch();
  const build = (y) => morning("正常", base, y, prev, "当前余额 ¥48.20");
  for (const t of [now - 3600000, now, now + 60000])
    inspect(w, t, "正常", base, () => yesterday, 9, build);
  assert.equal(w.pending.length, 1);
  assert.match(
    w.pending[0].text,
    /4 个失败的生图任务遇到限流[^]*下降 50.0 个百分点[^]*限流 12 次[^]*余额 ¥48.20/,
  );
  assert.doesNotMatch(build(base), /%/);
  assert.match(morning("超时", base, yesterday, prev, ""), /当前探测异常/);
});
