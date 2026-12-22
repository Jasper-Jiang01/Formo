import { DatabaseSync } from "node:sqlite";

export const PRODUCT_EVENTS = [
  "landing_view",
  "demo_interact",
  "mix_start",
  "mix_complete",
  "generate_start",
  "generate_success",
  "generate_fail",
  "export_click",
  "share_create",
] as const;

export type ProductEventName = (typeof PRODUCT_EVENTS)[number];

const EVENT_SET = new Set<string>(PRODUCT_EVENTS);

export function isProductEventName(value: unknown): value is ProductEventName {
  return typeof value === "string" && EVENT_SET.has(value);
}

export interface DailyMetricsRow {
  day: string;
  counts: Record<ProductEventName, number>;
  uniqueSessions: {
    landing: number;
    mixStart: number;
    mixComplete: number;
    generateSuccess: number;
    exportClick: number;
  };
  /** generate_success / (generate_success + generate_fail) */
  generateSuccessRate: number | null;
  /** unique sessions with mix_complete / unique sessions with landing_view or mix_start */
  firstMixCompletionRate: number | null;
  /** unique sessions with export_click / unique sessions with mix_complete or generate_success */
  exportRate: number | null;
  failReasons: Record<string, number>;
}

/** Formats a timestamp as YYYY-MM-DD in UTC+8 (Asia/Shanghai) to match Budget's day boundary. */
export function dayKey(now = Date.now()): string {
  const shifted = new Date(now + 8 * 3600_000);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const d = String(shifted.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function emptyCounts(): Record<ProductEventName, number> {
  return {
    landing_view: 0,
    demo_interact: 0,
    mix_start: 0,
    mix_complete: 0,
    generate_start: 0,
    generate_success: 0,
    generate_fail: 0,
    export_click: 0,
    share_create: 0,
  };
}

function roundRate(num: number, den: number): number | null {
  if (den <= 0) return null;
  return Math.round((num / den) * 1000) / 1000;
}

const RETENTION_DAYS = 30;
const PRUNE_EVERY_N_WRITES = 200;

export class MetricsStore {
  private db: DatabaseSync;
  private writesSincePrune = 0;

  constructor(path: string) {
    this.db = new DatabaseSync(path);
    // Keep DELETE journal mode so read-only bind-mounted sidecars (e.g. formo-ops) can query
    // the SQLite file without needing write permission to create WAL `-shm` files.
    const pragmas = path === ":memory:"
      ? "PRAGMA busy_timeout=5000;"
      : "PRAGMA journal_mode=DELETE; PRAGMA synchronous=NORMAL; PRAGMA busy_timeout=5000;";
    this.db.exec(`${pragmas}
      CREATE TABLE IF NOT EXISTS product_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        day TEXT NOT NULL,
        ts INTEGER NOT NULL,
        session_id TEXT NOT NULL,
        event TEXT NOT NULL,
        reason TEXT,
        meta TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_product_events_day_event ON product_events(day, event);`);
  }

  pruneOldEvents(now = Date.now(), retentionDays = RETENTION_DAYS): number {
    const cutoffDay = dayKey(now - retentionDays * 86_400_000);
    const res = this.db
      .prepare("DELETE FROM product_events WHERE day < ?")
      .run(cutoffDay);
    return Number(res.changes ?? 0);
  }

  record(input: {
    sessionId: string;
    event: ProductEventName;
    reason?: string;
    meta?: Record<string, unknown>;
    now?: number;
  }): void {
    const ts = input.now ?? Date.now();
    const day = dayKey(ts);
    const sessionId = input.sessionId.slice(0, 64);
    const reason = input.reason ? String(input.reason).slice(0, 64) : null;
    const meta = input.meta ? JSON.stringify(input.meta).slice(0, 512) : null;
    this.db
      .prepare(
        "INSERT INTO product_events (day, ts, session_id, event, reason, meta) VALUES (?, ?, ?, ?, ?, ?)",
      )
      .run(day, ts, sessionId, input.event, reason, meta);
    this.writesSincePrune += 1;
    if (this.writesSincePrune >= PRUNE_EVERY_N_WRITES) {
      this.writesSincePrune = 0;
      this.pruneOldEvents(ts);
    }
  }

  dailySummary(days = 7, now = Date.now()): { today: DailyMetricsRow; days: DailyMetricsRow[] } {
    const clampedDays = Math.min(30, Math.max(1, Math.round(days)));
    const keys: string[] = [];
    for (let i = 0; i < clampedDays; i++) {
      keys.push(dayKey(now - i * 86_400_000));
    }
    const oldest = keys[keys.length - 1]!;

    const countRows = this.db
      .prepare(
        "SELECT day, event, COUNT(*) as cnt FROM product_events WHERE day >= ? GROUP BY day, event",
      )
      .all(oldest) as Array<{ day: string; event: string; cnt: number }>;

    const sessionRows = this.db
      .prepare(
        "SELECT day, event, session_id FROM product_events WHERE day >= ? GROUP BY day, event, session_id",
      )
      .all(oldest) as Array<{ day: string; event: string; session_id: string }>;

    const failRows = this.db
      .prepare(
        "SELECT day, COALESCE(reason, 'unknown') as reason, COUNT(*) as cnt FROM product_events WHERE day >= ? AND event = 'generate_fail' GROUP BY day, reason",
      )
      .all(oldest) as Array<{ day: string; reason: string; cnt: number }>;

    const byDay = new Map<
      string,
      {
        counts: Record<ProductEventName, number>;
        sessions: Map<ProductEventName, Set<string>>;
        failReasons: Record<string, number>;
      }
    >();

    for (const k of keys) {
      byDay.set(k, {
        counts: emptyCounts(),
        sessions: new Map(),
        failReasons: {},
      });
    }

    for (const row of countRows) {
      const bucket = byDay.get(row.day);
      if (bucket && isProductEventName(row.event)) {
        bucket.counts[row.event] = Number(row.cnt) || 0;
      }
    }

    for (const row of sessionRows) {
      const bucket = byDay.get(row.day);
      if (bucket && isProductEventName(row.event)) {
        let set = bucket.sessions.get(row.event);
        if (!set) {
          set = new Set();
          bucket.sessions.set(row.event, set);
        }
        set.add(row.session_id);
      }
    }

    for (const row of failRows) {
      const bucket = byDay.get(row.day);
      if (bucket) {
        bucket.failReasons[row.reason] = Number(row.cnt) || 0;
      }
    }

    const resultDays: DailyMetricsRow[] = keys.map((day) => {
      const bucket = byDay.get(day)!;
      const landingSet = bucket.sessions.get("landing_view") ?? new Set<string>();
      const mixStartSet = bucket.sessions.get("mix_start") ?? new Set<string>();
      const mixCompleteSet = bucket.sessions.get("mix_complete") ?? new Set<string>();
      const genSuccessSet = bucket.sessions.get("generate_success") ?? new Set<string>();
      const exportSet = bucket.sessions.get("export_click") ?? new Set<string>();

      const mixFunnelBase = new Set<string>([...landingSet, ...mixStartSet]);
      const exportFunnelBase = new Set<string>([...mixCompleteSet, ...genSuccessSet]);
      const exportHit = [...exportSet].filter((s) => exportFunnelBase.has(s)).length;

      const genTotal = bucket.counts.generate_success + bucket.counts.generate_fail;

      return {
        day,
        counts: bucket.counts,
        uniqueSessions: {
          landing: landingSet.size,
          mixStart: mixStartSet.size,
          mixComplete: mixCompleteSet.size,
          generateSuccess: genSuccessSet.size,
          exportClick: exportSet.size,
        },
        generateSuccessRate: roundRate(bucket.counts.generate_success, genTotal),
        firstMixCompletionRate: roundRate(mixCompleteSet.size, mixFunnelBase.size),
        exportRate: roundRate(exportHit || exportSet.size, exportFunnelBase.size),
        failReasons: bucket.failReasons,
      };
    });

    return { today: resultDays[0]!, days: resultDays };
  }
}
