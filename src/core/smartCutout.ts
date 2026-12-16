import { makeBlob } from "./assetStorage.ts";

export interface SmartCutoutOptions {
  model?: "isnet" | "isnet_fp16" | "isnet_quint8";
  signal?: AbortSignal;
  onProgress?: (message: string, percent?: number) => void;
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      typeof reader.result === "string"
        ? resolve(reader.result)
        : reject(new Error("抠图结果编码失败"));
    reader.onerror = () => reject(new Error("抠图结果读取失败"));
    reader.readAsDataURL(blob);
  });
}

async function toImageBlob(source: string | Blob): Promise<Blob> {
  if (source instanceof Blob) return source;
  if (/^data:image\/[^;]+;base64,/i.test(source)) {
    return makeBlob(source);
  }
  const res = await fetch(source);
  if (!res.ok) throw new Error("无法读取原图进行抠图");
  return res.blob();
}

/**
 * Browser-local neural foreground cutout powered by @imgly/background-removal (ISNet ONNX).
 * Lazy-loaded on first use so the main canvas bundle pays zero upfront cost.
 */
export async function runNeuralCutout(
  source: string | Blob,
  options: SmartCutoutOptions = {},
): Promise<{ dataUrl: string; method: string }> {
  const { model = "isnet_fp16", signal, onProgress } = options;
  signal?.throwIfAborted();

  onProgress?.("正在初始化本机 AI 抠图引擎…", 5);
  const [{ removeBackground }, inputBlob] = await Promise.all([
    import("@imgly/background-removal"),
    toImageBlob(source),
  ]);
  signal?.throwIfAborted();

  const resultBlob = await removeBackground(inputBlob, {
    model,
    output: { format: "image/png", quality: 1 },
    progress: (key: string, current: number, total: number) => {
      if (signal?.aborted) return;
      const pct = total > 0 ? Math.min(99, Math.round((current / total) * 100)) : undefined;
      if (key.startsWith("fetch:")) {
        onProgress?.(
          pct !== undefined
            ? `首次加载本机 AI 抠图模型 ${pct}%（加载后自动缓存）…`
            : "正在加载本机 AI 抠图模型…",
          pct,
        );
      } else {
        onProgress?.("正在使用神经网络精细分离前景主体…", pct);
      }
    },
  });
  signal?.throwIfAborted();

  const dataUrl = await blobToDataUrl(resultBlob);
  signal?.throwIfAborted();
  return { dataUrl, method: "ISNet 神经抠图" };
}
