import type { Budget, PaymentOrder } from "./budget.ts";
import { parseMoneyToCents, type ZpayConfig } from "./zpay.ts";

// Expiry only closes the checkout UI. A late confirmed payment still settles.
const CHECKOUT_WINDOW = 30 * 60_000;
export function publicOrder(order: PaymentOrder, now = Date.now()) {
  return {
    orderId: order.id,
    status: order.status === "pending" && now - order.createdAt >= CHECKOUT_WINDOW ? "expired" : order.status,
    credits: order.credits,
    amount: order.amountCents / 100,
    channel: order.channel,
    createdAt: order.createdAt,
    paidAt: order.paidAt,
  };
}

export function createReconciler(budget: Budget, config: ZpayConfig, transport: typeof fetch) {
  const db = budget.db;
  async function check(order: PaymentOrder, background = false) {
    if (order.status !== "pending" || order.provider !== "zpay") return;
    const now = Date.now();
    const age = now - order.createdAt;
    // Claim a short, durable lease. Never hold a DB transaction across network I/O.
    const delay = background ? (age > CHECKOUT_WINDOW ? 3600_000 : 60_000) : 10_000;
    const claim = db.prepare(`UPDATE payment_orders SET next_check=?,last_check=? WHERE id=? AND status='pending'
      AND last_check<=? AND (?=0 OR next_check<=?)`).run(now + delay, now, order.id, now - 10_000, +background, now);
    if (!claim.changes) return;
    try {
      const url = new URL(config.apiBase + "/api.php");
      if (url.protocol !== "https:") throw new Error("HTTPS required");
      url.search = new URLSearchParams({
        act: "order", pid: config.pid, key: config.pkey, out_trade_no: order.id,
      }).toString();
      const response = await transport(url.href, {
        method: "GET", redirect: "error", signal: AbortSignal.timeout(5_000), cache: "no-store",
      });
      if (!response.ok) throw new Error("Query failed");
      const data = await response.json() as Record<string, unknown>;
      if (String(data.code) !== "1" || String(data.pid) !== config.pid ||
          data.out_trade_no !== order.id || data.type !== order.channel ||
          parseMoneyToCents(String(data.money)) !== order.amountCents) throw new Error("Order mismatch");
      if (String(data.status) === "0") return;
      if (String(data.status) !== "1" || typeof data.trade_no !== "string" ||
          !budget.markOrderPaidAndCredit(order.id, data.trade_no, order.amountCents, Date.now(), order.channel).ok) {
        throw new Error("Invalid receipt");
      }
    } catch {
      // The query URL contains merchant credentials. Never log the underlying fetch error.
      console.warn("[payments] 未能核实支付状态，将重试", order.id);
      return "支付平台暂未确认订单，请稍后刷新，勿重复付款";
    }
  }
  async function sweep() {
    const now = Date.now();
    const rows = db.prepare(`SELECT id FROM payment_orders WHERE provider='zpay' AND status='pending'
      AND next_check<=? AND created_at BETWEEN ? AND ? ORDER BY next_check,created_at LIMIT 10`)
      .all(now, now - 7 * 86400_000, now - 30_000);
    for (const row of rows) {
      const order = budget.getPaymentOrder(String(row.id));
      if (order) await check(order, true);
    }
  }
  return { check, sweep };
}
