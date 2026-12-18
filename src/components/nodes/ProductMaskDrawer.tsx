import { useCallback, useEffect, useRef, useState } from "react";
import {
  Check,
  Eraser,
  Loader2,
  Paintbrush,
  ShieldCheck,
  Sparkles,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { paintMask, type Stroke } from "@core/pixelEdit.ts";
import {
  createMaskVersion,
  type ProductMaskData,
} from "@core/productComposite.ts";
import {
  resolveProductPolicy,
  toLegacySubjectProtection,
  type ProductProtectionMode,
} from "@core/productProtection.ts";
import { runNeuralCutout } from "@core/smartCutout.ts";
import type { CanvasNode } from "@core/types.ts";

type BackdropKind = "checker" | "dark" | "light";
type BrushMode = "none" | "restore" | "erase";

interface ProductMaskDrawerProps {
  node: CanvasNode;
  open: boolean;
  onClose: () => void;
  onApply: (patch: Partial<CanvasNode>, toast?: string) => void;
}

export function ProductMaskDrawer({
  node,
  open,
  onClose,
  onApply,
}: ProductMaskDrawerProps) {
  const initialPolicy = resolveProductPolicy({ mainAsset: node, task: "asset_badge" });
  const [selectedMode, setSelectedMode] = useState<ProductProtectionMode>(
    initialPolicy.requestedMode === "auto" ? initialPolicy.effectiveMode : initialPolicy.requestedMode,
  );
  const [backdrop, setBackdrop] = useState<BackdropKind>("checker");
  const [zoomed, setZoomed] = useState(false);
  const [brushMode, setBrushMode] = useState<BrushMode>("none");
  const [brushSize, setBrushSize] = useState(28);
  const [cutoutUrl, setCutoutUrl] = useState<string | undefined>(
    node.productMask?.foregroundCutout,
  );
  const [cutoutMethod, setCutoutMethod] = useState<string>(
    node.productMask?.method ?? "ISNet 神经抠图",
  );
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [busy, setBusy] = useState(false);
  const [progressMsg, setProgressMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const activeStrokeRef = useRef<Stroke | null>(null);
  const srcImgRef = useRef<HTMLImageElement | null>(null);
  const cutoutImgRef = useRef<HTMLImageElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!open) return;
    setCutoutUrl(node.productMask?.foregroundCutout);
    setCutoutMethod(node.productMask?.method ?? "ISNet 神经抠图");
    setStrokes([]);
    setErrorMsg(null);
  }, [open, node.id, node.productMask?.foregroundCutout, node.productMask?.method]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const renderPreviewCanvas = useCallback(
    (strokeList: Stroke[]) => {
      const canvas = canvasRef.current;
      const srcImg = srcImgRef.current;
      if (!canvas || !srcImg) return;
      const w = srcImg.naturalWidth || 512;
      const h = srcImg.naturalHeight || 512;
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.clearRect(0, 0, w, h);

      const cutoutImg = cutoutImgRef.current;
      if (!cutoutImg) {
        ctx.drawImage(srcImg, 0, 0, w, h);
        return;
      }

      // Build refined alpha mask: start from cutout alpha, apply restore/erase strokes
      const maskCanvas = document.createElement("canvas");
      maskCanvas.width = w;
      maskCanvas.height = h;
      const mCtx = maskCanvas.getContext("2d")!;
      mCtx.drawImage(cutoutImg, 0, 0, w, h);
      for (const s of strokeList) {
        paintMask(mCtx, s);
      }

      // Apply mask onto original RGB so restored areas recover exact original pixels
      ctx.drawImage(srcImg, 0, 0, w, h);
      ctx.globalCompositeOperation = "destination-in";
      ctx.drawImage(maskCanvas, 0, 0, w, h);
      ctx.globalCompositeOperation = "source-over";
    },
    [],
  );

  useEffect(() => {
    if (!open || !node.image) return;
    let cancelled = false;
    const loadImg = (src: string) =>
      new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error("无法读取图像"));
        img.src = src;
      });

    Promise.all([
      loadImg(node.image),
      cutoutUrl ? loadImg(cutoutUrl) : Promise.resolve(null),
    ])
      .then(([src, cut]) => {
        if (cancelled) return;
        srcImgRef.current = src;
        cutoutImgRef.current = cut;
        renderPreviewCanvas(strokes);
      })
      .catch(() => {
        if (!cancelled) setErrorMsg("无法解码当前图像，请重新上传后再试");
      });

    return () => {
      cancelled = true;
    };
  }, [open, node.image, cutoutUrl, strokes, renderPreviewCanvas]);

  if (!open) return null;

  const handleRunCutout = async () => {
    if (!node.image || busy) return;
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setBusy(true);
    setErrorMsg(null);
    setProgressMsg("正在启动本机 ISNet 抠图…");
    try {
      const res = await runNeuralCutout(node.image, {
        signal: ctrl.signal,
        onProgress: (msg) => setProgressMsg(msg),
      });
      if (ctrl.signal.aborted) return;
      setCutoutUrl(res.dataUrl);
      setCutoutMethod(res.method);
      setStrokes([]);
      setSelectedMode("preserve_original");
      setProgressMsg(null);
    } catch (err) {
      if (!ctrl.signal.aborted) {
        setErrorMsg(err instanceof Error ? err.message : "本机抠图失败，请重试");
      }
    } finally {
      if (!ctrl.signal.aborted) setBusy(false);
    }
  };

  const toCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>): [number, number] | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    return [
      ((e.clientX - rect.left) / rect.width) * canvas.width,
      ((e.clientY - rect.top) / rect.height) * canvas.height,
    ];
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (brushMode === "none" || !cutoutUrl) return;
    const pt = toCanvasPoint(e);
    if (!pt) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    const stroke: Stroke = {
      erase: brushMode === "erase",
      size: brushSize,
      points: [pt],
    };
    activeStrokeRef.current = stroke;
    renderPreviewCanvas([...strokes, stroke]);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current || !activeStrokeRef.current) return;
    const pt = toCanvasPoint(e);
    if (!pt) return;
    activeStrokeRef.current.points.push(pt);
    renderPreviewCanvas([...strokes, activeStrokeRef.current]);
  };

  const handlePointerUp = () => {
    if (!drawingRef.current || !activeStrokeRef.current) return;
    drawingRef.current = false;
    const finished = activeStrokeRef.current;
    activeStrokeRef.current = null;
    setStrokes((prev) => [...prev, finished]);
  };

  const handleConfirm = () => {
    if (selectedMode === "preserve_original") {
      if (!cutoutUrl || !canvasRef.current) {
        setErrorMsg("请先执行本机抠图并核对边缘，再确认商品范围");
        return;
      }
      const finalCutout =
        strokes.length > 0 ? canvasRef.current.toDataURL("image/png") : cutoutUrl;
      const version = createMaskVersion(finalCutout);
      const maskData: ProductMaskData = {
        version,
        foregroundCutout: finalCutout,
        confirmed: true,
        confirmedAt: Date.now(),
        method: strokes.length > 0 ? `${cutoutMethod} + 手动修边` : cutoutMethod,
      };
      onApply(
        {
          productProtectionMode: "preserve_original",
          subjectProtection: true,
          productMaskVersion: version,
          productMask: maskData,
        },
        "已确认商品范围：后续生成将保留原图，仅生成背景与投影",
      );
      onClose();
      return;
    }

    onApply(
      {
        productProtectionMode: selectedMode,
        subjectProtection: toLegacySubjectProtection(selectedMode),
      },
      selectedMode === "ai_preserve"
        ? "已设为「AI 尽量保留」：出图可能微调包装，交付前需人工复核"
        : "已设为「创意改款」：允许重绘材质与配色，结果仅作概念图",
    );
    onClose();
  };

  const backdropStyle =
    backdrop === "checker"
      ? {
          backgroundImage:
            "linear-gradient(45deg, #2a2a28 25%, transparent 25%), linear-gradient(-45deg, #2a2a28 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #2a2a28 75%), linear-gradient(-45deg, transparent 75%, #2a2a28 75%)",
          backgroundSize: "16px 16px",
          backgroundPosition: "0 0, 0 8px, 8px -8px, -8px 0px",
          backgroundColor: "#1b1b19",
        }
      : backdrop === "dark"
        ? { backgroundColor: "#0d0d0c" }
        : { backgroundColor: "#f0eee9" };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="flex max-h-[88vh] w-full max-w-[820px] flex-col overflow-hidden rounded-2xl border border-line bg-surface text-ink shadow-2xl">
        <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-jade" />
            <h3 className="text-sm font-semibold">
              保护商品 · {node.name || `主图 #${node.id}`}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭保护商品抽屉"
            className="rounded-lg p-1 text-ink-2 transition hover:bg-surface-2 hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid min-h-0 flex-1 grid-cols-1 gap-0 overflow-y-auto md:grid-cols-[1fr_280px]">
          {/* Left: Preview & Edge Refine */}
          <div className="flex flex-col border-b border-line p-4 md:border-r md:border-b-0">
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <div className="flex items-center gap-1">
                {(["checker", "dark", "light"] as BackdropKind[]).map((b) => (
                  <button
                    key={b}
                    type="button"
                    onClick={() => setBackdrop(b)}
                    className={`rounded-md border px-2 py-0.5 transition ${
                      backdrop === b
                        ? "border-white/50 bg-white/12 text-white"
                        : "border-line bg-surface-2 text-ink-2 hover:text-ink"
                    }`}
                  >
                    {b === "checker" ? "棋盘格" : b === "dark" ? "深底" : "浅底"}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setZoomed((z) => !z)}
                  className="inline-flex items-center gap-1 rounded-md border border-line bg-surface-2 px-2 py-0.5 text-ink-2 hover:text-ink"
                >
                  {zoomed ? <ZoomOut className="h-3 w-3" /> : <ZoomIn className="h-3 w-3" />}
                  {zoomed ? "适应" : "100%"}
                </button>
              </div>
              {cutoutUrl && (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setBrushMode((m) => (m === "restore" ? "none" : "restore"))}
                    className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 transition ${
                      brushMode === "restore"
                        ? "border-jade/50 bg-jade/15 text-jade"
                        : "border-line bg-surface-2 text-ink-2 hover:text-ink"
                    }`}
                  >
                    <Paintbrush className="h-3 w-3" />
                    补回
                  </button>
                  <button
                    type="button"
                    onClick={() => setBrushMode((m) => (m === "erase" ? "none" : "erase"))}
                    className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 transition ${
                      brushMode === "erase"
                        ? "border-amber-400/50 bg-amber-500/15 text-amber-300"
                        : "border-line bg-surface-2 text-ink-2 hover:text-ink"
                    }`}
                  >
                    <Eraser className="h-3 w-3" />
                    擦除
                  </button>
                  <button
                    type="button"
                    disabled={strokes.length === 0}
                    onClick={() => setStrokes((prev) => prev.slice(0, -1))}
                    className="inline-flex items-center gap-1 rounded-md border border-line bg-surface-2 px-2 py-0.5 text-ink-2 hover:text-ink disabled:opacity-40"
                  >
                    <Undo2 className="h-3 w-3" />
                    撤销
                  </button>
                </div>
              )}
            </div>

            {brushMode !== "none" && cutoutUrl && (
              <div className="mb-2 flex items-center gap-2 text-[11px] text-ink-2">
                <span>笔刷大小</span>
                <input
                  type="range"
                  min={8}
                  max={72}
                  value={brushSize}
                  onChange={(e) => setBrushSize(Number(e.target.value))}
                  className="w-28 accent-jade"
                />
                <span>{brushSize}px</span>
              </div>
            )}

            <div
              style={backdropStyle}
              className="relative flex min-h-[280px] flex-1 items-center justify-center overflow-auto rounded-xl border border-line"
            >
              <canvas
                ref={canvasRef}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
                className={
                  zoomed
                    ? "max-w-none"
                    : "max-h-[420px] max-w-full object-contain"
                }
                style={{ cursor: brushMode === "none" ? "default" : "crosshair" }}
              />
              {busy && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/70 text-xs text-ink">
                  <Loader2 className="h-5 w-5 animate-spin text-jade" />
                  <span>{progressMsg || "本机抠图中…"}</span>
                </div>
              )}
            </div>
            {errorMsg && (
              <p className="mt-2 rounded-lg border border-amber-500/35 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-200">
                {errorMsg}
              </p>
            )}
          </div>

          {/* Right: Mode Selection & Gate */}
          <div className="flex flex-col justify-between gap-4 p-4">
            <div className="space-y-3">
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-ink">保护执行方式</p>
                {(
                  [
                    {
                      id: "preserve_original" as const,
                      title: "保留原图",
                      desc: "仅生成空场景，本机叠加确认过的前景与接触阴影。透明瓶/反光边缘需复核。",
                    },
                    {
                      id: "ai_preserve" as const,
                      title: "AI 尽量保留",
                      desc: "发送原图给模型换场景，包装和颜色可能微调，出图必须人工复核。",
                    },
                    {
                      id: "creative_redesign" as const,
                      title: "创意改款",
                      desc: "允许重绘材质、造型与配色，结果仅作概念图。",
                    },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedMode(item.id)}
                    className={`w-full rounded-xl border p-2.5 text-left transition ${
                      selectedMode === item.id
                        ? "border-jade/50 bg-jade/10"
                        : "border-line bg-surface-2/50 hover:border-line-strong"
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs font-medium">
                      <span>{item.title}</span>
                      {selectedMode === item.id && <Check className="h-3.5 w-3.5 text-jade" />}
                    </div>
                    <p className="mt-1 text-[10.5px] leading-4 text-ink-2">{item.desc}</p>
                  </button>
                ))}
              </div>

              {selectedMode === "preserve_original" && (
                <div className="space-y-2 rounded-xl border border-line bg-surface-2/40 p-3">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleRunCutout()}
                    className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-jade/40 bg-jade/12 px-3 py-2 text-xs font-medium text-jade transition hover:bg-jade/20 disabled:opacity-50"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    {cutoutUrl ? "重新本机 AI 抠图" : "本机 AI 抠图 (ISNet)"}
                  </button>
                  <p className="text-[10.5px] leading-4 text-muted">
                    {cutoutUrl
                      ? "请切换棋盘格/深浅底并放大检查瓶盖与标签边缘，确认后再提交。"
                      : "未确认遮罩前，禁止以「保留原图」名义提交生成任务。"}
                  </p>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-line pt-3">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-line bg-surface-2 px-3 py-1.5 text-xs text-ink-2 hover:text-ink"
              >
                取消
              </button>
              <button
                type="button"
                disabled={busy || (selectedMode === "preserve_original" && !cutoutUrl)}
                onClick={handleConfirm}
                className="rounded-lg bg-primary px-3.5 py-1.5 text-xs font-medium text-primary-foreground transition hover:opacity-90 disabled:opacity-45"
              >
                {selectedMode === "preserve_original" ? "确认商品范围" : "保存设置"}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
