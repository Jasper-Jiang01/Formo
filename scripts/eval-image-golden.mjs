#!/usr/bin/env node
/**
 * Altera / Formo 18-Case 多品类生图回归评测脚本
 *
 * 用法：
 *   1. 离线快速回归（零 API 消耗，校验 18x3=54 个 VisualSpec 编译与不变量 + 生成 HTML 矩阵报告）：
 *      npm run eval:golden:images -- --dry-run
 *
 *   2. 真实云端生图回归（读取 .env.local 的模型 Key，可按 tier/case 过滤）：
 *      npm run eval:golden:images -- --live --tier 1 --directions 1
 *      npm run eval:golden:images -- --live --case t2-14-3d-frosted-glass --directions 3
 */

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildThreeDirectionSpecs, compileVisualSpecPrompt } from "../src/core/visualSpec.ts";
import {
  buildImageQaSystemPrompt,
  buildRetryPromptAdjustment,
  countHardPasses,
  imageQaSchema,
  pickBestQaCandidate,
  shouldRetryImageQa,
} from "../src/core/ai/imageQaGate.ts";
import { extractJsonObject, extractMessageText } from "../src/core/ai/jsonParse.ts";
import {
  adaptImagePayload,
  buildOpenRouterImagePayload,
  decodeBase64DataUrl,
  extractOpenRouterImage,
  isOpenRouterImageEndpoint,
} from "../src/core/ai/providerAdapters.ts";
import { resolveEnvApiKey } from "../server/modelKeys.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const suitePath = path.resolve(__dirname, "../evals/image-golden-18.json");
const suite = JSON.parse(readFileSync(suitePath, "utf8"));

function parseArgs(argv) {
  const args = {
    live: false,
    dryRun: false,
    qa: false,
    tier: "all",
    caseId: "",
    directions: 3,
    out: "",
  };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === "--live") args.live = true;
    else if (k === "--dry-run") args.dryRun = true;
    else if (k === "--qa") args.qa = true;
    else if (k === "--tier" && argv[i + 1]) args.tier = argv[++i];
    else if (k === "--case" && argv[i + 1]) args.caseId = argv[++i];
    else if (k === "--directions" && argv[i + 1]) args.directions = Math.max(1, Math.min(3, Number(argv[++i]) || 3));
    else if (k === "--out" && argv[i + 1]) args.out = argv[++i];
  }
  if (!args.live) args.dryRun = true;
  return args;
}

function escHtml(s) {
  return String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function ratioToSize(ratio) {
  if (ratio === "16:9") return "1280x720";
  if (ratio === "9:16") return "720x1280";
  if (ratio === "3:4" || ratio === "4:5") return "768x1024";
  return "1024x1024";
}

function resolveDefaultLiveCandidate() {
  const candidates = [
    {
      provider: "OpenRouter",
      baseUrl: "https://openrouter.ai/api/v1",
      model: process.env.ALTERA_OR_EDIT_FAST || "google/gemini-2.5-flash-image",
    },
    {
      provider: "火山方舟",
      baseUrl: "https://ark.cn-beijing.volces.com/api/v3",
      model: process.env.ALTERA_ARK_EDIT_BALANCED || "doubao-seedream-4-0-250828",
    },
    {
      provider: "OpenAI",
      baseUrl: "https://api.openai.com/v1",
      model: process.env.ALTERA_OPENAI_EDIT_HIGH || "gpt-image-1",
    },
  ];
  for (const c of candidates) {
    const key = resolveEnvApiKey(c.baseUrl, process.env).trim();
    if (key) return { ...c, key };
  }
  return null;
}

function validateCompiledDirection(c, spec, compiled) {
  const issues = [];
  if (!compiled.prompt.includes(c.input.subject)) {
    issues.push("prompt missing locked subject");
  }
  if (c.domain === "poster" && !compiled.prompt.includes("Do not add any text")) {
    issues.push("poster background must forbid baked text");
  }
  if (c.domain === "visual_3d") {
    if (spec.locks.cameraProjection && !compiled.prompt.includes("Camera:")) {
      issues.push("3D spec missing requested camera projection lock");
    }
    if (!compiled.prompt.includes("Material:")) issues.push("3D spec missing material preset");
    if (spec.locks.backdropIsolation && !compiled.prompt.includes("isolated on clean uncluttered solid studio background")) {
      issues.push("3D icon/cutout spec missing backdrop isolation");
    }
  }
  if (c.domain === "ui_page" && !spec.locks.allowDeviceMockup) {
    if (!compiled.prompt.includes("Strictly flat 2D orthographic UI view")) {
      issues.push("UI spec missing flat 2D orthographic guard");
    }
    if (!compiled.negativePrompt.includes("angled laptop photo")) {
      issues.push("UI negative prompt missing angled laptop guard");
    }
  }
  if (!compiled.intentBanner.startsWith("锁定：")) {
    issues.push("intentBanner missing structured lock summary");
  }
  return issues;
}

function resolveDefaultVlmCandidate() {
  const candidates = [
    {
      baseUrl: "https://openrouter.ai/api/v1",
      model: process.env.ALTERA_OR_VISION_MODEL || "google/gemini-2.5-flash",
    },
    {
      baseUrl: "https://api.openai.com/v1",
      model: process.env.ALTERA_OPENAI_VISION_MODEL || "gpt-4o-mini",
    },
  ];
  for (const c of candidates) {
    const key = resolveEnvApiKey(c.baseUrl, process.env).trim();
    if (key) return { ...c, key };
  }
  return null;
}

async function runLiveVlmQa(vlm, dataUrl, spec) {
  try {
    const res = await fetch(`${vlm.baseUrl.replace(/\/+$/, "")}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${vlm.key}`,
      },
      body: JSON.stringify({
        model: vlm.model,
        temperature: 0.1,
        max_tokens: 220,
        messages: [
          { role: "system", content: buildImageQaSystemPrompt(spec) },
          {
            role: "user",
            content: [
              { type: "text", text: "Evaluate this generated image and return strict JSON." },
              { type: "image_url", image_url: { url: dataUrl } },
            ],
          },
        ],
      }),
      signal: AbortSignal.timeout(25000),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) return null;
    const text = extractMessageText(json?.choices?.[0]);
    if (!text) return null;
    const parsed = imageQaSchema.safeParse(extractJsonObject(text));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

async function generateOneImage(candidate, compiled, ratio) {
  const isOr = isOpenRouterImageEndpoint(candidate.baseUrl);
  const imageSize = ratioToSize(ratio);
  const body = isOr
    ? buildOpenRouterImagePayload(candidate.model, compiled.prompt, [], imageSize)
    : adaptImagePayload(candidate.baseUrl, candidate.model, {
        model: candidate.model,
        prompt: compiled.prompt,
        negative_prompt: compiled.negativePrompt,
        image_size: imageSize,
      }).body;

  const endpoint = `${candidate.baseUrl.replace(/\/+$/, "")}${isOr ? "/chat/completions" : "/images/generations"}`;
  const t0 = performance.now();
  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${candidate.key}`,
        ...(isOr ? { "X-Title": "Altera Studio Golden Eval" } : {}),
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(120000),
    });
    const latencyMs = Math.round(performance.now() - t0);
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { ok: false, latencyMs, error: json?.error?.message || `HTTP ${res.status}` };
    }
    const first = json?.images?.[0] || json?.data?.[0] || extractOpenRouterImage(json);
    let dataUrl = "";
    if (typeof first?.b64_json === "string" && first.b64_json.trim()) {
      dataUrl = decodeBase64DataUrl(first.b64_json);
    } else if (typeof first?.url === "string") {
      const imgRes = await fetch(first.url, { signal: AbortSignal.timeout(30000) });
      const buf = Buffer.from(await imgRes.arrayBuffer());
      const mime = imgRes.headers.get("content-type") || "image/png";
      dataUrl = `data:${mime};base64,${buf.toString("base64")}`;
    }
    if (!dataUrl) return { ok: false, latencyMs, error: "empty image response" };
    return { ok: true, latencyMs, dataUrl };
  } catch (err) {
    return { ok: false, latencyMs: Math.round(performance.now() - t0), error: String(err) };
  }
}

function buildHtmlReport(rows, meta) {
  const cards = rows
    .map((row) => {
      const dirsHtml = row.directions
        .map((d) => {
          const media = d.imageFile
            ? `<img src="./${escHtml(d.imageFile)}" alt="${escHtml(d.directionLabel)}" />`
            : `<div class="dry-preview"><strong>${escHtml(d.directionId)} · ${escHtml(d.directionLabel)}</strong><p>${escHtml(d.intentBanner)}</p></div>`;
          const err = d.error ? `<div class="err">✖ ${escHtml(d.error)}</div>` : "";
          const issues = d.issues.length
            ? `<div class="err">Spec issues: ${escHtml(d.issues.join("; "))}</div>`
            : `<div class="ok">✔ Spec &amp; locks verified</div>`;
          const qaHtml = d.qa
            ? `<div class="${shouldRetryImageQa(d.qa) ? "err" : "ok"}">QA: ${d.qa.paletteMatch !== undefined ? `${countHardPasses(d.qa)}/5` : `${countHardPasses(d.qa) - 1}/4`} 硬指标 · 美学 ${d.qa.aestheticFloor}/5${d.retried ? " (已重抽择优)" : ""}${d.qa.failReason ? ` · ${escHtml(d.qa.failReason)}` : ""}</div>`
            : "";
          return `<div class="dir-card">
            ${media}
            <div class="meta">${escHtml(d.directionId)} · ${escHtml(d.directionLabel)} ${d.latencyMs ? `· ${d.latencyMs}ms` : ""}</div>
            ${issues}
            ${qaHtml}
            ${err}
            <details><summary>Prompt &amp; Negative</summary><pre>${escHtml(d.prompt)}\n\n[NEG] ${escHtml(d.negativePrompt)}</pre></details>
          </div>`;
        })
        .join("\n");
      return `<section class="case-block" data-tier="${row.tier}" data-domain="${row.domain}">
        <header>
          <span class="badge tier-${row.tier}">Tier ${row.tier}</span>
          <span class="badge domain-${row.domain}">${escHtml(row.domain)}</span>
          <h2>${escHtml(row.id)} · ${escHtml(row.name)}</h2>
          <span class="stress">${escHtml(row.stressPoint)}</span>
        </header>
        <div class="watch">盯防项：${row.watchOut.map((w) => `<span>${escHtml(w)}</span>`).join("")}</div>
        <div class="dir-grid">${dirsHtml}</div>
      </section>`;
    })
    .join("\n");

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<title>Formo 18-Case Golden Image Eval Report</title>
<style>
  body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif; background: #090908; color: #e7e5e0; padding: 24px; }
  h1 { margin: 0 0 8px; font-size: 20px; }
  .summary { color: #a8a29e; font-size: 13px; margin-bottom: 20px; }
  .case-block { background: #161614; border: 1px solid #292824; border-radius: 12px; padding: 16px; margin-bottom: 16px; }
  .case-block header { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 8px; }
  .case-block h2 { margin: 0; font-size: 15px; }
  .stress { color: #a8a29e; font-size: 12px; }
  .badge { font-size: 11px; padding: 2px 8px; border-radius: 999px; font-weight: 600; }
  .tier-1 { background: #14532d; color: #bbf7d0; }
  .tier-2 { background: #1e3a8a; color: #bfdbfe; }
  .domain-poster { background: #3f2e1e; color: #fcd34d; }
  .domain-visual_3d { background: #3b1d4a; color: #e9d5ff; }
  .domain-ui_page { background: #164e63; color: #a5f3fc; }
  .watch { font-size: 12px; color: #a8a29e; margin-bottom: 12px; }
  .watch span { display: inline-block; background: #262521; padding: 2px 6px; border-radius: 4px; margin-right: 6px; color: #fca5a5; }
  .dir-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 12px; }
  .dir-card { background: #1d1d1a; border: 1px solid #2d2c28; border-radius: 8px; padding: 10px; }
  .dir-card img { width: 100%; border-radius: 6px; display: block; margin-bottom: 8px; }
  .dry-preview { background: #121210; border: 1px dashed #3a3933; border-radius: 6px; padding: 12px; margin-bottom: 8px; font-size: 12px; }
  .dry-preview p { color: #a8a29e; margin: 6px 0 0; }
  .meta { font-size: 12px; font-weight: 600; margin-bottom: 4px; }
  .ok { font-size: 11px; color: #86efac; }
  .err { font-size: 11px; color: #fca5a5; margin-top: 4px; }
  details { margin-top: 6px; font-size: 11px; color: #a8a29e; }
  pre { white-space: pre-wrap; word-break: break-word; background: #0f0f0d; padding: 8px; border-radius: 6px; max-height: 180px; overflow: auto; }
</style>
</head>
<body>
  <h1>Formo 18-Case 多品类生图回归评测报告</h1>
  <div class="summary">模式：${escHtml(meta.mode)} ｜ 模型：${escHtml(meta.model)} ｜ 用例数：${rows.length} ｜ 通过校验方向：${meta.passedDirs}/${meta.totalDirs} ｜ 生成时间：${escHtml(meta.timestamp)}</div>
  ${cards}
</body>
</html>`;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const selected = suite.cases.filter((c) => {
    if (args.caseId && c.id !== args.caseId) return false;
    if (args.tier !== "all" && String(c.tier) !== String(args.tier)) return false;
    return true;
  });

  if (!selected.length) {
    console.error("没有匹配的回归用例，请检查 --tier 或 --case 参数。");
    process.exit(1);
  }

  let liveCandidate = null;
  let vlmCandidate = null;
  if (!args.dryRun) {
    liveCandidate = resolveDefaultLiveCandidate();
    if (!liveCandidate) {
      console.error("未检测到生图 API Key，请在 .env.local 配置后重试，或使用 --dry-run。");
      process.exit(1);
    }
    if (args.qa) {
      vlmCandidate = resolveDefaultVlmCandidate();
    }
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const outDir = path.resolve(args.out || path.join("eval-out", "golden-18", args.dryRun ? "latest-dry-run" : stamp));
  mkdirSync(outDir, { recursive: true });

  const rows = [];
  let totalDirs = 0;
  let passedDirs = 0;

  for (const c of selected) {
    const specs = buildThreeDirectionSpecs({
      subject: c.input.subject,
      domain: c.domain,
      paletteColors: c.input.paletteColors,
      safeZone: c.input.safeZone,
      aspectRatio: c.input.aspectRatio,
      cameraProjection: c.input.cameraProjection,
      materialPreset: c.input.materialPreset,
      uiArchetype: c.input.uiArchetype,
    }).slice(0, args.directions);

    const uniquePrompts = new Set();
    const directions = [];
    for (const spec of specs) {
      totalDirs += 1;
      const compiled = compileVisualSpecPrompt(spec);
      const issues = validateCompiledDirection(c, spec, compiled);
      if (uniquePrompts.has(compiled.prompt)) {
        issues.push("duplicate direction prompt (no real divergence)");
      }
      uniquePrompts.add(compiled.prompt);

      let imageFile = "";
      let latencyMs = 0;
      let error = "";
      let qa = null;
      let retried = false;
      if (!args.dryRun && liveCandidate) {
        let res = await generateOneImage(liveCandidate, compiled, spec.locks.aspectRatio);
        latencyMs = res.latencyMs;
        if (res.ok && res.dataUrl && vlmCandidate) {
          qa = await runLiveVlmQa(vlmCandidate, res.dataUrl, spec);
          if (qa && shouldRetryImageQa(qa)) {
            retried = true;
            const retryCompiled = {
              ...compiled,
              prompt: buildRetryPromptAdjustment(
                compiled.prompt,
                qa,
                spec.locks.domain,
                spec.locks.paletteHexes,
              ),
            };
            const retryRes = await generateOneImage(liveCandidate, retryCompiled, spec.locks.aspectRatio);
            latencyMs += retryRes.latencyMs;
            if (retryRes.ok && retryRes.dataUrl) {
              const retryQa = await runLiveVlmQa(vlmCandidate, retryRes.dataUrl, spec);
              const winner = pickBestQaCandidate([
                { item: res, qa },
                { item: retryRes, qa: retryQa },
              ]);
              res = winner.item;
              qa = winner.qa ?? null;
            }
          }
        }
        if (res.ok && res.dataUrl) {
          const m = res.dataUrl.match(/^data:image\/([a-zA-Z0-9+.-]+);base64,(.+)$/);
          if (m) {
            const ext = m[1] === "jpeg" ? "jpg" : m[1];
            imageFile = `${c.id}-${spec.divergence.directionId}.${ext}`;
            writeFileSync(path.join(outDir, imageFile), Buffer.from(m[2], "base64"));
          }
        } else {
          error = res.error || "generation failed";
        }
      }

      if (issues.length === 0 && !error) passedDirs += 1;
      directions.push({
        directionId: spec.divergence.directionId,
        directionLabel: spec.divergence.directionLabel,
        intentBanner: compiled.intentBanner,
        prompt: compiled.prompt,
        negativePrompt: compiled.negativePrompt,
        issues,
        imageFile,
        latencyMs,
        error,
        qa,
        retried,
      });
    }

    rows.push({
      id: c.id,
      tier: c.tier,
      domain: c.domain,
      name: c.name,
      stressPoint: c.stressPoint,
      watchOut: c.watchOut,
      directions,
    });
  }

  const reportPath = path.join(outDir, "report.html");
  writeFileSync(
    reportPath,
    buildHtmlReport(rows, {
      mode: args.dryRun ? "dry-run (Spec 校验)" : "live (真实生图)",
      model: liveCandidate ? `${liveCandidate.provider} / ${liveCandidate.model}` : "offline",
      passedDirs,
      totalDirs,
      timestamp: new Date().toISOString(),
    }),
    "utf8",
  );

  const byDomain = new Map();
  for (const r of rows) {
    byDomain.set(r.domain, (byDomain.get(r.domain) ?? 0) + 1);
  }
  console.log(`\nFormo 18-Case Golden Image Eval (${args.dryRun ? "dry-run" : "live"})`);
  console.log("─".repeat(54));
  for (const [domain, count] of byDomain) {
    console.log(`  ${domain.padEnd(14)} ${String(count).padStart(2)} cases`);
  }
  console.log("─".repeat(54));
  console.log(`  DIRECTIONS     ${passedDirs} / ${totalDirs} passed`);
  console.log(`  REPORT         ${reportPath}\n`);

  if (passedDirs < totalDirs) {
    process.exit(1);
  }
}

await main();
