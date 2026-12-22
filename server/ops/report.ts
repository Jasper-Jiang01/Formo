import { DatabaseSync } from "node:sqlite";
import { dayKey } from "../metrics.ts";
import { limit } from "../catalog.ts";

export const DAY = 86_400_000;
export const chinaDay = (now: number) => Math.floor((now + 8 * 3600_000) / DAY);
export type Env = Record<string, string>;

export async function probe(origin: string, transport = fetch) {
  const start = Date.now();
  try {
    const res = await transport(new URL("/healthz", origin), {
      redirect: "error",
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return `HTTP ${res.status}`;
    if (
      !res.headers.get("content-type")?.includes("application/json") ||
      (await res.json()).ok !== true
    )
      return "健康检查响应不符";
    return `正常 · ${Date.now() - start} ms`;
  } catch {
    return "连接失败、超时或响应无效";
  }
}

// Same database as Budget + MetricsStore. Never construct either writer, run
// migrations, or read user identifiers, prompts, event reasons or share data.
function usage(db: DatabaseSync, now: number) {
  const day = chinaDay(now);
  const jobs = db
    .prepare(`SELECT
    coalesce(sum(exposure),0) AS exposure,
    coalesce(sum(CASE WHEN status='running' THEN 0 ELSE units END),0) AS charged,
    count(*) FILTER(WHERE status IN ('ready','partial')) AS done,
    count(*) FILTER(WHERE status='running') AS running,
    count(*) FILTER(WHERE status='unknown') AS unknown,
    count(*) FILTER(WHERE status='failed') AS failed,
    count(*) FILTER(WHERE backup=1) AS backup,
    count(*) FILTER(WHERE task IN ('generate','edit','mask','extend') AND status='ready') AS ok,
    count(*) FILTER(WHERE task IN ('generate','edit','mask','extend') AND status='partial') AS partial,
    count(*) FILTER(WHERE task IN ('generate','edit','mask','extend') AND status='failed') AS bad
    FROM jobs WHERE day=?`)
    .get(day) as Record<string, number>;
  const recent = db
    .prepare(`SELECT count(*) AS failures FROM jobs
    WHERE day>=? AND time BETWEEN ? AND ? AND status='failed'`)
    .get(day - 1, now - 900_000, now) as { failures: number };
  const attempts = db
    .prepare(`SELECT round(avg(c.ms)) AS latency,
    count(*) FILTER(WHERE c.status=429) AS limited,
    count(DISTINCT j.rowid) FILTER(WHERE c.status=429 AND j.status='failed') AS limitedFailures,
    count(*) FILTER(WHERE c.status BETWEEN 500 AND 599) AS upstream
    FROM jobs j JOIN calls c ON j.user=c.user AND j.id=c.id
    WHERE j.day=? AND j.task IN ('generate','edit','mask','extend')`)
    .get(day) as Record<string, number | null>;
  const {
    ok = 0,
    partial = 0,
    bad = 0,
    done = 0,
    charged = 0,
    exposure = 0,
    running = 0,
    unknown = 0,
    failed = 0,
    backup = 0,
  } = jobs;
  return {
    ok,
    partial,
    bad,
    done,
    charged,
    exposure,
    running,
    unknown,
    failed,
    backup,
    latency: attempts.latency ?? null,
    limited: attempts.limited ?? 0,
    limitedFailures: attempts.limitedFailures ?? 0,
    upstream: attempts.upstream ?? 0,
    failures: recent.failures,
  };
}

function activity(db: DatabaseSync, now: number) {
  return db
    .prepare(`SELECT count(DISTINCT session_id) FILTER(WHERE event='landing_view' AND session_id!='anon') AS visits,
    count(*) FILTER(WHERE event='export_click') AS exports,
    count(*) FILTER(WHERE event='mix_complete') AS mixes
    FROM product_events WHERE day=?`)
    .get(dayKey(now)) as { visits: number; exports: number; mixes: number };
}

export function snapshot(env: Env, now = Date.now()) {
  const file = env.ALTERA_USAGE_DB?.trim() || "runtime/altera-usage.sqlite";
  const ceiling = limit(env.ALTERA_DAILY_PLATFORM_UNITS, 400);
  const base = { day: dayKey(now), ceiling };
  let db: DatabaseSync | undefined;
  try {
    db = new DatabaseSync(file, { readOnly: true, allowExtension: false });
    db.exec("PRAGMA busy_timeout=1000; BEGIN");
    const has = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?");
    const stats = has.get("jobs") ? usage(db, now) : null;
    const events = has.get("product_events") ? activity(db, now) : null;
    return { ...base, stats, events, error: stats || events ? null : "未找到 Formo 数据表" };
  } catch (err) {
    const absent = (err as { errcode?: number }).errcode === 14;
    return {
      ...base,
      stats: null,
      events: null,
      error: absent ? "用量库不存在或无法打开" : "用量库读取失败",
    };
  } finally {
    db?.close();
  }
}

export type Snapshot = ReturnType<typeof snapshot>;
export function report(data: Snapshot, health?: string) {
  const { stats: s, events: e, day, ceiling, error } = data;
  const lines = [`Formo · ${day}（北京时间）`];
  if (health) lines.push(`服务探测 · ${health}`);
  if (error) lines.push(error + "，统计不可用。");
  if (s) {
    const total = s.ok + s.bad + s.partial;
    lines.push(
      total
        ? `生图任务 ${total} 次 · 全部成功率 ${((s.ok * 100) / total).toFixed(1)}%（部分成功 ${s.partial}，失败 ${s.bad}）`
        : "没有已完成的生图任务，暂无成功率。",
    );
    if (s.latency !== null)
      lines.push(
        `生图单次模型请求平均 ${(s.latency / 1000).toFixed(1)} 秒 · 限流 ${s.limited} 次 · 5xx ${s.upstream} 次`,
      );
    if (s.bad) lines.push(`失败的 ${s.bad} 个生图任务中，${s.limitedFailures} 个出现过 HTTP 429。`);
    lines.push(`平台积分预算占用 ${s.exposure}/${ceiling}（含预留）· 用户结算 ${s.charged} 积分`);
    lines.push(
      `全平台任务 · 完成 ${s.done}，失败 ${s.failed}，状态未知 ${s.unknown}，切换备用 ${s.backup}，运行中 ${s.running}`,
    );
  } else if (!error) lines.push("任务表尚未初始化，暂无积分和生图统计。");
  if (e)
    lines.push(`工作台访问会话 ${e.visits} · 混搭完成 ${e.mixes} 次 · 导出点击 ${e.exports} 次`);
  else if (!error) lines.push("暂无行为埋点表。");
  return lines.join("\n");
}
