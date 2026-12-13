import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";

/**
 * 通用 BYOK / 本地模型转发中间件：
 * 浏览器只请求同源 POST /api/ai-proxy，由 Vite 开发服务代发到任意 OpenAI 兼容端点，
 * 避免调用本机 Ollama / LM Studio 或云端模型接口时触发 CORS 拦截。
 */
function alteraAiProxy(): Plugin {
  return {
    name: "altera-ai-proxy",
    configureServer(server) {
      server.middlewares.use("/api/ai-proxy", async (req, res) => {
        if (req.method !== "POST") {
          res.statusCode = 405;
          res.end("Method Not Allowed");
          return;
        }
        let raw = "";
        for await (const chunk of req) raw += chunk;
        try {
          const { baseUrl, endpointPath = "/chat/completions", apiKey, body } = JSON.parse(raw) as {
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
          const cleanBase = baseUrl.replace(/\/+$/, "");
          const cleanPath = endpointPath.startsWith("/") ? endpointPath : `/${endpointPath}`;
          const targetUrl = `${cleanBase}${cleanPath}`;
          const headers: Record<string, string> = { "Content-Type": "application/json" };
          if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

          const upstream = await fetch(targetUrl, {
            method: "POST",
            headers,
            body: JSON.stringify(body),
          });
          const text = await upstream.text();
          res.statusCode = upstream.status;
          res.setHeader(
            "Content-Type",
            upstream.headers.get("content-type") || "application/json; charset=utf-8",
          );
          res.end(text);
        } catch (err) {
          res.statusCode = 502;
          res.setHeader("Content-Type", "application/json; charset=utf-8");
          res.end(
            JSON.stringify({
              error: `无法连接模型服务: ${err instanceof Error ? err.message : String(err)}`,
            }),
          );
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), alteraAiProxy()],
  publicDir: "public-assets",
  resolve: {
    alias: {
      "@core": path.resolve(import.meta.dirname, "src/core"),
      "@": path.resolve(import.meta.dirname, "src"),
    },
  },
  server: {
    host: "127.0.0.1",
    port: 5179,
  },
  build: {
    target: "es2022",
    sourcemap: true,
  },
});
