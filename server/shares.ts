import { randomBytes } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { DatabaseSync } from "node:sqlite";
import { Rejected } from "./budget.ts";
import type { ShareRecord, ShareStore, ShareSummary } from "./storage.ts";
import { shareRecipe, type ShareRecipe } from "../src/core/shareContract.ts";

const WEEK = 7 * 24 * 60 * 60 * 1000;
const LIMITS = { maxPerOwner: 30, maxGlobal: 2000 };
const missing = () => new Rejected(404, "分享链接不存在、已撤销或已过期");

async function readRecipe(req: IncomingMessage): Promise<ShareRecipe> {
  const parts: Buffer[] = [];
  let bytes = 0;
  for await (const part of req) {
    bytes += part.length;
    if (bytes > 16384) throw new Rejected(413, "分享内容超出限制");
    parts.push(part);
  }
  try {
    return shareRecipe.parse(JSON.parse(Buffer.concat(parts).toString("utf8")));
  } catch {
    throw new Rejected(400, "仅支持已脱敏的海报版式、颜色和参考规则");
  }
}

export class SqliteShareStore implements ShareStore {
  db: DatabaseSync;
  constructor(db: DatabaseSync) {
    this.db = db;
    db.exec(`CREATE TABLE IF NOT EXISTS shares (
      id TEXT PRIMARY KEY, owner TEXT NOT NULL, expiresAt INTEGER NOT NULL, recipe TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS shares_owner ON shares(owner, expiresAt);
    CREATE INDEX IF NOT EXISTS shares_expiry ON shares(expiresAt);`);
  }

  pruneExpired(now: number): void {
    this.db.prepare("DELETE FROM shares WHERE expiresAt <= ?").run(now);
  }

  listByOwner(owner: string): ShareSummary[] {
    return this.db
      .prepare("SELECT id, expiresAt FROM shares WHERE owner = ? ORDER BY expiresAt DESC")
      .all(owner)
      .map((row) => ({ id: String(row.id), expiresAt: Number(row.expiresAt) }));
  }

  insert(record: ShareRecord, limits: { maxPerOwner: number; maxGlobal: number }): boolean {
    const result = this.db
      .prepare(
        `INSERT INTO shares(id,owner,expiresAt,recipe)
        SELECT ?,?,?,? WHERE (SELECT count(*) FROM shares WHERE owner=?) < ?
        AND (SELECT count(*) FROM shares) < ?`,
      )
      .run(
        record.id,
        record.owner,
        record.expiresAt,
        record.recipeJson,
        record.owner,
        limits.maxPerOwner,
        limits.maxGlobal,
      );
    return Number(result.changes) > 0;
  }

  revoke(owner: string, id: string): boolean {
    const result = this.db.prepare("DELETE FROM shares WHERE owner=? AND id=?").run(owner, id);
    return Number(result.changes) > 0;
  }

  getById(id: string): ShareRecord | undefined {
    const row = this.db
      .prepare("SELECT id, owner, expiresAt, recipe FROM shares WHERE id=?")
      .get(id);
    if (!row) return undefined;
    return {
      id: String(row.id),
      owner: String(row.owner),
      expiresAt: Number(row.expiresAt),
      recipeJson: String(row.recipe),
    };
  }
}

function isShareStore(target: DatabaseSync | ShareStore): target is ShareStore {
  return typeof (target as ShareStore).pruneExpired === "function";
}

export class ShareRepository {
  store: ShareStore;
  constructor(backend: DatabaseSync | ShareStore) {
    this.store = isShareStore(backend) ? backend : new SqliteShareStore(backend);
  }

  async handle(req: IncomingMessage, url: string, user: string) {
    const post = req.method === "POST";
    const recipe = post && url === "/shares" ? await readRecipe(req) : null;
    const now = Date.now();
    await this.store.pruneExpired(now);
    if (url === "/shares") {
      if (!recipe) return await this.store.listByOwner(user);
      const id = randomBytes(16).toString("hex");
      const expiresAt = now + WEEK;
      const inserted = await this.store.insert(
        { id, owner: user, expiresAt, recipeJson: JSON.stringify(recipe) },
        LIMITS,
      );
      if (!inserted) throw new Rejected(429, "分享数量已达上限，请先撤销旧链接或稍后再试");
      return { id, expiresAt };
    }
    const id = url.match(
      post ? /^\/shares\/([a-f0-9]{32})\/revoke$/ : /^\/shares\/([a-f0-9]{32})$/,
    )?.[1];
    if (!id) throw missing();
    if (post) {
      if (!(await this.store.revoke(user, id))) throw missing();
      return { revoked: true };
    }
    const row = await this.store.getById(id);
    if (!row) throw missing();
    return {
      id,
      expiresAt: row.expiresAt,
      recipe: shareRecipe.parse(JSON.parse(row.recipeJson)),
    };
  }
}
