/**
 * 零依赖本地开发服务器：
 * 1. 直接为浏览器提供 public/ 静态资源；
 * 2. 利用 Node 22 内置 stripTypeScriptTypes 实时将 src/features/exploration/*.ts 转译为浏览器原生 ESM；
 * 3. 提供 /api/llm 代理，避免浏览器直连本机 Ollama / LM Studio / Qwen3-4B 时触发 CORS 拦截。
 */

import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripTypeScriptTypes } from 'node:module';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const PORT = Number(process.env.PORT || 5178);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
};

function safeResolve(rootDir, urlPath) {
  const clean = decodeURIComponent(urlPath.split('?')[0]);
  const target = path.resolve(rootDir, '.' + clean);
  if (!target.startsWith(rootDir)) {
    return null;
  }
  return target;
}

async function handleLlmProxy(req, res) {
  let rawBody = '';
  for await (const chunk of req) {
    rawBody += chunk;
  }

  let payload;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: '无效的 JSON 请求体' }));
    return;
  }

  const { baseUrl, apiKey, body } = payload;
  if (!baseUrl || typeof baseUrl !== 'string') {
    res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: '缺少模型接口地址 baseUrl' }));
    return;
  }

  const endpoint = `${baseUrl.replace(/\/$/, '')}/chat/completions`;
  const headers = { 'Content-Type': 'application/json' };
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }

  try {
    const upstream = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });
    const text = await upstream.text();
    res.writeHead(upstream.status, {
      'Content-Type': upstream.headers.get('content-type') || 'application/json; charset=utf-8',
    });
    res.end(text);
  } catch (err) {
    res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(
      JSON.stringify({
        error: `无法连接模型服务 (${endpoint}): ${err instanceof Error ? err.message : String(err)}`,
      })
    );
  }
}

const server = http.createServer(async (req, res) => {
  const method = req.method || 'GET';
  const reqUrl = req.url || '/';

  if (method === 'POST' && reqUrl.startsWith('/api/llm')) {
    await handleLlmProxy(req, res);
    return;
  }

  if (method !== 'GET' && method !== 'HEAD') {
    res.writeHead(405);
    res.end('Method Not Allowed');
    return;
  }

  try {
    // 1) 实时剥离 TypeScript 类型，直接提供真实 M1 核心引擎模块
    if (reqUrl.startsWith('/src/')) {
      const filePath = safeResolve(REPO_ROOT, reqUrl);
      if (!filePath || !filePath.endsWith('.ts')) {
        res.writeHead(404);
        res.end('Not Found');
        return;
      }
      const tsSource = await fs.readFile(filePath, 'utf8');
      const jsSource = stripTypeScriptTypes(tsSource, { mode: 'strip' });
      res.writeHead(200, {
        'Content-Type': 'application/javascript; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end(jsSource);
      return;
    }

    // 2) 静态资源（public/）
    const publicDir = path.join(__dirname, 'public');
    const cleanPath = reqUrl === '/' ? '/index.html' : reqUrl;
    const filePath = safeResolve(publicDir, cleanPath);
    if (!filePath) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }

    const content = await fs.readFile(filePath);
    const ext = path.extname(filePath);
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': 'no-store',
    });
    res.end(content);
  } catch (err) {
    if (err && typeof err === 'object' && 'code' in err && err.code === 'ENOENT') {
      res.writeHead(404);
      res.end('Not Found');
      return;
    }
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(err instanceof Error ? err.stack || err.message : String(err));
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`AI Canvas Exploration M1 running at http://127.0.0.1:${PORT}`);
});
