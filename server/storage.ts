import type { SubscriptionTierId } from "../src/core/subscriptions.ts";
import type { Usage } from "../src/core/platform.ts";
import type { Reservation } from "./budget.ts";

export type MaybePromise<T> = T | Promise<T>;

export interface BudgetRepository {
  readonly maxTask: number;
  session(raw?: string): MaybePromise<{ user: string; cookie?: string }>;
  usage(user: string, now?: number, tier?: SubscriptionTierId): MaybePromise<Usage>;
  status(user: string, id: string): MaybePromise<Record<string, unknown> | undefined>;
  getCachedResult?(user: string, id: string, hash: string): MaybePromise<Record<string, unknown> | undefined>;
  reserve(r: Reservation, now?: number): MaybePromise<void>;
  attempt(
    r: Reservation,
    model: string,
    units: number,
    ms: number,
    status: number,
    usage?: { prompt_tokens?: number; completion_tokens?: number },
  ): MaybePromise<void>;
  finish(
    r: Reservation,
    status: string,
    units: number,
    exposure: number,
    model: string,
    backup: boolean,
    result?: Record<string, unknown>,
  ): MaybePromise<void>;
}

export interface ShareRecord {
  id: string;
  owner: string;
  expiresAt: number;
  recipeJson: string;
}

export interface ShareSummary {
  id: string;
  expiresAt: number;
}

export interface ShareStore {
  pruneExpired(now: number): MaybePromise<void>;
  listByOwner(owner: string): MaybePromise<ShareSummary[]>;
  insert(
    record: ShareRecord,
    limits: { maxPerOwner: number; maxGlobal: number },
  ): MaybePromise<boolean>;
  revoke(owner: string, id: string): MaybePromise<boolean>;
  getById(id: string): MaybePromise<ShareRecord | undefined>;
}

/**
 * In-memory ShareStore for unit tests and stateless/ephemeral deployments.
 * Production multi-instance deployments can provide a Postgres/Supabase ShareStore
 * implementing the exact same async interface.
 */
export class MemoryShareStore implements ShareStore {
  private rows = new Map<string, ShareRecord>();

  pruneExpired(now: number): void {
    for (const [id, row] of this.rows) {
      if (row.expiresAt <= now) this.rows.delete(id);
    }
  }

  listByOwner(owner: string): ShareSummary[] {
    return [...this.rows.values()]
      .filter((r) => r.owner === owner)
      .sort((a, b) => b.expiresAt - a.expiresAt)
      .map(({ id, expiresAt }) => ({ id, expiresAt }));
  }

  insert(record: ShareRecord, limits: { maxPerOwner: number; maxGlobal: number }): boolean {
    if (this.rows.size >= limits.maxGlobal) return false;
    let owned = 0;
    for (const r of this.rows.values()) {
      if (r.owner === record.owner) owned += 1;
    }
    if (owned >= limits.maxPerOwner) return false;
    this.rows.set(record.id, record);
    return true;
  }

  revoke(owner: string, id: string): boolean {
    const existing = this.rows.get(id);
    if (!existing || existing.owner !== owner) return false;
    this.rows.delete(id);
    return true;
  }

  getById(id: string): ShareRecord | undefined {
    return this.rows.get(id);
  }
}
