import { createHmac, randomBytes } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { SUBSCRIPTION_TIERS } from "../src/core/subscriptions.ts";
import { limit } from "./catalog.ts";
import type { CloudTask, Usage } from "../src/core/platform.ts";
import type { BudgetRepository } from "./storage.ts";

export class Rejected extends Error {
  status: number;
  shortfall?: { cost: number; available: number };
  constructor(status: number, message: string, shortfall?: { cost: number; available: number }) {
    super(message);
    this.status = status;
    this.shortfall = shortfall;
  }
}
export interface Reservation {
  user: string;
  id: string;
  task: CloudTask;
  hash: string;
  units: number;
  upper: number;
  model: string;
}
export interface PaymentOrder {
  id: string;
  user: string;
  provider: string;
  channel: "alipay" | "wxpay";
  packId: string;
  credits: number;
  amountCents: number;
  status: "pending" | "paid" | "failed";
  tradeNo?: string;
  createdAt: number;
  paidAt?: number;
}
const DAY = 86400000;
const RESULT_RETENTION_MS = DAY; // Keep persisted job results for 24h for reconnect recovery
const SINGLE_TASK_HOLD_TTL_MS = 300000; // 5 min for single/non-batch tasks
const MULTI_IMAGE_HOLD_TTL_MS = 1500000; // 25 min (> worst-case 12-image batch run)
const SWEEP_INTERVAL_MS = 30000;
function day(now: number) {
  return Math.floor((now + 8 * 3600000) / DAY);
}
// Prices are internal trial units, not currency. Track platform exposure separately
// from the units deducted for successful user-visible results.
export class Budget implements BudgetRepository {
  db: DatabaseSync;
  maxTask: number;
  global: number;
  personal: number;
  welcomeCredits: number;
  concurrency: number;
  secret: string;
  unlimitedUsers: Set<string>;
  private sweepTimer?: ReturnType<typeof setInterval>;
  constructor(path: string, env: Record<string, string>) {
    this.db = new DatabaseSync(path);
    this.maxTask = limit(env.ALTERA_MAX_TASK_UNITS, 120);
    this.personal = limit(env.ALTERA_DAILY_GUEST_UNITS, SUBSCRIPTION_TIERS.free.dailyLimit);
    this.welcomeCredits = limit(env.ALTERA_WELCOME_CREDITS, 15);
    this.global = limit(env.ALTERA_DAILY_PLATFORM_UNITS, 400);
    this.concurrency = limit(env.ALTERA_MAX_CONCURRENT, 4);
    this.unlimitedUsers = new Set(
      (env.ALTERA_UNLIMITED_USERS || "")
        .split(",")
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean),
    );
    // Keep DELETE journal mode so read-only bind-mounted sidecars (e.g. formo-ops) can query
    // the SQLite file without needing write permission to create WAL `-shm` files.
    const pragmas = path === ":memory:"
      ? "PRAGMA busy_timeout=5000;"
      : "PRAGMA journal_mode=DELETE; PRAGMA synchronous=NORMAL; PRAGMA busy_timeout=5000;";
    this.db.exec(`${pragmas}
 CREATE TABLE IF NOT EXISTS config (k TEXT PRIMARY KEY, v TEXT);
 CREATE TABLE IF NOT EXISTS jobs (
 user TEXT,id TEXT,day INTEGER,time INTEGER,task TEXT,hash TEXT,units INTEGER,exposure INTEGER,
 status TEXT,model TEXT,backup INTEGER DEFAULT 0,result TEXT,wallet_deducted INTEGER DEFAULT 0,PRIMARY KEY(user,id));
 CREATE INDEX IF NOT EXISTS by_day ON jobs(day,user);
 CREATE TABLE IF NOT EXISTS calls(user TEXT,id TEXT,model TEXT,units INTEGER,ms INTEGER,status INTEGER,input INTEGER,output INTEGER);
 CREATE TABLE IF NOT EXISTS credit_wallets(user TEXT PRIMARY KEY,balance INTEGER NOT NULL DEFAULT 0,updated_at INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS payment_orders(
 id TEXT PRIMARY KEY,user TEXT NOT NULL,provider TEXT NOT NULL,channel TEXT NOT NULL,
 pack_id TEXT NOT NULL,credits INTEGER NOT NULL,amount_cents INTEGER NOT NULL,
 status TEXT NOT NULL,trade_no TEXT,created_at INTEGER NOT NULL,paid_at INTEGER);
 CREATE INDEX IF NOT EXISTS payment_orders_user ON payment_orders(user,created_at);`);
    // Safe forward migration for existing SQLite databases created before `result` / `wallet_deducted` existed.
    const cols = this.db.prepare("PRAGMA table_info(jobs)").all() as Array<{ name: string }>;
    if (!cols.some((c) => c.name === "result")) {
      this.db.exec("ALTER TABLE jobs ADD COLUMN result TEXT;");
    }
    if (!cols.some((c) => c.name === "wallet_deducted")) {
      this.db.exec("ALTER TABLE jobs ADD COLUMN wallet_deducted INTEGER DEFAULT 0;");
    }
    this.db
      .prepare("INSERT OR IGNORE INTO config VALUES ('sign',?)")
      .run(randomBytes(32).toString("hex"));
    this.secret = String(this.db.prepare("SELECT v FROM config WHERE k='sign'").get()!.v);
    if (path !== ":memory:") {
      this.sweepTimer = setInterval(() => {
        try {
          this.releaseExpired(Date.now());
        } catch {
          // Ignore errors if DB was closed by caller.
        }
      }, SWEEP_INTERVAL_MS);
      this.sweepTimer.unref?.();
    }
  }
  close() {
    if (this.sweepTimer) {
      clearInterval(this.sweepTimer);
      this.sweepTimer = undefined;
    }
    this.db.close();
  }
  recoverInterrupted() {
    const now = Date.now();
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const interrupted = this.db
        .prepare("SELECT user, SUM(COALESCE(wallet_deducted,0)) AS refund FROM jobs WHERE status='running' AND COALESCE(wallet_deducted,0)>0 GROUP BY user")
        .all() as Array<{ user: string; refund: number }>;
      for (const row of interrupted) {
        this.adjustWallet(row.user, Number(row.refund), now);
      }
      this.db
        .prepare("UPDATE jobs SET status='unknown',units=0,wallet_deducted=0 WHERE status='running'")
        .run();
      this.db.exec("COMMIT");
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }
  session(raw?: string) {
    const mac = (id: string) => createHmac("sha256", this.secret).update(id).digest("hex");
    const [id, signature] = raw?.split(".") ?? [];
    if (id && /^[0-9a-f]{32}$/.test(id) && signature === mac(id)) return { user: id };
    const user = randomBytes(16).toString("hex");
    return {
      user,
      cookie:
        "altera_guest=" +
        user +
        "." +
        mac(user) +
        "; Path=/api/v1; Max-Age=2592000; SameSite=Strict; HttpOnly",
    };
  }
  releaseExpired(now: number) {
    const multiCutoff = now - MULTI_IMAGE_HOLD_TTL_MS;
    const singleCutoff = now - SINGLE_TASK_HOLD_TTL_MS;
    const expiredWallets = this.db
      .prepare(
        "SELECT user, SUM(COALESCE(wallet_deducted,0)) AS refund FROM jobs WHERE status='running' AND COALESCE(wallet_deducted,0)>0 AND ((task IN ('generate','edit') AND exposure>1 AND time<?) OR ((task NOT IN ('generate','edit') OR exposure<=1) AND time<?)) GROUP BY user",
      )
      .all(multiCutoff, singleCutoff) as Array<{ user: string; refund: number }>;
    for (const row of expiredWallets) {
      this.adjustWallet(row.user, Number(row.refund), now);
    }
    this.db
      .prepare(
        "UPDATE jobs SET status='unknown',units=0,wallet_deducted=0 WHERE status='running' AND ((task IN ('generate','edit') AND exposure>1 AND time<?) OR ((task NOT IN ('generate','edit') OR exposure<=1) AND time<?))",
      )
      .run(multiCutoff, singleCutoff);
    this.db
      .prepare("UPDATE jobs SET result=NULL WHERE result IS NOT NULL AND time<?")
      .run(now - RESULT_RETENTION_MS);
  }
  ensureWelcomeCredits(user: string, now = Date.now()) {
    if (this.welcomeCredits <= 0) return;
    this.db
      .prepare("INSERT OR IGNORE INTO credit_wallets(user,balance,updated_at) VALUES (?,?,?)")
      .run(user, this.welcomeCredits, now);
  }
  walletBalance(user: string): number {
    const row = this.db
      .prepare("SELECT balance FROM credit_wallets WHERE user=?")
      .get(user) as { balance?: number } | undefined;
    return Math.max(0, Number(row?.balance ?? 0));
  }
  private adjustWallet(user: string, delta: number, now = Date.now()) {
    if (!delta) return;
    this.db
      .prepare(
        "INSERT INTO credit_wallets(user,balance,updated_at) VALUES (?,MAX(0,?),?) ON CONFLICT(user) DO UPDATE SET balance=MAX(0,balance+?),updated_at=?",
      )
      .run(user, delta, now, delta, now);
  }
  grantCredits(user: string, amount: number, now = Date.now()): number {
    this.ensureWelcomeCredits(user, now);
    const clean = Math.max(0, Math.floor(amount));
    if (clean > 0) this.adjustWallet(user, clean, now);
    return this.walletBalance(user);
  }
  createPaymentOrder(order: Omit<PaymentOrder, "status" | "paidAt" | "tradeNo">): PaymentOrder {
    this.db
      .prepare(
        "INSERT INTO payment_orders(id,user,provider,channel,pack_id,credits,amount_cents,status,created_at) VALUES (?,?,?,?,?,?,?,'pending',?)",
      )
      .run(
        order.id,
        order.user,
        order.provider,
        order.channel,
        order.packId,
        order.credits,
        order.amountCents,
        order.createdAt,
      );
    return { ...order, status: "pending" };
  }
  getPaymentOrder(id: string): PaymentOrder | undefined {
    const row = this.db
      .prepare(
        "SELECT id,user,provider,channel,pack_id,credits,amount_cents,status,trade_no,created_at,paid_at FROM payment_orders WHERE id=?",
      )
      .get(id) as Record<string, unknown> | undefined;
    if (!row) return undefined;
    return {
      id: String(row.id),
      user: String(row.user),
      provider: String(row.provider),
      channel: row.channel === "wxpay" ? "wxpay" : "alipay",
      packId: String(row.pack_id),
      credits: Number(row.credits),
      amountCents: Number(row.amount_cents),
      status:
        row.status === "paid" ? "paid" : row.status === "failed" ? "failed" : "pending",
      tradeNo: typeof row.trade_no === "string" && row.trade_no ? row.trade_no : undefined,
      createdAt: Number(row.created_at),
      paidAt: typeof row.paid_at === "number" ? row.paid_at : undefined,
    };
  }
  markOrderPaidAndCredit(
    orderId: string,
    tradeNo: string,
    paidAmountCents: number,
    now = Date.now(),
  ): { ok: true; alreadyPaid: boolean; order: PaymentOrder } | { ok: false; reason: string } {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const order = this.getPaymentOrder(orderId);
      if (!order) {
        this.db.exec("ROLLBACK");
        return { ok: false, reason: "order_not_found" };
      }
      if (order.amountCents !== paidAmountCents) {
        this.db.exec("ROLLBACK");
        return { ok: false, reason: "amount_mismatch" };
      }
      if (order.status === "paid") {
        this.db.exec("COMMIT");
        return { ok: true, alreadyPaid: true, order };
      }
      this.db
        .prepare("UPDATE payment_orders SET status='paid',trade_no=?,paid_at=? WHERE id=? AND status='pending'")
        .run(tradeNo, now, orderId);
      this.ensureWelcomeCredits(order.user, now);
      this.adjustWallet(order.user, order.credits, now);
      this.db.exec("COMMIT");
      return {
        ok: true,
        alreadyPaid: false,
        order: { ...order, status: "paid", tradeNo, paidAt: now },
      };
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }
  isUnlimited(user: string): boolean {
    const clean = user.trim().toLowerCase();
    return (
      this.unlimitedUsers.has(clean) ||
      this.unlimitedUsers.has(clean.replace(/^oidc:/, ""))
    );
  }
  grantUnlimited(user: string): void {
    this.unlimitedUsers.add(user.trim().toLowerCase());
  }
  usage(user: string, now = Date.now()): Usage {
    this.releaseExpired(now);
    this.ensureWelcomeCredits(user, now);
    const d = day(now);
    const sums = this.db
      .prepare(
        "SELECT SUM(units) AS used,SUM(CASE WHEN status='running' THEN units ELSE 0 END) AS held,SUM(units - COALESCE(wallet_deducted,0)) AS daily_used,SUM(COALESCE(wallet_deducted,0)) AS wallet_used FROM jobs WHERE user=? AND day=?",
      )
      .get(user, d)!;
    const recent = this.db
      .prepare(
        "SELECT id,time,task,status,units,model,backup FROM jobs WHERE user=? AND day=? ORDER BY time DESC,rowid DESC LIMIT 6",
      )
      .all(user, d);
    const unlimited = this.isUnlimited(user);
    const purchased = this.walletBalance(user);
    const dailyUsed = Number(sums.daily_used) || 0;
    const walletUsed = Number(sums.wallet_used) || 0;
    const dailyRemaining = Math.max(0, this.personal - dailyUsed);
    const totalAvailable = dailyRemaining + purchased;
    const totalLimit = this.personal + purchased + walletUsed;
    return {
      limit: unlimited ? 999999 : totalLimit,
      available: unlimited ? 999999 : totalAvailable,
      held: Number(sums.held) || 0,
      spent: (Number(sums.used) || 0) - (Number(sums.held) || 0),
      purchasedBalance: purchased,
      resetsAt: new Date((d + 1) * DAY - 8 * 3600000).toISOString(),
      recent: recent.map((r) => ({
        id: String(r.id),
        time: Number(r.time),
        task: r.task as CloudTask,
        status: String(r.status),
        units: Number(r.units),
        model: String(r.model),
        backup: !!r.backup,
      })),
    };
  }
  status(user: string, id: string) {
    const row = this.db
      .prepare("SELECT id,task,units,status,model,backup,time,result FROM jobs WHERE user=? AND id=?")
      .get(user, id) as Record<string, unknown> | undefined;
    if (!row) return undefined;
    const { result, ...rest } = row;
    if (typeof result === "string" && result) {
      try {
        return { ...rest, result: JSON.parse(result) as Record<string, unknown> };
      } catch {
        return rest;
      }
    }
    return rest;
  }
  getCachedResult(user: string, id: string, hash: string): Record<string, unknown> | undefined {
    const row = this.db
      .prepare(
        "SELECT result FROM jobs WHERE user=? AND id=? AND hash=? AND status IN ('ready','partial') AND result IS NOT NULL",
      )
      .get(user, id, hash) as { result?: string } | undefined;
    if (!row?.result) return undefined;
    try {
      return JSON.parse(row.result) as Record<string, unknown>;
    } catch {
      return undefined;
    }
  }
  reserve(r: Reservation, now = Date.now()) {
    const db = this.db;
    db.exec("BEGIN IMMEDIATE");
    try {
      const previous = db
        .prepare("SELECT hash,status FROM jobs WHERE user=? AND id=?")
        .get(r.user, r.id);
      if (previous)
        throw new Rejected(
          409,
          previous.hash !== r.hash ? "请求编号与内容不匹配" : "此任务已经受理，请查看用量记录",
        );
      const unlimited = this.isUnlimited(r.user);
      if (r.units > this.maxTask || r.units < 1)
        throw new Rejected(429, "超过单次任务上限，请减少方向数");
      // Never retry an interrupted request. Release user holds after the longest possible run.
      this.releaseExpired(now);
      const d = day(now);
      const global = db.prepare("SELECT SUM(exposure) AS used FROM jobs WHERE day=?").get(d)!;
      const concurrent = db
        .prepare(
          "SELECT COUNT(*) AS total,SUM(CASE WHEN user=? THEN 1 ELSE 0 END) AS personal FROM jobs WHERE status='running'",
        )
        .get(r.user)!;
      if (Number(concurrent.total) >= this.concurrency || Number(concurrent.personal) >= 1)
        throw new Rejected(429, "已有任务运行或平台繁忙，请稍后重试");
      if (Number(global.used) + r.upper > this.global)
        throw new Rejected(429, "平台今日试用预算已用完，本机工具仍可用");
      let walletHold = 0;
      if (!unlimited) {
        this.ensureWelcomeCredits(r.user, now);
        const dailyRow = db
          .prepare("SELECT SUM(units - COALESCE(wallet_deducted,0)) AS daily_used FROM jobs WHERE user=? AND day=?")
          .get(r.user, d) as { daily_used?: number };
        const dailyRemaining = Math.max(0, this.personal - (Number(dailyRow?.daily_used) || 0));
        const purchased = this.walletBalance(r.user);
        const available = dailyRemaining + purchased;
        if (available < r.units)
          throw new Rejected(429, "今日可用积分不足，仍可使用本机编辑", { cost: r.units, available });
        walletHold = Math.max(0, r.units - dailyRemaining);
        if (walletHold > 0) {
          this.adjustWallet(r.user, -walletHold, now);
        }
      }
      db.prepare(
        "INSERT INTO jobs(user,id,day,time,task,hash,units,exposure,status,model,wallet_deducted) VALUES (?,?,?,?,?,?,?,?,'running',?,?)",
      ).run(r.user, r.id, d, now, r.task, r.hash, r.units, r.upper, r.model, walletHold);
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  attempt(
    r: Reservation,
    model: string,
    units: number,
    ms: number,
    status: number,
    usage?: { prompt_tokens?: number; completion_tokens?: number },
  ) {
    this.db
      .prepare("INSERT INTO calls VALUES (?,?,?,?,?,?,?,?)")
      .run(
        r.user,
        r.id,
        model,
        units,
        ms,
        status,
        Number(usage?.prompt_tokens) || 0,
        Number(usage?.completion_tokens) || 0,
      );
  }
  finish(
    r: Reservation,
    status: string,
    units: number,
    exposure: number,
    model: string,
    backup: boolean,
    result?: Record<string, unknown>,
  ) {
    const serialized = result ? JSON.stringify(result) : null;
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const existing = this.db
        .prepare("SELECT units, COALESCE(wallet_deducted,0) AS wallet_deducted FROM jobs WHERE user=? AND id=? AND status='running'")
        .get(r.user, r.id) as { units?: number; wallet_deducted?: number } | undefined;
      if (!existing) {
        this.db.exec("COMMIT");
        return;
      }
      const originalUnits = Number(existing.units) || 0;
      const originalWallet = Number(existing.wallet_deducted) || 0;
      const dailyHold = Math.max(0, originalUnits - originalWallet);
      const finalWallet = Math.min(originalWallet, Math.max(0, units - dailyHold));
      const refund = originalWallet - finalWallet;
      if (refund > 0) {
        this.adjustWallet(r.user, refund, Date.now());
      }
      this.db
        .prepare(
          "UPDATE jobs SET status=?,units=?,exposure=?,model=?,backup=?,result=?,wallet_deducted=? WHERE user=? AND id=? AND status='running'",
        )
        .run(status, units, exposure, model, +backup, serialized, finalWallet, r.user, r.id);
      this.db.exec("COMMIT");
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }
}
