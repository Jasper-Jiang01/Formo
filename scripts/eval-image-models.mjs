#!/usr/bin/env node
/**
 * Altera 生图模型横向评测脚本（支持主图 + 情绪板多图对比）
 *
 * 用法示例：
 *   npm run eval:images -- \
 *     --source ./path/to/main-page.png \
 *     --style ./path/to/moodboard-ref.png \
 *     --prompt "参考情绪版的页面结构，修改参考页面的风格"
 *
 * 自动读取 .env.local / 环境变量中已配置的厂商 Key：
 *   - ARK_API_KEY         -> 火山方舟 Seedream 4.0（支持多图参考）
 *   - SILICONFLOW_API_KEY -> 硅基流动 Qwen-Image-Edit-2509（单图编辑，低成本）
 *   - OPENAI_API_KEY      -> OpenAI gpt-image-1（高质量精修）
 *
 * 输出：
 *   eval-out/<timestamp>/report.html  （可视化并排对比页 + 各档位 .env 推荐配置）
 */

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { imageInstruction, inferScope } from "../src/core/imageTask.ts";
import {
  adaptImagePayload,
  buildOpenRouterImagePayload,
  decodeBase64DataUrl,
  extractOpenRouterImage,
  isOpenRouterImageEndpoint,
  supportsMultiImageModel,
} from "../src/core/ai/providerAdapters.ts";
import { resolveEnvApiKey } from "../server/modelKeys.ts";

function parseArgs(argv) {
  const args = { styles: [], prompt: "参考情绪版的页面结构，修改参考页面的风格", out: "" };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === "--source" && argv[i + 1]) args.source = argv[++i];
    else if (k === "--style" && argv[i + 1]) args.styles.push(argv[++i]);
    else if (k === "--prompt" && argv[i + 1]) args.prompt = argv[++i];
    else if (k === "--out" && argv[i + 1]) args.out = argv[++i];
    else if (k === "--help" || k === "-h") args.help = true;
  }
  return args;
}

function fileToDataUrl(filePath) {
  const buf = readFileSync(filePath);
  const ext = path.extname(filePath).toLowerCase();
  const mime =
    ext === ".jpg" || ext === ".jpeg"
      ? "image/jpeg"
      : ext === ".webp"
        ? "image/webp"
        : "image/png";
  return `data:${mime};base64,${buf.toString("base64")}`;
}

function dataUrlToBuffer(dataUrl) {
  const m = dataUrl.match(/^data:image\/([a-zA-Z0-9+.-]+);base64,(.+)$/);
  if (!m) return null;
  const ext = m[1] === "jpeg" ? "jpg" : m[1];
  return { ext, buf: Buffer.from(m[2], "base64") };
}

function escHtml(s) {
  return String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

const CANDIDATES = [
  {
    id: "or-fast",
    provider: "OpenRouter",
    baseUrl: "https://openrouter.ai/api/v1",
    model: process.env.ALTERA_OR_EDIT_FAST || "google/gemini-2.5-flash-image",
    recommendedTier: "fast",
    recommendedUnits: 4,
    envSlot: "ALTERA_OR_EDIT_FAST",
  },
  {
    id: "or-balanced",
    provider: "OpenRouter",
    baseUrl: "https://openrouter.ai/api/v1",
    model: process.env.ALTERA_OR_EDIT_BALANCED || "black-forest-labs/flux.2-pro",
    recommendedTier: "balanced",
    recommendedUnits: 6,
    envSlot: "ALTERA_OR_EDIT_BALANCED",
  },
  {
    id: "or-high",
    provider: "OpenRouter",
    baseUrl: "https://openrouter.ai/api/v1",
    model: process.env.ALTERA_OR_EDIT_HIGH || "openai/gpt-5-image",
    recommendedTier: "high",
    recommendedUnits: 10,
    envSlot: "ALTERA_OR_EDIT_HIGH",
  },
  {
    id: "sf",
    provider: "硅基流动",
    baseUrl: "https://api.siliconflow.cn/v1",
    model: process.env.ALTERA_SF_EDIT_FAST || "Qwen/Qwen-Image-Edit-2509",
    recommendedTier: "fast",
    recommendedUnits: 3,
    envSlot: "ALTERA_SF_EDIT_FAST",
  },
  {
    id: "ark-balanced",
    provider: "火山方舟",
    baseUrl: "https://ark.cn-beijing.volces.com/api/v3",
    model: process.env.ALTERA_ARK_EDIT_BALANCED || "doubao-seedream-4-0-250828",
    recommendedTier: "balanced",
    recommendedUnits: 5,
    envSlot: "ALTERA_ARK_EDIT_BALANCED",
  },
  {
    id: "ark-high",
    provider: "火山方舟",
    baseUrl: "https://ark.cn-beijing.volces.com/api/v3",
    model: process.env.ALTERA_ARK_EDIT_HIGH || "doubao-seedream-5-0-pro-260628",
    recommendedTier: "high",
    recommendedUnits: 8,
    envSlot: "ALTERA_ARK_EDIT_HIGH",
  },
  {
    id: "openai",
    provider: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    model: process.env.ALTERA_OPENAI_EDIT_HIGH || "gpt-image-1",
    recommendedTier: "high",
    recommendedUnits: 10,
    envSlot: "ALTERA_OPENAI_EDIT_HIGH",
  },
];

async function runCandidate(candidate, apiKey, sourceDataUrl, styleDataUrls, promptText) {
  const multiImage = supportsMultiImageModel(candidate.baseUrl, candidate.model);
  const scope = inferScope(promptText);
  const finalPrompt = imageInstruction(promptText, scope, Boolean(sourceDataUrl), 0, {
    styleRefCount: styleDataUrls.length,
    styleRefScopes: styleDataUrls.map(() => "只作参考 · 构图 · 配色"),
    multiImageSupported: multiImage,
  });

  const isOr = isOpenRouterImageEndpoint(candidate.baseUrl);
  const images = [];
  if (sourceDataUrl) images.push(sourceDataUrl);
  if (multiImage && styleDataUrls.length) images.push(...styleDataUrls);

  const body = isOr
    ? buildOpenRouterImagePayload(candidate.model, finalPrompt, images)
    : adaptImagePayload(candidate.baseUrl, candidate.model, {
        model: candidate.model,
        prompt: finalPrompt,
        ...(sourceDataUrl
          ? { image: multiImage && styleDataUrls.length ? [sourceDataUrl, ...styleDataUrls] : sourceDataUrl }
          : {}),
      }).body;
  const endpoint = `${candidate.baseUrl.replace(/\/+$/, "")}${isOr ? "/chat/completions" : "/images/generations"}`;
  const t0 = performance.now();
  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
        ...(isOr ? { "X-Title": "Altera Studio" } : {}),
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(120000),
    });
    const latencyMs = Math.round(performance.now() - t0);
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        ...candidate,
        multiImage,
        ok: false,
        latencyMs,
        error: json?.error?.message || `HTTP ${res.status}`,
      };
    }
    const first = json?.images?.[0] || json?.data?.[0] || extractOpenRouterImage(json);
    let outputDataUrl = "";
    if (typeof first?.b64_json === "string" && first.b64_json.trim()) {
      outputDataUrl = decodeBase64DataUrl(first.b64_json);
    } else if (typeof first?.url === "string") {
      const imgRes = await fetch(first.url, { signal: AbortSignal.timeout(30000) });
      const buf = Buffer.from(await imgRes.arrayBuffer());
      const mime = imgRes.headers.get("content-type") || "image/png";
      outputDataUrl = `data:${mime};base64,${buf.toString("base64")}`;
    }
    if (!outputDataUrl) {
      return { ...candidate, multiImage, ok: false, latencyMs, error: "模型未返回有效图片" };
    }
    return { ...candidate, multiImage, ok: true, latencyMs, outputDataUrl };
  } catch (err) {
    return {
      ...candidate,
      multiImage,
      ok: false,
      latencyMs: Math.round(performance.now() - t0),
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(
      [
        "用法：npm run eval:images -- --source <主图路径> [--style <情绪板图路径> ...] [--prompt <改版要求>]",
        "示例：npm run eval:images -- --source ./main.png --style ./ref1.png --prompt \"参考情绪版的页面结构，修改参考页面的风格\"",
      ].join("\n"),
    );
    return;
  }

  const active = CANDIDATES.map((c) => ({
    candidate: c,
    key: resolveEnvApiKey(c.baseUrl, process.env).trim(),
  })).filter((x) => x.key);

  if (!active.length) {
    console.error(
      "未检测到任何生图厂商 API Key。请在 .env.local 中配置 ARK_API_KEY / SILICONFLOW_API_KEY / OPENAI_API_KEY 后重试。",
    );
    process.exit(1);
  }

  const sourceDataUrl = args.source ? fileToDataUrl(args.source) : undefined;
  const styleDataUrls = args.styles.slice(0, 3).map(fileToDataUrl);
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const outDir = path.resolve(args.out || path.join("eval-out", stamp));
  mkdirSync(outDir, { recursive: true });

  console.log(`\n开始并排评测 ${active.length} 个生图模型…`);
  console.log(`需求：${args.prompt}`);
  if (args.source) console.log(`主图：${args.source}`);
  if (args.styles.length) console.log(`情绪板参考：${args.styles.join(", ")}`);

  const results = await Promise.all(
    active.map(({ candidate, key }) =>
      runCandidate(candidate, key, sourceDataUrl, styleDataUrls, args.prompt),
    ),
  );

  const cardsHtml = results
    .map((r) => {
      let fileTag = "";
      if (r.ok && r.outputDataUrl) {
        const parsed = dataUrlToBuffer(r.outputDataUrl);
        if (parsed) {
          const fname = `${r.id}-${r.model.replace(/[^a-zA-Z0-9._-]+/g, "_")}.${parsed.ext}`;
          writeFileSync(path.join(outDir, fname), parsed.buf);
          fileTag = `<img src="./${escHtml(fname)}" alt="${escHtml(r.model)}" />`;
        }
      }
      const statusLine = r.ok
        ? `<span class="ok">成功 · ${(r.latencyMs / 1000).toFixed(1)}s</span>`
        : `<span class="err">失败 · ${escHtml(r.error || "未知错误")}</span>`;
      return `
      <article class="card">
        <header>
          <div>
            <h3>${escHtml(r.provider)} · ${escHtml(r.model)}</h3>
            <p class="meta">推荐档位：<b>${escHtml(r.recommendedTier)}</b>（${r.recommendedUnits} 点/张） · ${
              r.multiImage ? "支持情绪板多图输入" : "仅单图输入"
            }</p>
          </div>
          ${statusLine}
        </header>
        <div class="stage">${fileTag || `<div class="empty">${escHtml(r.error || "无成图")}</div>`}</div>
        <pre class="env">${escHtml(r.envSlot)}=${escHtml(r.model)}
${escHtml(r.envSlot)}_UNITS=${r.recommendedUnits}</pre>
      </article>`;
    })
    .join("\n");

  const refImagesHtml = [
    sourceDataUrl
      ? `<figure><img src="${sourceDataUrl}" alt="主图" /><figcaption>主图（Image 1）</figcaption></figure>`
      : "",
    ...styleDataUrls.map(
      (url, i) =>
        `<figure><img src="${url}" alt="情绪板 ${i + 1}" /><figcaption>情绪板参考（Image ${i + 2}）</figcaption></figure>`,
    ),
  ]
    .filter(Boolean)
    .join("");

  const html = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<title>Altera 生图模型横向评测报告</title>
<style>
  body { margin: 0; padding: 28px; background: #090908; color: #eeeeec; font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif; }
  h1 { margin: 0 0 8px; font-size: 20px; }
  .prompt { color: #b5b3ad; margin: 0 0 20px; font-size: 13px; }
  .refs { display: flex; gap: 16px; flex-wrap: wrap; margin-bottom: 24px; }
  .refs figure { margin: 0; width: 220px; background: #191918; border: 1px solid rgba(250,250,242,.12); border-radius: 12px; overflow: hidden; }
  .refs img { width: 100%; height: auto; display: block; }
  .refs figcaption { padding: 8px 10px; font-size: 12px; color: #b5b3ad; }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap: 18px; align-items: start; }
  .card { background: #191918; border: 1px solid rgba(250,250,242,.12); border-radius: 16px; overflow: hidden; }
  .card header { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; padding: 14px 16px; border-bottom: 1px solid rgba(250,250,242,.1); }
  .card h3 { margin: 0; font-size: 14px; }
  .meta { margin: 4px 0 0; font-size: 12px; color: #b5b3ad; }
  .ok { color: #1fd8a4; font-size: 12px; white-space: nowrap; }
  .err { color: #fb7185; font-size: 12px; white-space: nowrap; }
  .stage { background: #141413; }
  .stage img { width: 100%; height: auto; display: block; }
  .empty { padding: 40px 16px; text-align: center; color: #7c7b74; font-size: 12px; }
  .env { margin: 0; padding: 12px 16px; font-size: 11.5px; color: #23afd0; background: #10100f; border-top: 1px solid rgba(250,250,242,.1); overflow-x: auto; }
</style>
</head>
<body>
  <h1>Altera 生图模型横向评测报告</h1>
  <p class="prompt">测试需求：${escHtml(args.prompt)}</p>
  ${refImagesHtml ? `<section class="refs">${refImagesHtml}</section>` : ""}
  <section class="grid">${cardsHtml}</section>
</body>
</html>`;

  const reportPath = path.join(outDir, "report.html");
  writeFileSync(reportPath, html, "utf8");

  console.log("\n评测完成：");
  for (const r of results) {
    console.log(
      ` - [${r.recommendedTier}] ${r.provider} / ${r.model}: ${
        r.ok ? `成功 (${(r.latencyMs / 1000).toFixed(1)}s)` : `失败 (${r.error})`
      }`,
    );
  }
  console.log(`\n对比报告已生成：${reportPath}\n`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
