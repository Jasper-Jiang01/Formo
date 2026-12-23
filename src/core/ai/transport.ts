import type { WorkflowTask } from "./workflowTask.ts";
import type { AnalysisTask, DirectionTask, StyleDnaTask } from "./contracts.ts";
import {
  adaptChatPayload,
  adaptImagePayload,
  getRejectedParams,
  rememberRejectedParams,
  stripOptionalKeys,
} from "./providerAdapters.ts";
import type { BriefTask } from "../briefTasks.ts";
import { dispatchPlatform, type PlatformConfig } from "../platform.ts";
import { loadBitmap, raster } from "../pixelEdit.ts";
import type { AiConfig } from "../aiConfig.ts";

export interface AiCallOutcome<T> {
  actualModel?: string;
  backup?: boolean;
  data: T | null;
  error?: string;
}

export async function postProxy(
  cfg: AiConfig,
  endpointPath: string,
  body: Record<string, unknown>,
  timeoutMs = 35000,
  signal?: AbortSignal,
): Promise<Record<string, unknown>> {
  if (cfg.platform) throw new Error("平台请求必须使用指定的任务接口");
  const cleanBase = cfg.baseUrl.trim();
  const model = String(body.model ?? cfg.model ?? "");
  const rejected = getRejectedParams(cleanBase, model);
  const adapted =
    endpointPath === "/chat/completions"
      ? adaptChatPayload(cleanBase, body, rejected)
      : endpointPath === "/images/generations"
        ? adaptImagePayload(cleanBase, model, body, rejected)
        : { body, injectedKeys: [] as string[] };

  const hostHint = (() => {
    try {
      return new URL(cleanBase).hostname;
    } catch {
      return cleanBase;
    }
  })();
  const timeoutLabel = `模型响应超时（>${Math.round(timeoutMs / 1000)}秒 · ${hostHint}${model ? ` / ${model}` : ""}），请检查网络/代理或切换模型后重试`;

  const sendOnce = async (payloadBody: Record<string, unknown>) => {
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(new Error(timeoutLabel)),
      timeoutMs,
    );
    try {
      const res = await fetch("/api/ai-proxy", {
        method: "POST",
        signal: signal ? AbortSignal.any([controller.signal, signal]) : controller.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          baseUrl: cleanBase,
          endpointPath,
          apiKey: cfg.apiKey.trim(),
          body: payloadBody,
        }),
      });
      const text = await res.text();
      let json: Record<string, unknown> = {};
      try {
        json = JSON.parse(text) as Record<string, unknown>;
      } catch {
        // non-JSON response
      }
      return { res, json };
    } catch (err) {
      if (controller.signal.aborted && !signal?.aborted) {
        throw new Error(timeoutLabel);
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  };

  let { res, json } = await sendOnce(adapted.body);
  // Self-healing downgrade: strictly on HTTP 400 (unbilled param rejection), retry once without optional vendor params.
  if (!res.ok && res.status === 400 && adapted.injectedKeys.length > 0 && !signal?.aborted) {
    rememberRejectedParams(cleanBase, model, adapted.injectedKeys);
    ({ res, json } = await sendOnce(stripOptionalKeys(adapted.body, adapted.injectedKeys)));
  }

  if (!res.ok) {
    const msg =
      (typeof json.error === "string"
        ? json.error
        : (json.error as { message?: string } | undefined)?.message) ||
      (typeof json.message === "string" ? json.message : undefined) ||
      `HTTP ${res.status}`;
    throw new Error(msg);
  }
  return json;
}

export async function sendPlatformChat(
  platform: PlatformConfig,
  task: "plan" | "vision",
  input: AnalysisTask | StyleDnaTask | DirectionTask | BriefTask | WorkflowTask,
  signal?: AbortSignal,
): Promise<Record<string, unknown>> {
  const response = await dispatchPlatform(platform, task, input, signal);
  return { ...response.items[0], actualModel: response.model, backup: response.backup };
}

export async function testAiConnection(
  cfg: AiConfig,
): Promise<{ ok: boolean; latencyMs: number; message: string }> {
  const t0 = performance.now();
  try {
    const data = await postProxy(
      cfg,
      "/chat/completions",
      {
        model: cfg.model,
        messages: [{ role: "user", content: '请只返回 JSON：{"status":"ok"}' }],
        max_tokens: 32,
        temperature: 0,
      },
      15000,
    );
    const ms = Math.round(performance.now() - t0);
    const choices = data.choices as { message?: { content?: string } }[] | undefined;
    if (!choices?.[0]?.message?.content) {
      return { ok: false, latencyMs: ms, message: "接口已响应，但未返回标准内容" };
    }
    return { ok: true, latencyMs: ms, message: `连接成功 · ${ms}ms` };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Math.round(performance.now() - t0),
      message: err instanceof Error ? err.message : "连接失败",
    };
  }
}

/**
 * 将高分辨率 PNG dataURL 压缩为 <= 768px 的 JPEG，避免国产 VLM 接口因体积过大超时或报 400
 */
const pendingImages = new WeakMap<AbortSignal, Map<string, Promise<string>>>();

export function compressForVlm(src: string, signal?: AbortSignal) {
  if (!signal) return encodeImage(src);
  const cache = pendingImages.get(signal) ?? new Map<string, Promise<string>>();
  pendingImages.set(signal, cache);
  if (!cache.has(src)) cache.set(src, encodeImage(src, signal));
  return cache.get(src)!;
}

async function sourceToFile(
  src: string,
  filename: string,
  imageCompression: typeof import("browser-image-compression").default,
): Promise<File> {
  if (src.startsWith("data:")) {
    return imageCompression.getFilefromDataUrl(src, filename);
  }
  const img = await loadBitmap(src);
  const { canvas } = raster(img);
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("图片编码失败"))), "image/png"),
  );
  return new File([blob], filename, { type: "image/png" });
}

async function encodeImage(src: string, signal?: AbortSignal): Promise<string> {
  if (typeof document === "undefined") return src;
  try {
    const { default: imageCompression } = await import("browser-image-compression");
    const file = await sourceToFile(src, "reference.png", imageCompression);
    const compressed = await imageCompression(file, {
      maxWidthOrHeight: 768,
      maxSizeMB: 0.9,
      initialQuality: 0.82,
      fileType: "image/jpeg",
      useWebWorker: false,
      signal,
    });
    return await imageCompression.getDataUrlFromFile(compressed);
  } catch {
    throw new Error("参考图压缩失败，已停止发送");
  }
}
