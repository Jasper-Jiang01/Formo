/**
 * Altera Studio Preflight Model Doctor (`npm run doctor`)
 *
 * Verifies `.env.local` configuration, flags deprecated model IDs, and live-probes
 * configured chat/vision models (and image models when `--check-images` is passed)
 * so broken keys, retired model IDs (404), or exhausted quotas (429) are caught
 * before opening the canvas.
 */

import { buildCatalog, DEPRECATED_MODELS, type Candidate } from "../server/catalog.ts";
import { classifyUpstreamError, readUpstreamErrorBody } from "../server/upstreamErrors.ts";
import { adaptChatPayload, adaptImagePayload, buildOpenRouterImagePayload, isOpenRouterImageEndpoint } from "../src/core/ai/providerAdapters.ts";
import { qualityNames, taskNames, type CloudTask, type Quality } from "../src/core/platform.ts";

const env: Record<string, string> = {};
for (const [k, v] of Object.entries(process.env)) {
  if (typeof v === "string") env[k] = v;
}

const checkImages = process.argv.includes("--check-images");

async function probeChat(cand: Candidate): Promise<{ ok: boolean; detail: string; ms: number }> {
  const start = Date.now();
  const payload = adaptChatPayload(cand.url, {
    model: cand.model,
    max_tokens: 4,
    temperature: 0,
    messages: [{ role: "user", content: "ping" }],
  }).body;
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Authorization: "Bearer " + cand.key,
    ...(cand.url.startsWith("https://openrouter.ai/") ? { "X-Title": "Altera Studio Doctor" } : {}),
  };
  try {
    const res = await fetch(cand.url + "/chat/completions", {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15000),
    });
    const ms = Date.now() - start;
    if (res.ok) {
      await res.body?.cancel();
      return { ok: true, detail: `HTTP ${res.status}`, ms };
    }
    const errBody = await readUpstreamErrorBody(res);
    const classified = classifyUpstreamError(res.status, errBody, {
      provider: cand.provider,
      model: cand.model,
    });
    return {
      ok: false,
      detail: `${classified.kind}${classified.code ? ` (${classified.code})` : ""} — ${classified.userMessage}`,
      ms,
    };
  } catch (err) {
    return {
      ok: false,
      detail: err instanceof Error ? err.message : "网络请求失败",
      ms: Date.now() - start,
    };
  }
}

async function probeImage(cand: Candidate): Promise<{ ok: boolean; detail: string; ms: number }> {
  const start = Date.now();
  const isOr = isOpenRouterImageEndpoint(cand.url);
  const endpoint = isOr ? "/chat/completions" : "/images/generations";
  const body = isOr
    ? buildOpenRouterImagePayload(cand.model, "minimal solid blue circle on white background", [], "1024x1024")
    : adaptImagePayload(cand.url, cand.model, {
        prompt: "minimal solid blue circle on white background",
        image_size: "1024x1024",
      }).body;
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Authorization: "Bearer " + cand.key,
    ...(isOr ? { "X-Title": "Altera Studio Doctor" } : {}),
  };
  try {
    const res = await fetch(cand.url + endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify({ ...body, model: cand.model }),
      signal: AbortSignal.timeout(45000),
    });
    const ms = Date.now() - start;
    if (res.ok) {
      await res.body?.cancel();
      return { ok: true, detail: `HTTP ${res.status}`, ms };
    }
    const errBody = await readUpstreamErrorBody(res);
    const classified = classifyUpstreamError(res.status, errBody, {
      provider: cand.provider,
      model: cand.model,
    });
    return {
      ok: false,
      detail: `${classified.kind}${classified.code ? ` (${classified.code})` : ""} — ${classified.userMessage}`,
      ms,
    };
  } catch (err) {
    return {
      ok: false,
      detail: err instanceof Error ? err.message : "网络请求失败",
      ms: Date.now() - start,
    };
  }
}

async function main() {
  console.log("\n🩺 Altera Studio 模型与密钥体检 (npm run doctor)\n");

  if (env.ALTERA_PLATFORM_ENABLED !== "1") {
    console.log("⚠️  ALTERA_PLATFORM_ENABLED 未设置为 1，当前平台云端路由处于关闭状态。");
    process.exit(0);
  }

  const { catalog, plans } = buildCatalog(env);
  if (!plans.size) {
    console.error("❌ 未检测到任何可用的平台模型密钥，请检查 .env.local。");
    process.exit(1);
  }

  console.log("📋 当前生效路由表：");
  const uniqueChat = new Map<string, Candidate>();
  const uniqueImage = new Map<string, Candidate>();
  let deprecatedCount = 0;

  for (const quality of Object.keys(qualityNames) as Quality[]) {
    for (const task of Object.keys(taskNames) as CloudTask[]) {
      const offer = catalog[quality][task];
      if (!offer) continue;
      const plan = plans.get(offer.version);
      if (!plan) continue;
      const backupStr = offer.backup ? `  (备用: ${offer.backup})` : "  (无备用)";
      console.log(
        `  - [${qualityNames[quality]}/${taskNames[task]}] ${offer.provider} / ${offer.model}${backupStr}`,
      );
      const isText = task === "plan" || task === "vision";
      for (const cand of [plan.primary, plan.backup].filter((c): c is Candidate => !!c)) {
        const key = `${cand.provider}|${cand.model}`;
        if (DEPRECATED_MODELS[cand.model]) deprecatedCount++;
        if (isText) uniqueChat.set(key, cand);
        else uniqueImage.set(key, cand);
      }
    }
  }

  let failed = 0;

  console.log("\n🔍 正在实测对话/读图模型连通性...");
  for (const cand of uniqueChat.values()) {
    const dep = DEPRECATED_MODELS[cand.model];
    if (dep) {
      console.log(
        `  ❌ ${cand.provider} / ${cand.model} — 已下线（${dep.reason}）${dep.replacement ? `，建议改为 ${dep.replacement}` : ""}`,
      );
      failed++;
      continue;
    }
    const r = await probeChat(cand);
    if (r.ok) {
      console.log(`  ✅ ${cand.provider} / ${cand.model} (${r.detail}, ${r.ms}ms)`);
    } else {
      console.log(`  ❌ ${cand.provider} / ${cand.model} (${r.ms}ms) — ${r.detail}`);
      failed++;
    }
  }

  console.log("\n🖼️  生图/修图模型检查：");
  for (const cand of uniqueImage.values()) {
    const dep = DEPRECATED_MODELS[cand.model];
    if (dep) {
      console.log(
        `  ❌ ${cand.provider} / ${cand.model} — 已下线（${dep.reason}）${dep.replacement ? `，建议改为 ${dep.replacement}` : ""}`,
      );
      failed++;
      continue;
    }
    if (!checkImages) {
      console.log(
        `  ⏭️  ${cand.provider} / ${cand.model} — 配置格式正常（跳过实测以节省额度；运行 npm run doctor -- --check-images 可实测）`,
      );
      continue;
    }
    const r = await probeImage(cand);
    if (r.ok) {
      console.log(`  ✅ ${cand.provider} / ${cand.model} (${r.detail}, ${r.ms}ms)`);
    } else {
      console.log(`  ❌ ${cand.provider} / ${cand.model} (${r.ms}ms) — ${r.detail}`);
      failed++;
    }
  }

  console.log("");
  if (failed > 0 || deprecatedCount > 0) {
    console.error(`❌ 体检发现 ${failed} 项异常，请按上方提示修复 .env.local 后重试。\n`);
    process.exit(1);
  }
  console.log("✅ 全部已检模型状态正常！\n");
}

main();
