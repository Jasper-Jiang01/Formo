import fs from "node:fs";
import path from "node:path";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { createPlatform } from "./platform.ts";

export function serveHealth(
  req: IncomingMessage,
  res: ServerResponse,
  env?: Record<string, string>,
) {
  if (req.method !== "GET") return false;
  if (req.url === "/healthz") {
    res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    res.end('{"ok":true}');
    return true;
  }
  if (req.url === "/readyz") {
    const dbPath = env?.ALTERA_USAGE_DB?.trim() || path.resolve(process.cwd(), "runtime/usage.sqlite");
    let dbOk = true;
    let detail = "ok";
    try {
      if (dbPath !== ":memory:" && fs.existsSync(dbPath)) {
        const db = new DatabaseSync(dbPath, { readOnly: true });
        try {
          db.prepare("SELECT 1").get();
        } finally {
          db.close();
        }
      }
    } catch (err) {
      dbOk = false;
      detail = err instanceof Error ? err.message : "sqlite_unavailable";
    }
    res.writeHead(dbOk ? 200 : 503, {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    });
    res.end(JSON.stringify({ ok: dbOk, db: dbOk ? "ok" : "error", detail }));
    return true;
  }
  return false;
}

// Mount the same API as the canvas. BYOK forwarding, local OCR and Vite
// middleware belong to the developer workstation and are deliberately absent.
export function createAiServer(
  env: Record<string, string>, options?: Parameters<typeof createPlatform>[1],
) {
  const handler = createPlatform(env, options);
  const prefix = "/api/v1";
  return createServer((req, res) => {
    if (serveHealth(req, res, env)) return;
    if (!req.url?.startsWith(prefix + "/")) {
      res.writeHead(404, { "Content-Type": "application/json", "Cache-Control": "no-store" });
      res.end('{"error":"未知接口"}');
      return;
    }
    req.url = req.url.slice(prefix.length);
    handler(req, res);
  });
}
