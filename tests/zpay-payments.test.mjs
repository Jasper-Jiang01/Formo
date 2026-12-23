import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";
import { Budget } from "../server/budget.ts";
import { createPlatform } from "../server/platform.ts";
import { parseMoneyToCents, signZpayParams, verifyZpaySign } from "../server/zpay.ts";

test("signZpayParams & verifyZpaySign follow Epay/Zpay MD5 rules", () => {
  const key = "secret_merchant_key_123";
  const params = {
    pid: "1001",
    type: "alipay",
    out_trade_no: "FM1234567890",
    money: "19.00",
    name: "Formo 轻量体验包",
    empty: "",
    sign: "ignored_existing_sign",
    sign_type: "MD5",
  };
  const sign = signZpayParams(params, key);
  assert.match(sign, /^[a-f0-9]{32}$/);
  assert.equal(verifyZpaySign({ ...params, sign }, key), true);
  assert.equal(verifyZpaySign({ ...params, money: "0.01", sign }, key), false);
  assert.equal(verifyZpaySign({ ...params, sign: "0".repeat(32) }, key), false);
  assert.equal(parseMoneyToCents("19.00"), 1900);
  assert.equal(parseMoneyToCents("49"), 4900);
  assert.equal(parseMoneyToCents("bad"), -1);
});

test("Budget permanent wallet supplements daily free quota and refunds cleanly on failure", () => {
  const budget = new Budget(":memory:", {
    ALTERA_DAILY_GUEST_UNITS: "40",
    ALTERA_WELCOME_CREDITS: "0",
    ALTERA_DAILY_PLATFORM_UNITS: "500",
    ALTERA_MAX_TASK_UNITS: "120",
  });
  try {
    const user = "oidc:user-1";
    const now = Date.now();
    budget.grantCredits(user, 100, now);

    const before = budget.usage(user, now);
    assert.equal(before.purchasedBalance, 100);
    assert.equal(before.available, 140);
    assert.equal(before.limit, 140);

    // Reserve 55 units: 40 from daily free quota + 15 from permanent wallet.
    const r1 = {
      user,
      id: "11111111-1111-4111-8111-111111111111",
      task: "generate",
      hash: "h1",
      units: 55,
      upper: 55,
      model: "test-model",
    };
    budget.reserve(r1, now);
    assert.equal(budget.walletBalance(user), 85);
    assert.equal(budget.usage(user, now).available, 85);

    // Settle at 45 units (partial): 40 daily + 5 wallet -> refund 10 back to wallet!
    budget.finish(r1, "partial", 45, 45, "test-model", false);
    assert.equal(budget.walletBalance(user), 95);
    assert.equal(budget.usage(user, now).available, 95);

    // Reserve another 20 units (daily quota exhausted -> all 20 from wallet), then fail (0 units).
    const r2 = {
      user,
      id: "22222222-2222-4222-8222-222222222222",
      task: "generate",
      hash: "h2",
      units: 20,
      upper: 20,
      model: "test-model",
    };
    budget.reserve(r2, now + 1000);
    assert.equal(budget.walletBalance(user), 75);
    budget.finish(r2, "failed", 0, 20, "test-model", false);
    assert.equal(budget.walletBalance(user), 95);
  } finally {
    budget.close();
  }
});

test("End-to-end Zpay order creation, webhook settlement, idempotency, and status polling", async () => {
  const pid = "20260001";
  const pkey = "test_zpay_secret_key";
  let lastZpayBody = "";

  const mockTransport = async (url, init) => {
    if (String(url).endsWith("/mapi.php")) {
      lastZpayBody = String(init?.body ?? "");
      return new Response(
        JSON.stringify({
          code: 1,
          msg: "success",
          trade_no: "ZPAY202612220001",
          payurl: "https://zpayz.cn/pay/alipay/demo",
          img: "https://zpayz.cn/qrcode/demo.png",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    if (new URL(url).searchParams.get("act") === "order") {
      return Response.json({ code: 1, pid, out_trade_no: new URL(url).searchParams.get("out_trade_no"),
        money: "9.90", type: "alipay", status: 0 });
    }
    throw new Error(`Unexpected fetch URL: ${url}`);
  };

  const handler = createPlatform(
    {
      ALTERA_PLATFORM_ENABLED: "1",
      ARK_API_KEY: "test-ark-key",
      ZPAY_PID: pid,
      ZPAY_PKEY: pkey,
      ZPAY_CHANNELS: "alipay,wxpay",
      ALTERA_DAILY_GUEST_UNITS: "0",
      ALTERA_WELCOME_CREDITS: "15",
    },
    {
      file: ":memory:",
      transport: mockTransport,
      oidcVerifier: {
        async verifyBearer(token) {
          if (token === "user-token") return { sub: "sub-paid-user" };
          throw new Error("Invalid token");
        },
      },
    },
  );

  const server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    // 1. Capabilities advertise Zpay enabled.
    const capRes = await fetch(`${base}/capabilities`, {
      headers: { Authorization: "Bearer user-token" },
    });
    assert.equal(capRes.status, 200);
    const caps = await capRes.json();
    assert.equal(caps.payments?.enabled, true);
    assert.equal(caps.payments?.provider, "zpay");
    assert.deepEqual(caps.payments?.channels, ["alipay", "wxpay"]);
    assert.equal(caps.usage.available, 15);

    // 2. Create payment order for pack-starter (¥9.9 -> 80 credits).
    const createRes = await fetch(`${base}/payments/create`, {
      method: "POST",
      headers: {
        Origin: base,
        "Content-Type": "application/json",
        Authorization: "Bearer user-token",
      },
      body: JSON.stringify({ packId: "pack-starter", channel: "alipay" }),
    });
    assert.equal(createRes.status, 200);
    const created = await createRes.json();
    assert.equal(created.credits, 80);
    assert.equal(created.amount, 9.9);
    assert.equal(created.qrImage, "https://zpayz.cn/qrcode/demo.png");
    assert.ok(lastZpayBody.includes(`pid=${pid}`));
    assert.ok(lastZpayBody.includes("money=9.90"));

    // 3. Status starts as pending.
    const pendingRes = await fetch(`${base}/payments/status?orderId=${created.orderId}`, {
      headers: { Authorization: "Bearer user-token" },
    });
    assert.equal(pendingRes.status, 200);
    assert.equal((await pendingRes.json()).status, "pending");

    // 4. Tampered webhook (wrong money) must be rejected.
    const badWebhookParams = {
      pid,
      out_trade_no: created.orderId,
      trade_no: "ZPAY202612220001",
      type: "alipay",
      money: "0.01",
      trade_status: "TRADE_SUCCESS",
    };
    const badSign = signZpayParams(badWebhookParams, pkey);
    const badRes = await fetch(
      `${base}/webhooks/zpay?${new URLSearchParams({ ...badWebhookParams, sign: badSign, sign_type: "MD5" })}`,
    );
    assert.equal(badRes.status, 400);
    assert.equal(await badRes.text(), "fail");

    // 5. Valid webhook settles order and credits 80 permanent credits.
    const okParams = {
      pid,
      out_trade_no: created.orderId,
      trade_no: "ZPAY202612220001",
      type: "alipay",
      money: "9.90",
      trade_status: "TRADE_SUCCESS",
    };
    const okSign = signZpayParams(okParams, pkey);
    const okQuery = new URLSearchParams({ ...okParams, sign: okSign, sign_type: "MD5" }).toString();
    const okRes = await fetch(`${base}/webhooks/zpay?${okQuery}`);
    assert.equal(okRes.status, 200);
    assert.equal(await okRes.text(), "success");

    // 6. Duplicate webhook must be idempotent (returns success, does NOT double-credit!).
    const dupRes = await fetch(`${base}/webhooks/zpay?${okQuery}`);
    assert.equal(dupRes.status, 200);
    assert.equal(await dupRes.text(), "success");

    // 7. Status is now paid and user balance increased by exactly 80 (15 welcome + 80 = 95).
    const paidRes = await fetch(`${base}/payments/status?orderId=${created.orderId}`, {
      headers: { Authorization: "Bearer user-token" },
    });
    assert.equal(paidRes.status, 200);
    assert.equal((await paidRes.json()).status, "paid");

    const usageRes = await fetch(`${base}/usage`, {
      headers: { Authorization: "Bearer user-token" },
    });
    const usage = await usageRes.json();
    assert.equal(usage.purchasedBalance, 95);
    assert.equal(usage.available, 95);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("One-time welcome credits (15) are granted once and do NOT refill on the next day", () => {
  const budget = new Budget(":memory:", {
    ALTERA_DAILY_GUEST_UNITS: "0",
    ALTERA_WELCOME_CREDITS: "15",
    ALTERA_DAILY_PLATFORM_UNITS: "500",
  });
  try {
    const user = "oidc:new-user";
    const day1 = Date.parse("2026-12-22T04:00:00Z");
    const day2 = day1 + 24 * 3600 * 1000;
    assert.equal(budget.usage(user, day1).available, 15);
    const rec = {
      user,
      id: "33333333-3333-4333-8333-333333333333",
      task: "generate",
      hash: "h3",
      units: 15,
      upper: 15,
      model: "test-model",
    };
    budget.reserve(rec, day1);
    budget.finish(rec, "ready", 15, 15, "test-model", false);
    assert.equal(budget.usage(user, day1).available, 0);
    // Next day: still 0 — no daily free refill!
    assert.equal(budget.usage(user, day2).available, 0);
  } finally {
    budget.close();
  }
});
