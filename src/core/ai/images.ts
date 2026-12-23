import {
  arkOriginalSize,
  buildOpenRouterImagePayload,
  decodeBase64DataUrl,
  extractOpenRouterImage,
  isOpenRouterImageEndpoint,
  supportsMultiImageModel,
} from "./providerAdapters.ts";
import { compressForVlm, postProxy, type AiCallOutcome } from "./transport.ts";
import { DIRECTION_BATCH_SIZE, MAX_DIRECTIONS } from "../subscriptions.ts";
import { dispatchPlatform, multiImageEdit, type EditIntent } from "../platform.ts";
import { cropImage, prepareFrame, type FrameMode } from "../imageFrame.ts";
import { loadBitmap, raster } from "../pixelEdit.ts";
import { imageRoute, type AiConfig } from "../aiConfig.ts";
import {
  detectVisualDomain,
  isUiDeviceMockupRequest,
  resolveNegativePromptForDomain,
} from "../visualSpec.ts";

/**
 * 真实图像生成 / 原图级图像编辑（支持硅基流动 Qwen/Qwen-Image-Edit-2509 图生图编辑与标准 /images/generations）
 */
const editInputs = new WeakMap<AbortSignal, Map<string, Promise<string>>>();

async function encodeForEditing(src: string) {
  if (typeof document === "undefined") return src;
  const img = await loadBitmap(src);
  const nw = img.naturalWidth || 1024;
  const nh = img.naturalHeight || 1024;
  const maxEdge = 1536;
  const s = Math.min(1, maxEdge / Math.max(nw, nh));
  const w = Math.max(1, Math.round(nw * s));
  const h = Math.max(1, Math.round(nh * s));
  const ctx = raster(img, w, h);
  const sw = Math.min(w, 64);
  const sh = Math.min(h, 64);
  const sample = raster(img, sw, sh).getImageData(0, 0, sw, sh).data;
  let hasAlpha = false;
  for (let i = 3; i < sample.length; i += 4) {
    if (sample[i]! < 250) {
      hasAlpha = true;
      break;
    }
  }
  if (!hasAlpha) {
    const jpg = ctx.canvas.toDataURL("image/jpeg", 0.88);
    if (jpg.startsWith("data:image/jpeg;") && jpg.length <= 4 * 1024 * 1024) return jpg;
  }
  const limit = 11 * 1024 * 1024;
  if (s === 1 && src.startsWith("data:image/png;base64,") && src.length <= limit) return src;
  const png = ctx.canvas.toDataURL("image/png");
  if (png.startsWith("data:image/png;") && png.length <= limit) return png;
  throw new Error("原图超出代理限制，请缩小后重试");
}

function editInput(src: string, signal?: AbortSignal) {
  if (!signal) return encodeForEditing(src);
  const cache = editInputs.get(signal) ?? new Map<string, Promise<string>>();
  editInputs.set(signal, cache);
  if (!cache.has(src)) cache.set(src, encodeForEditing(src));
  return cache.get(src)!;
}

export function supportsMultiImageInput(cfg: AiConfig): boolean {
  if (cfg.platform) return Boolean(multiImageEdit(cfg.platform.routes.edit));
  return supportsMultiImageModel(cfg.baseUrl, cfg.imageModel);
}

export type ImageOptions = {
  /** A fusion is a new artwork. Keep the full returned frame even if the provider
   * rounded or changed its aspect ratio. In-place edits still require an exact match. */
  acceptNewFrame?: boolean;
  requireSource?: boolean;
  /** Single-image managed jobs only. */
  requestId?: string;
  ratio?: string;
  frame?: FrameMode;
  mask?: string;
  styleImages?: { image: string; scope: string; styleIndex?: number }[];
  intent?: EditIntent;
  onProgress?: (completed: number, total: number) => void;
  onImageReady?: (index: number, result: ImageResult) => void;
};

export type ImageResult = AiCallOutcome<string> & { size?: [number, number] };

/** Both live and recovered jobs go through the same validation and framing. */
export async function decodeImageItem(
  data: Record<string, unknown>,
  sourceImage: string | undefined,
  options: ImageOptions,
  signal?: AbortSignal,
  frame?: Awaited<ReturnType<typeof prepareFrame>>,
): Promise<ImageResult> {
  const mode = options.frame ?? (options.ratio ? "crop" : "original");
  if (data.error) return { data: null, error: String(data.error) };
  // Support both SiliconFlow format (`images: [{ url }]`) and OpenAI/Ark format (`data: [{ b64_json | url }]`)
  const sfImages = data.images as { url?: string; b64_json?: string }[] | undefined;
  const oaiData = data.data as { b64_json?: string; url?: string }[] | undefined;
  const first = sfImages?.[0] || oaiData?.[0] || extractOpenRouterImage(data);
  const rawB64 = typeof first?.b64_json === "string" ? first.b64_json.trim() : "";
  const url = rawB64 ? decodeBase64DataUrl(rawB64) : first?.url;
  if (
    typeof url !== "string" ||
    !/^https?:\/\/|^data:image\/(?:png|jpeg|webp);base64,/i.test(url)
  )
    return { data: null, error: "生图接口未返回有效图片" };
  if (typeof document === "undefined") return { data: url };
  signal?.throwIfAborted();
  const img = await loadBitmap(url);
  signal?.throwIfAborted();
  if (sourceImage && mode === "original" && !options.acceptNewFrame) {
    const original = await loadBitmap(sourceImage);
    if (
      Math.abs(
        img.naturalWidth /
          img.naturalHeight /
          (original.naturalWidth / original.naturalHeight) -
          1,
      ) > 0.015
    )
      throw new Error("模型未保留原图比例，已拒绝套用");
  }
  const canvas = frame?.restore
    ? frame.restore(img)
    : mode === "crop" && options.ratio
      ? cropImage(img, options.ratio)
      : raster(img).canvas;
  const dataUrl = canvas.toDataURL("image/png");
  if (!dataUrl.startsWith("data:image/png;")) throw new Error("无法保存模型图片");
  return { data: dataUrl, size: [canvas.width, canvas.height] };
}

export async function generateImageWithAi(
  prompt: string,
  cfg: AiConfig,
  sourceImage?: string,
  signal?: AbortSignal,
  options: ImageOptions = {},
): Promise<ImageResult> {
  return (await generateImages([prompt], cfg, sourceImage, signal, options))[0]!;
}

// One platform request reserves all outputs. Only one copy of the source/selection travels to the server.
export async function generateImages(
  prompts: string[],
  cfg: AiConfig,
  sourceImage?: string,
  signal?: AbortSignal,
  options: ImageOptions = {},
): Promise<ImageResult[]> {
  const failure = (error: string) => prompts.map(() => ({ data: null, error }));
  if (!prompts.length || prompts.length > MAX_DIRECTIONS)
    throw new Error(`请选择 1 到 ${MAX_DIRECTIONS} 个方向`);
  if (!cfg.enabled || !cfg.baseUrl.trim()) return failure("请先配置并启用图片模型");
  if ((options.requireSource || options.mask || options.frame === "extend") && !sourceImage)
    return failure("需要原图，已停止发送");
  if (prompts.length > DIRECTION_BATCH_SIZE) {
    const allResults: ImageResult[] = [];
    for (let offset = 0; offset < prompts.length; offset += DIRECTION_BATCH_SIZE) {
      if (signal?.aborted) {
        for (let k = offset; k < prompts.length; k++) {
          allResults.push({ data: null, error: "已取消生成" });
        }
        break;
      }
      const slice = prompts.slice(offset, offset + DIRECTION_BATCH_SIZE);
      const batchResults = await generateImages(slice, cfg, sourceImage, signal, {
        ...options,
        styleImages: options.styleImages?.flatMap(ref => ref.styleIndex == null ? [ref] :
          ref.styleIndex >= offset && ref.styleIndex < offset + slice.length
            ? [{ ...ref, styleIndex: ref.styleIndex - offset }] : []),
        requestId: undefined,
        onProgress: options.onProgress
          ? (doneInBatch) => options.onProgress?.(offset + doneInBatch, prompts.length)
          : undefined,
        onImageReady: options.onImageReady
          ? (idxInBatch, res) => options.onImageReady?.(offset + idxInBatch, res)
          : undefined,
      });
      allResults.push(...batchResults);
      options.onProgress?.(Math.min(offset + slice.length, prompts.length), prompts.length);
    }
    return allResults;
  }
  if (!cfg.platform && prompts.length > 1) {
    let completed = 0;
    const innerOptions: ImageOptions = { ...options, onProgress: undefined, onImageReady: undefined };
    return Promise.all(
      prompts.map((prompt, idx) =>
        generateImageWithAi(prompt, cfg, sourceImage, signal, {
          ...innerOptions,
          styleImages: innerOptions.styleImages?.filter(ref => ref.styleIndex == null || ref.styleIndex === idx),
        }).then((res) => {
          completed += 1;
          options.onImageReady?.(idx, res);
          options.onProgress?.(completed, prompts.length);
          return res;
        }),
      ),
    );
  }
  try {
    const mode = options.frame ?? (options.ratio ? "crop" : "original");
    const { model, multipart } = imageRoute(cfg, !!sourceImage, !!options.mask, mode === "extend");
    const frame =
      sourceImage && mode !== "original" && typeof document !== "undefined"
        ? await prepareFrame(sourceImage, mode, options.ratio)
        : undefined;
    const mask = options.mask || frame?.mask;
    const requests = prompts.map((prompt) =>
      mode === "extend"
        ? "Extend the scene only into transparent margins. Keep the supplied center intact. " +
          prompt
        : prompt,
    );
    const firstPrompt = requests[0] ?? "";
    const forbidText = /Do not add any text/.test(firstPrompt);
    const cleanedForDomain = firstPrompt.replace(
      /Do not add any text, letters, numbers, captions, typography, signs or UI\.[^\n]*/gi,
      "",
    );
    const promptDomain = /\[UI VIEW LOCK\]|UI elements crisp/.test(firstPrompt)
      ? "ui_page"
      : /\[3D CAMERA LOCK\]|\[3D MATERIAL\]/.test(firstPrompt)
        ? "visual_3d"
        : detectVisualDomain(cleanedForDomain);
    const payload: Record<string, unknown> = {
      model,
      prompt: firstPrompt,
      negative_prompt: resolveNegativePromptForDomain(promptDomain, {
        forbidText,
        allowDeviceMockup: isUiDeviceMockupRequest(cleanedForDomain),
      }),
    };
    if (sourceImage) {
      if (multipart) {
        if (!mask) throw new Error("未提供有效遮罩");
        const image =
          frame?.image ??
          (sourceImage.startsWith("data:image/png;base64,")
            ? sourceImage
            : raster(await loadBitmap(sourceImage)).canvas.toDataURL("image/png"));
        if (mask.length + image.length > 11 * 1024 * 1024)
          throw new Error("原图与遮罩过大，请先缩小图片");
        payload.image = image;
        payload.mask = mask;
        delete payload.negative_prompt;
      } else {
        payload.image = await editInput(frame?.image ?? sourceImage, signal);
      }
    }
    if (!sourceImage || (!multipart && mode === "crop" && options.ratio)) {
      payload.image_size =
        options.ratio === "16:9"
          ? "1280x720"
          : options.ratio === "9:16"
            ? "720x1280"
            : options.ratio === "3:4" || options.ratio === "4:5"
              ? "768x1024"
              : "1024x1024";
    }

    signal?.throwIfAborted();
    let items: Record<string, unknown>[],
      actualModel: string | undefined,
      backup = false;
    if (cfg.platform) {
      const { model: ignored, prompt: unused, negative_prompt: negative, ...params } = payload;
      const extraStyles =
        sourceImage &&
        !multipart &&
        options.styleImages?.length &&
        supportsMultiImageInput(cfg)
          ? await Promise.all(
              options.styleImages.slice(0, 3).map((ref) => compressForVlm(ref.image, signal)),
            )
          : undefined;
      const result = await dispatchPlatform(
        cfg.platform,
        mode === "extend" ? "extend" : multipart ? "mask" : sourceImage ? "edit" : "generate",
        {
          ...params,
          ...(sourceImage && mode === "original" && !options.acceptNewFrame ? { preserveAspect: true } : {}),
          ...(extraStyles?.length ? { styleImages: extraStyles } : {}),
          ...(extraStyles?.length && requests.length > 1 && options.styleImages?.some(r => r.styleIndex != null)
            ? { styleTargets: options.styleImages.slice(0, extraStyles.length).map(r => r.styleIndex ?? null) } : {}),
          ...(sourceImage && !multipart && options.intent ? { intent: options.intent } : {}),
          prompts: requests,
        },
        signal,
        prompts.length === 1 ? options.requestId : undefined,
      );
      items = result.items;
      actualModel = result.model;
      backup = result.backup;
    } else {
      const devPayload: Record<string, unknown> = { ...payload };
      const cleanBase = cfg.baseUrl.trim();
      if (!multipart && isOpenRouterImageEndpoint(cleanBase)) {
        const images: string[] = [];
        if (typeof devPayload.image === "string") images.push(devPayload.image);
        if (
          sourceImage &&
          options.styleImages?.length &&
          supportsMultiImageModel(cleanBase, model)
        ) {
          const extraRefs = await Promise.all(
            options.styleImages.slice(0, 3).map((ref) => compressForVlm(ref.image, signal)),
          );
          images.push(...extraRefs);
        }
        const orBody = buildOpenRouterImagePayload(
          model,
          String(devPayload.prompt ?? ""),
          images,
          typeof devPayload.image_size === "string" ? devPayload.image_size : undefined,
        );
        items = [await postProxy(cfg, "/chat/completions", orBody, 180000, signal)];
      } else {
        if (!multipart) {
          if (
            sourceImage &&
            typeof devPayload.image === "string" &&
            options.styleImages?.length &&
            supportsMultiImageModel(cleanBase, model)
          ) {
            const extraRefs = await Promise.all(
              options.styleImages.slice(0, 3).map((ref) => compressForVlm(ref.image, signal)),
            );
            devPayload.image = [devPayload.image, ...extraRefs];
          }
          if (
            sourceImage &&
            mode === "original" &&
            !devPayload.image_size &&
            cleanBase.startsWith("https://ark.cn-beijing.volces.com/") &&
            typeof document !== "undefined"
          ) {
            const orig = await loadBitmap(sourceImage);
            devPayload.size = arkOriginalSize(orig.naturalWidth || 1024, orig.naturalHeight || 1024);
          }
        }
        items = [
          await postProxy(
            cfg,
            multipart ? "/images/edits" : "/images/generations",
            devPayload,
            180000,
            signal,
          ),
        ];
      }
    }
    const results = await Promise.all(
      prompts.map(async (_, i): Promise<ImageResult> => {
        let res: ImageResult;
        try {
          res = { ...(await decodeImageItem(items[i] ?? {}, sourceImage, options, signal, frame)), actualModel, backup };
        } catch (e) {
          res = { data: null, error: e instanceof Error ? e.message : "图片解码失败" };
        }
        options.onImageReady?.(i, res);
        return res;
      }),
    );
    return results;
  } catch (err) {
    return failure(err instanceof Error ? err.message : "图像编辑/生图模型调用失败");
  }
}
