import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { createPlatform } from "./platform.ts";

export function serveHealth(req: IncomingMessage, res: ServerResponse) {
  if (req.method !== "GET" || req.url !== "/healthz") return false;
  res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  res.end('{"ok":true}');
  return true;
}

// Mount the same API as the canvas. BYOK forwarding, local OCR and Vite
// middleware belong to the developer workstation and are deliberately absent.
export function createAiServer(
  env: Record<string, string>, options?: Parameters<typeof createPlatform>[1],
) {
  const handler = createPlatform(env, options);
  const prefix = "/api/v1";
  return createServer((req, res) => {
    if (serveHealth(req, res)) return;
    if (!req.url?.startsWith(prefix + "/")) {
      res.writeHead(404, { "Content-Type": "application/json", "Cache-Control": "no-store" });
      res.end('{"error":"未知接口"}');
      return;
    }
    req.url = req.url.slice(prefix.length);
    handler(req, res);
  });
}
