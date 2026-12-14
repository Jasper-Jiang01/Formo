import { randomBytes } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { DatabaseSync } from "node:sqlite";
import { Rejected } from "./budget.ts";
import { shareRecipe, type ShareRecipe } from "../src/core/shareContract.ts";

const WEEK = 7 * 24 * 60 * 60 * 1000;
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

export class ShareRepository {
  db: DatabaseSync;
  constructor(db: DatabaseSync) {
    this.db = db;
    db.exec(`CREATE TABLE IF NOT EXISTS shares (
      id TEXT PRIMARY KEY, owner TEXT NOT NULL, expiresAt INTEGER NOT NULL, recipe TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS shares_owner ON shares(owner, expiresAt);
    CREATE INDEX IF NOT EXISTS shares_expiry ON shares(expiresAt);`);
  }

  async handle(req: IncomingMessage, url: string, user: string) {
    const post = req.method === "POST";
    const recipe = post && url === "/shares" ? await readRecipe(req) : null;
    const now = Date.now();
    const db = this.db;
    db.prepare("DELETE FROM shares WHERE expiresAt <= ?").run(now);
    if (url === "/shares") {
      if (!recipe) return db.prepare(
        "SELECT id, expiresAt FROM shares WHERE owner = ? ORDER BY expiresAt DESC",
      ).all(user);
      const id = randomBytes(16).toString("hex");
      const expiresAt = now + WEEK;
      const result = db.prepare(`INSERT INTO shares(id,owner,expiresAt,recipe)
        SELECT ?,?,?,? WHERE (SELECT count(*) FROM shares WHERE owner=?) < 30
        AND (SELECT count(*) FROM shares) < 2000`)
        .run(id, user, expiresAt, JSON.stringify(recipe), user);
      if (!result.changes) throw new Rejected(429, "分享数量已达上限，请先撤销旧链接或稍后再试");
      return { id, expiresAt };
    }
    const id = url.match(post ? /^\/shares\/([a-f0-9]{32})\/revoke$/ : /^\/shares\/([a-f0-9]{32})$/)?.[1];
    if (!id) throw missing();
    if (post) {
      if (!db.prepare("DELETE FROM shares WHERE owner=? AND id=?").run(user, id).changes)
        throw missing();
      return { revoked: true };
    }
    const row = db.prepare("SELECT expiresAt,recipe FROM shares WHERE id=?").get(id);
    if (!row) throw missing();
    return { id, expiresAt: row.expiresAt, recipe: shareRecipe.parse(JSON.parse(String(row.recipe))) };
  }
}
