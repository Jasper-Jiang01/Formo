import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Budget } from "../server/budget.ts";
import { createAiServer } from "../server/http.ts";
import { publicOrder, createReconciler } from "../server/payments.ts";
import { parseZpayConfig } from "../server/zpay.ts";

const env = { ALTERA_PLATFORM_ENABLED: "1", ARK_API_KEY: "mock", ZPAY_PID: "123", ZPAY_PKEY: "mock" };
const user = "oidc:alice";
const job = { user, id: "one", hash: "h", model: "fixture", task: "plan", units: 10, upper: 10 };
const pack = { id: "one", user, provider: "zpay", channel: "alipay", amountCents: 990,
  credits: 80, packId: "pack-starter", createdAt: Date.now() };
const receipt = { code: 1, trade_no: "txn1", pid: 123, money: "9.90", type: "alipay", status: 1, out_trade_no: "one" };
function wallet(t, settings = {}) {
  const b = new Budget(":memory:", settings);
  t.after(() => b.close());
  return b;
}

test("过期任务写入中断时，任务、退款和流水一起回滚，重试只退一次", t => {
  const b = wallet(t);
  const now = Date.now();
  b.reserve(job, now);
  assert.equal(b.walletBalance(user), 5);
  b.db.exec(`CREATE TRIGGER stop_refund BEFORE INSERT ON credit_ledger WHEN NEW.kind='refund'
    BEGIN SELECT RAISE(ABORT, 'fault'); END;`);
  assert.throws(() => b.usage(user, now + 360000), /fault/);
  assert.equal(b.walletBalance(user), 5);
  assert.equal(b.status(user, job.id).status, "running");
  b.db.exec("DROP TRIGGER stop_refund");
  for (let n = 0; n < 2; n++) assert.equal(b.usage(user, now + 360000).available, 15);
  b.finish(job, "failed", 0, 10, job.model, false);
  assert.deepEqual(b.recentCredits(user).map(x => x.delta), [10, -10, 15]);
});

test("部分结算优先用日额度和月额度，跨日跨月不清除永久余额", t => {
  const b = wallet(t, { ALTERA_MAX_TASK_UNITS: "1500", ALTERA_DAILY_PLATFORM_UNITS: "3000" });
  const now = Date.parse("2026-01-30T15:59:59Z");
  const task = { ...job, units: 1250, upper: 1250, tier: "pro" };
  b.reserve(task, now);
  assert.equal(b.walletBalance(user), 5);
  b.finish(task, "partial", 1230, 1250, task.model, false);
  const today = b.usage(user, now, "pro");
  assert.equal(today.dailyRemaining, 0);
  assert.equal(today.monthlyRemaining, 10);
  assert.equal(today.available, 25);
  assert.equal(b.usage(user, now + 1000, "pro").available, 65);
  assert.equal(b.usage(user, now + 86401000, "pro").available, 1255);
  assert.equal(b.usage(user, now + 86401000, "team").available, 3675);
  assert.equal(b.usage(user, now + 86401000, "free").available, 15);
});

test("结算校验唯一流水、金额、渠道和订单状态，失败订单不可入账", t => {
  const b = wallet(t, { ALTERA_WELCOME_CREDITS: "0" });
  for (const id of ["one", "two", "three"]) b.createPaymentOrder({ ...pack, id });
  assert.equal(b.bindReceipt("one", "txn1"), true);
  for (const [id, tx, amount, channel] of [["one", "", 990], ["one", "wrong", 990],
    ["one", "txn1", 1], ["one", "txn1", 990, "wxpay"], ["two", "txn1", 990]]) {
    assert.equal(b.markOrderPaidAndCredit(id, tx, amount, Date.now(), channel).ok, false);
  }
  b.failOrder("three");
  assert.equal(b.markOrderPaidAndCredit("three", "txn3", 990).ok, false);
  assert.equal(b.walletBalance(user), 0);
  assert.equal(b.markOrderPaidAndCredit("one", "txn1", 990).alreadyPaid, false);
  assert.equal(b.markOrderPaidAndCredit("one", "txn1", 990).alreadyPaid, true);
  assert.equal(b.markOrderPaidAndCredit("two", "txn1", 990).ok, false);
  assert.equal(b.walletBalance(user), 80);
  assert.equal(b.recentCredits(user).length, 1);
});

test("后台恢复已过期订单，网络异常或错误商户不入账，延迟付款仍可补账", async t => {
  const b = wallet(t);
  const order = b.createPaymentOrder({ ...pack, createdAt: Date.now() - 3600000 });
  assert.equal(publicOrder(order).status, "expired");
  let attempts = 0;
  const service = createReconciler(b, parseZpayConfig(env), async () => {
    attempts++;
    if (attempts === 1) throw new Error("timeout");
    return Response.json(attempts === 2 ? { ...receipt, pid: 999 } : receipt);
  });
  for (let n = 1; n <= 3; n++) {
    b.db.exec("UPDATE payment_orders SET next_check=0,last_check=0");
    await Promise.all([service.sweep(), service.sweep()]);
    assert.equal(attempts, n);
    assert.equal(b.walletBalance(user), n === 3 ? 95 : 0);
  }
});

async function api(t, settings, budget, transport, file = ":memory:") {
  const server = createAiServer({ ...env, ...settings }, {
    file, budget, transport, oidcVerifier: { verifyBearer: async sub => ({ sub }) },
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => { server.close(); server.closeAllConnections(); });
  const origin = "http://127.0.0.1:" + server.address().port;
  return (path, body, token = "alice", cookie = "") => fetch(origin + (path === "/readyz" ? "" : "/api/v1") + path, {
    headers: { origin, "content-type": "application/json", cookie, ...(token ? { authorization: "Bearer " + token } : {}) },
    method: body ? "POST" : "GET", body: body && JSON.stringify(body),
  });
}

test("游客无注册赠送且不能管理充值，零余额用户仍可调用免费助手，保留平台预算限制", async t => {
  const b = wallet(t, { ALTERA_DAILY_PLATFORM_UNITS: "1" });
  const request = await api(t, {}, b, async () =>
    Response.json({ choices: [{ message: { content: JSON.stringify({ mode: "visual", scope: "both" }) } }] }));
  const guest = await request("/capabilities", undefined, "");
  const cookie = guest.headers.get("set-cookie").split(";")[0];
  assert.equal((await guest.json()).usage.available, 0);
  assert.equal((await request("/payments/create", { packId: pack.packId }, "", cookie)).status, 401);
  assert.equal((await request("/payments/history", undefined, "", cookie)).status, 401);
  assert.equal((await request("/payments/status?orderId=one", undefined, "", cookie)).status, 401);
  b.db.prepare("INSERT INTO credit_wallets VALUES (?,0,0)").run(user);
  assert.equal((await request("/intent", { text: "海报" })).status, 200);
  assert.equal((await request("/intent", { text: "海报" })).status, 429);
  assert.equal(b.walletBalance(user), 0);
  assert.deepEqual(b.recentCredits(user), []);
});

test("AI 暂停时钱包仍可用，用户主动核实可补账，不能读取其他账号的订单", async t => {
  const b = wallet(t);
  b.createPaymentOrder(pack);
  let count = 0;
  const request = await api(t, { ALTERA_PLATFORM_ENABLED: "0" }, b, async (url, options) => {
    assert.equal(new URL(url).searchParams.get("out_trade_no"), "one");
    assert.equal(options.redirect, "error");
    count++;
    return Response.json(receipt);
  });
  const path = "/payments/status?orderId=one";
  assert.equal((await request(path, undefined, "bob")).status, 404);
  assert.equal(count, 0);
  assert.equal((await (await request(path)).json()).status, "paid");
  assert.equal((await (await request(path)).json()).status, "paid");
  assert.equal(count, 1);
  const cap = await (await request("/capabilities")).json();
  assert.equal(cap.usage.available, 95);
  assert.equal(cap.maxTask, 0);
  assert.equal((await (await request("/usage")).json()).available, 95);
  const history = await (await request("/payments/history")).json();
  assert.equal(history.orders[0].status, "paid");
  assert.deepEqual(history.ledger.map(e => e.kind), ["recharge", "welcome"]);
  assert.deepEqual(await (await request("/payments/history", undefined, "bob")).json(), { orders: [], ledger: [] });
});

test("下单明确失败与网络超时分开处理，会员额度跟随登录账号", async t => {
  const b = wallet(t);
  let n = 0;
  const request = await api(t, { ALTERA_PRO_USERS: "alice" }, b, async () => {
    if (++n === 1) return Response.json({ code: "error", msg: "denied" });
    throw new Error("timeout");
  });
  for (let i = 0; i < 2; i++) assert.equal((await request("/payments/create", { packId: pack.packId })).status, 502);
  assert.deepEqual(b.recentOrders(user).map(x => x.status), ["pending", "failed"]);
  assert.equal((await (await request("/usage")).json()).available, 1255);
  assert.equal((await (await request("/usage", undefined, "bob")).json()).available, 15);
});

test("持久库启动即就绪，重启后保留余额和支付流水绑定", async t => {
  const dir = mkdtempSync(join(tmpdir(), "formo-wallet-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "wallet.sqlite");
  const b = new Budget(file, {});
  b.createPaymentOrder(pack);
  b.markOrderPaidAndCredit("one", "txn1", 990);
  b.close();
  const request = await api(t, {}, undefined, async () => { throw new Error("unexpected"); }, file);
  assert.equal((await request("/readyz")).status, 200);
  assert.equal((await (await request("/usage")).json()).available, 95);
  assert.equal((await (await request("/payments/history")).json()).ledger.length, 2);
});
