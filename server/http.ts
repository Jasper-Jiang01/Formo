import { Budget } from "./budget.ts";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { createPlatform, storagePath } from "./platform.ts";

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

    let dbOk = true;
    let detail = "ok";
    try {
      const dbPath = storagePath(env?.ALTERA_USAGE_DB);
      if (dbPath !== ":memory:") {
        const db = new DatabaseSync(dbPath, { readOnly: true });
        try {
          db.prepare("SELECT balance FROM credit_wallets LIMIT 1").get();
          db.prepare("SELECT next_check FROM payment_orders LIMIT 1").get();
        } finally {
          db.close();
        }
      }
    } catch {
      dbOk = false;
      detail = "sqlite_unavailable";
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
  const file = options?.file ?? storagePath(env.ALTERA_USAGE_DB);
  const owned = options?.budget ? undefined : new Budget(file, env);
  const handler = createPlatform(env, { ...options, file, budget: options?.budget ?? owned });
  const prefix = "/api/v1";
  const server = createServer((req, res) => {
    if (serveHealth(req, res, { ALTERA_USAGE_DB: file })) return;
    if (!req.url?.startsWith(prefix + "/")) {
      res.writeHead(404, { "Content-Type": "application/json", "Cache-Control": "no-store" });
      res.end('{"error":"未知接口"}');
      return;
    }
    req.url = req.url.slice(prefix.length);
    handler(req, res);
  });
  server.once("close", () => owned?.close());
  return server;
}
