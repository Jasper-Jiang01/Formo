import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import zlib from "node:zlib";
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

const COMPRESSIBLE_EXT = new Set([".html", ".js", ".mjs", ".css", ".json", ".svg"]);
const CACHEABLE_MEDIA_EXT = new Set([".png", ".jpg", ".jpeg", ".webp", ".svg", ".ico", ".woff2"]);
const compressedCache = new Map<string, Buffer>();
const MAX_CACHE_BYTES = 2 * 1024 * 1024;
const SECURITY_HEADERS: Record<string, string> = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
};

function getCachedCompressed(target: string, encoding: "br" | "gzip"): Buffer | null {
  const key = `${encoding}:${target}`;
  const hit = compressedCache.get(key);
  if (hit) return hit;
  const stat = fs.statSync(target);
  if (stat.size > MAX_CACHE_BYTES) return null;
  const raw = fs.readFileSync(target);
  const buf =
    encoding === "br"
      ? zlib.brotliCompressSync(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 } })
      : zlib.gzipSync(raw, { level: 6 });
  if (compressedCache.size > 200) compressedCache.clear();
  compressedCache.set(key, buf);
  return buf;
}

const apiServer = createAiServer(env);
// Keep an end-to-end run on one immutable build even if a developer rebuilds dist/.
const distDir = path.resolve(import.meta.dirname,
  env.ALTERA_BETA_TEST_BUILD === "1" ? "../runtime/beta-dist" : "../dist",
);

const server = serveDist
  ? http.createServer((req, res) => {
      const urlPath = (req.url || "/").split("?")[0] || "/";
      if (urlPath === "/healthz" || urlPath === "/readyz" || urlPath.startsWith("/api/v1/")) {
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
      const existsAsFile = Boolean(safePath && fs.existsSync(safePath) && fs.statSync(safePath).isFile());
      if (!existsAsFile && urlPath.startsWith("/assets/")) {
        res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" });
        res.end("Asset Not Found");
        return;
      }
      const target = existsAsFile && safePath
        ? safePath
        : urlPath.startsWith("/share")
          ? path.join(distDir, "share.html")
          : path.join(distDir, "index.html");
      if (!fs.existsSync(target)) {
        res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("Not Found (run npm run build first)");
        return;
      }
      const stat = fs.statSync(target);
      const ext = path.extname(target).toLowerCase();
      const isHashedAsset = target.includes(`${path.sep}assets${path.sep}`);
      const etag = `W/"${stat.size.toString(16)}-${Math.trunc(stat.mtimeMs).toString(16)}"`;
      const lastModified = stat.mtime.toUTCString();
      const cacheControl = isHashedAsset
        ? "public, max-age=31536000, immutable"
        : CACHEABLE_MEDIA_EXT.has(ext)
          ? "public, max-age=86400, stale-while-revalidate=604800"
          : "no-cache";
      const acceptEncoding = String(req.headers["accept-encoding"] || "");
      const canCompress = COMPRESSIBLE_EXT.has(ext);
      const encoding = canCompress
        ? /\bbr\b/i.test(acceptEncoding)
          ? "br"
          : /\bgzip\b/i.test(acceptEncoding)
            ? "gzip"
            : null
        : null;
      const headers: Record<string, string> = {
        ...SECURITY_HEADERS,
        "Content-Type": MIME[ext] || "application/octet-stream",
        "Cache-Control": cacheControl,
        ETag: etag,
        "Last-Modified": lastModified,
      };
      if (canCompress) headers["Vary"] = "Accept-Encoding";
      const ifNoneMatch = req.headers["if-none-match"];
      const ifModifiedSince = req.headers["if-modified-since"];
      const notModified =
        ifNoneMatch === etag ||
        (!ifNoneMatch &&
          typeof ifModifiedSince === "string" &&
          Date.parse(ifModifiedSince) >= Math.floor(stat.mtimeMs / 1000) * 1000);
      if (notModified) {
        res.writeHead(304, headers);
        res.end();
        return;
      }
      if (encoding) {
        headers["Content-Encoding"] = encoding;
      } else {
        headers["Content-Length"] = String(stat.size);
      }
      if (encoding && isHashedAsset) {
        const cached = getCachedCompressed(target, encoding);
        if (cached) {
          headers["Content-Length"] = String(cached.length);
          res.writeHead(200, headers);
          res.end(req.method === "HEAD" ? undefined : cached);
          return;
        }
      }
      res.writeHead(200, headers);
      if (req.method === "HEAD") {
        res.end();
        return;
      }
      const stream = fs.createReadStream(target);
      if (encoding === "br") {
        stream
          .pipe(zlib.createBrotliCompress({ params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 } }))
          .pipe(res);
      } else if (encoding === "gzip") {
        stream.pipe(zlib.createGzip({ level: 6 })).pipe(res);
      } else {
        stream.pipe(res);
      }
    })
  : apiServer;

server.listen(port, host, () => {
  console.log(`Altera ${serveDist ? "Web + API" : "API"} http://${host}:${port}${serveDist ? "" : "/api/v1"}`);
});
const shutdown = () => server.close();
process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
