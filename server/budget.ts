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
  concurrency: number;
  secret: string;
  unlimitedUsers: Set<string>;
  private sweepTimer?: ReturnType<typeof setInterval>;
  constructor(path: string, env: Record<string, string>) {
    this.db = new DatabaseSync(path);
    this.maxTask = limit(env.ALTERA_MAX_TASK_UNITS, 120);
    this.personal = limit(env.ALTERA_DAILY_GUEST_UNITS, SUBSCRIPTION_TIERS.free.dailyLimit);
    this.global = limit(env.ALTERA_DAILY_PLATFORM_UNITS, 400);
    this.concurrency = limit(env.ALTERA_MAX_CONCURRENT, 4);
    this.unlimitedUsers = new Set(
      (env.ALTERA_UNLIMITED_USERS || "")
        .split(",")
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean),
    );
    const pragmas = path === ":memory:"
      ? "PRAGMA busy_timeout=5000;"
      : "PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA busy_timeout=5000;";
    this.db.exec(`${pragmas}
 CREATE TABLE IF NOT EXISTS config (k TEXT PRIMARY KEY, v TEXT);
 CREATE TABLE IF NOT EXISTS jobs (
 user TEXT,id TEXT,day INTEGER,time INTEGER,task TEXT,hash TEXT,units INTEGER,exposure INTEGER,
 status TEXT,model TEXT,backup INTEGER DEFAULT 0,result TEXT,PRIMARY KEY(user,id));
 CREATE INDEX IF NOT EXISTS by_day ON jobs(day,user);
 CREATE TABLE IF NOT EXISTS calls(user TEXT,id TEXT,model TEXT,units INTEGER,ms INTEGER,status INTEGER,input INTEGER,output INTEGER);`);
    // Safe forward migration for existing SQLite databases created before `result` column existed.
    const cols = this.db.prepare("PRAGMA table_info(jobs)").all() as Array<{ name: string }>;
    if (!cols.some((c) => c.name === "result")) {
      this.db.exec("ALTER TABLE jobs ADD COLUMN result TEXT;");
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
    this.db
      .prepare("UPDATE jobs SET status='unknown',units=0 WHERE status='running'")
      .run();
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
    this.db
      .prepare(
        "UPDATE jobs SET status='unknown',units=0 WHERE status='running' AND ((task IN ('generate','edit') AND exposure>1 AND time<?) OR ((task NOT IN ('generate','edit') OR exposure<=1) AND time<?))",
      )
      .run(now - MULTI_IMAGE_HOLD_TTL_MS, now - SINGLE_TASK_HOLD_TTL_MS);
    this.db
      .prepare("UPDATE jobs SET result=NULL WHERE result IS NOT NULL AND time<?")
      .run(now - RESULT_RETENTION_MS);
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
    const d = day(now);
    const sums = this.db
      .prepare(
        "SELECT SUM(units) AS used,SUM(CASE WHEN status='running' THEN units ELSE 0 END) AS held FROM jobs WHERE user=? AND day=?",
      )
      .get(user, d)!;
    const recent = this.db
      .prepare(
        "SELECT id,time,task,status,units,model,backup FROM jobs WHERE user=? AND day=? ORDER BY time DESC,rowid DESC LIMIT 6",
      )
      .all(user, d);
    const unlimited = this.isUnlimited(user);
    return {
      limit: unlimited ? 999999 : this.personal,
      available: unlimited ? 999999 : Math.max(0, this.personal - Number(sums.used)),
      held: Number(sums.held),
      spent: Number(sums.used) - Number(sums.held),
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
      if (!unlimited) {
        const { available } = this.usage(r.user, now);
        if (available < r.units)
          throw new Rejected(429, "今日可用积分不足，仍可使用本机编辑", { cost: r.units, available });
      }
      db.prepare(
        "INSERT INTO jobs(user,id,day,time,task,hash,units,exposure,status,model) VALUES (?,?,?,?,?,?,?,?,'running',?)",
      ).run(r.user, r.id, d, now, r.task, r.hash, r.units, r.upper, r.model);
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
    this.db
      .prepare(
        "UPDATE jobs SET status=?,units=?,exposure=?,model=?,backup=?,result=? WHERE user=? AND id=? AND status='running'",
      )
      .run(status, units, exposure, model, +backup, serialized, r.user, r.id);
  }
}
