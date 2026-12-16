import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { createAiServer } from "./http.ts";
import { apiPort } from "./port.ts";

const port = apiPort(process.env.PORT || process.env.ALTERA_API_PORT);
const host = process.env.ALTERA_API_HOST?.trim() || "127.0.0.1";
const serveDist = process.env.ALTERA_SERVE_DIST === "1";
const env = Object.fromEntries(Object.entries(process.env).filter(
  (entry): entry is [string, string] => typeof entry[1] === "string",
));

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".wasm": "application/wasm",
};

const apiServer = createAiServer(env);
const distDir = path.resolve(import.meta.dirname, "../dist");

const server = serveDist
  ? http.createServer((req, res) => {
      const urlPath = (req.url || "/").split("?")[0] || "/";
      if (urlPath === "/healthz" || urlPath.startsWith("/api/v1/")) {
        apiServer.emit("request", req, res);
        return;
      }
      if (req.method !== "GET" && req.method !== "HEAD") {
        res.writeHead(405, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("Method Not Allowed");
        return;
      }
      const rel = urlPath === "/" ? "index.html" : urlPath.replace(/^\/+/, "");
      const candidate = path.resolve(distDir, rel);
      const safePath = candidate.startsWith(distDir + path.sep) ? candidate : null;
      const target =
        safePath && fs.existsSync(safePath) && fs.statSync(safePath).isFile()
          ? safePath
          : urlPath.startsWith("/share")
            ? path.join(distDir, "share.html")
            : path.join(distDir, "index.html");
      if (!fs.existsSync(target)) {
        res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("Not Found (run npm run build first)");
        return;
      }
      const ext = path.extname(target).toLowerCase();
      const isHashedAsset = target.includes(`${path.sep}assets${path.sep}`);
      res.writeHead(200, {
        "Content-Type": MIME[ext] || "application/octet-stream",
        "Cache-Control": isHashedAsset ? "public, max-age=31536000, immutable" : "no-cache",
      });
      if (req.method === "HEAD") {
        res.end();
        return;
      }
      fs.createReadStream(target).pipe(res);
    })
  : apiServer;

server.listen(port, host, () => {
  console.log(`Altera ${serveDist ? "Web + API" : "API"} http://${host}:${port}${serveDist ? "" : "/api/v1"}`);
});
const shutdown = () => server.close();
process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
