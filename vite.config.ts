import { apiPort } from "./server/port.ts";
import { serializeRequest } from "./server/requestBody.ts";
import { createPlatform } from "./server/platform.ts";
import { serveHealth } from "./server/http.ts";
import { defineConfig, loadEnv, type Connect, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";

import { isLocalBaseUrl } from "./src/core/aiConfig.ts";
import { localVision } from "./server/vision.ts";
import { handleAssetFetch } from "./server/assetFetch.ts";
import { resolveEnvApiKey } from "./server/modelKeys.ts";

function createAiProxyMiddleware(env: Record<string, string>): Connect.NextHandleFunction {
  return async (req, res) => {
    if (req.method !== "POST") {
      res.statusCode = 405;
      res.end("Method Not Allowed");
      return;
    }
    const controller = new AbortController();
    res.once("close", () => controller.abort());
    try {
      if (req.headers.origin && new URL(req.headers.origin).host !== req.headers.host) {
        res.statusCode = 403;
        res.end("Origin mismatch");
        return;
      }
      if (!/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(req.headers.host || "")) {
        res.statusCode = 403;
        res.end("开发者代理仅限本机");
        return;
      }
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 12 * 1024 * 1024) {
          res.statusCode = 413;
          res.end("Payload too large");
          return;
        }
        chunks.push(chunk);
      }
      const raw = Buffer.concat(chunks).toString("utf8");
      const {
        baseUrl,
        endpointPath = "/chat/completions",
        apiKey,
        body,
      } = JSON.parse(raw) as {
        baseUrl?: string;
        endpointPath?: string;
        apiKey?: string;
        body?: unknown;
      };
      if (!baseUrl || typeof baseUrl !== "string") {
        res.statusCode = 400;
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.end(JSON.stringify({ error: "缺少模型接口地址 baseUrl" }));
        return;
      }
      const url = new URL(baseUrl.trim());
      if (
        !["https:", "http:"].includes(url.protocol) ||
        url.username ||
        url.password ||
        url.search ||
        url.hash ||
        !["/chat/completions", "/images/generations", "/images/edits"].includes(endpointPath)
      ) {
        res.statusCode = 400;
        res.end("Invalid model endpoint");
        return;
      }
      const cleanBase = url.href.replace(/\/+$/, "");
      const targetUrl = cleanBase + endpointPath;
      const effectiveKey =
        (apiKey || "").trim() ||
        (env.ALTERA_PLATFORM_ENABLED === "1" ? "" : resolveEnvApiKey(cleanBase, env).trim());

      if (!effectiveKey && !isLocalBaseUrl(cleanBase)) {
        res.statusCode = 401;
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.end(
          JSON.stringify({
            error: "未配置 API Key：请点击右上角「模型」填写密钥，或切换为本地 Ollama",
          }),
        );
        return;
      }

      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (effectiveKey) headers.Authorization = `Bearer ${effectiveKey}`;

      const startedAt = Date.now();
      const requestBody = serializeRequest(endpointPath, body, headers);
      const upstreamTimeoutMs = endpointPath.startsWith("/images/") ? 175000 : 85000;
      const upstream = await fetch(targetUrl, {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.any([
          controller.signal,
          AbortSignal.timeout(upstreamTimeoutMs),
        ]),
        headers,
        body: requestBody,
      });
      const text = await upstream.text();
      if (!upstream.ok) {
        console.warn(
          `[ai-proxy] ${upstream.status} ${url.hostname}${endpointPath} (${Date.now() - startedAt}ms)`,
        );
      }
      res.statusCode = upstream.status;
      res.setHeader(
        "Content-Type",
        upstream.headers.get("content-type") || "application/json; charset=utf-8",
      );
      res.end(text);
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      console.warn(`[ai-proxy] failed: ${detail}`);
      res.statusCode = 502;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(
        JSON.stringify({
          error: `无法连接模型服务: ${detail}`,
        }),
      );
    }
  };
}

/**
 * 通用 BYOK / 本地模型转发中间件：
 * 浏览器只请求同源 POST /api/ai-proxy，由 Vite 开发/预览服务代发到任意 OpenAI 兼容端点，
 * 避免调用本机 Ollama / LM Studio 或云端模型接口时触发 CORS 拦截。
 */
function alteraAiProxy(env: Record<string, string>): Plugin {
  const middleware = createAiProxyMiddleware(env);
  const platform = env.ALTERA_USE_API_SERVICE === "1" ? null : createPlatform(env);
  const mountPlatform = (middlewares: Connect.Server) => {
    if (!platform) return;
    middlewares.use((req, res, next) => {
      if (!serveHealth(req, res)) next();
    });
    middlewares.use("/api/v1", platform);
  };
  return {
    name: "altera-ai-proxy",
    configureServer(server) {
      mountPlatform(server.middlewares);
      server.middlewares.use("/api/vision", localVision);
      server.middlewares.use("/api/asset-fetch", (req, res) => {
        void handleAssetFetch(req, res);
      });
      server.middlewares.use("/api/ai-proxy", middleware);
    },
    configurePreviewServer(server) {
      mountPlatform(server.middlewares);
      server.middlewares.use("/api/vision", localVision);
      server.middlewares.use("/api/asset-fetch", (req, res) => {
        void handleAssetFetch(req, res);
      });
      server.middlewares.use("/api/ai-proxy", middleware);
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const proxy = env.ALTERA_USE_API_SERVICE === "1"
    ? { "^/(api/v1/|healthz$)": { target: "http://127.0.0.1:" + apiPort(env.ALTERA_API_PORT), changeOrigin: false } }
    : undefined;
  return {
    plugins: [react(), tailwindcss(), alteraAiProxy(env)],
    publicDir: "public-assets",
    resolve: {
      alias: {
        "@core": path.resolve(import.meta.dirname, "src/core"),
        "@": path.resolve(import.meta.dirname, "src"),
      },
    },
    preview: { proxy },
    server: {
      proxy,
      fs: {
        deny: [".env", ".env.*", "*.{crt,pem}", "**/.git/**", "**/runtime/**", "**/*.sqlite*"],
      },
      host: "127.0.0.1",
      port: 5179,
    },
    build: {
      target: "es2022",
      sourcemap: env.ALTERA_BUILD_SOURCEMAPS === "1",
      rolldownOptions: {
        input: {
          index: path.resolve(import.meta.dirname, "index.html"),
          share: path.resolve(import.meta.dirname, "share.html"),
          website: path.resolve(import.meta.dirname, "website.html"),
        },
        output: {
          codeSplitting: {
            groups: [
              { name: "vendor-react", test: /node_modules\/(react|react-dom|scheduler)/ },
              { name: "vendor-xyflow", test: /node_modules\/(@xyflow|d3-)/ },
              { name: "vendor-ui", test: /node_modules\/(@radix-ui|lucide-react|zustand|motion|framer-motion)/ },
              { name: "vendor-core", test: /node_modules\/(zod|idb|culori|zundo)/ },
            ],
          },
        },
      },
    },
  };
});
