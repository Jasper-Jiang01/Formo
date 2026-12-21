import { configForTask, quote } from "@core/platform.ts";
import { subjectMask, checkQuality, type QualityReport } from "@core/imageQuality.ts";
import { runNeuralCutout } from "@core/smartCutout.ts";
import { maskPng } from "@core/imageFrame.ts";
import { cutoutRequest } from "@core/imageTask.ts";
import { QualityNote } from "./VersionList.tsx";
import { useReactFlow } from "@xyflow/react";
import * as Dialog from "@radix-ui/react-dialog";
import {
  Brush,
  Check,
  RotateCcw,
  Scissors,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Undo2,
  X,
} from "lucide-react";
import { useEffect, useRef, useState, type PointerEvent } from "react";
import { generateImageWithAi } from "@core/aiClient.ts";
import { imageInstruction, inferScope, type EditSession, type EditScope } from "@core/imageTask.ts";
import {
  composePixels,
  loadBitmap,
  paintMask,
  raster,
  renderEdit,
  suggestedAdjustments,
  type Stroke,
  type Adjustments,
} from "@core/pixelEdit.ts";
import { useCanvasStore } from "@/store/canvasStore.ts";

const scopes: Record<EditScope, string> = {
  region: "手涂选区",
  subject: "仅主体",
  background: "仅背景",
  both: "整张图片",
};
const chip =
  "inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-line bg-surface-2/60 px-2.5 text-xs font-medium text-ink-2 transition hover:border-line-strong hover:bg-fill-hover hover:text-ink aria-pressed:border-accent-bright/60 aria-pressed:bg-accent/15 aria-pressed:text-accent-bright disabled:cursor-not-allowed disabled:opacity-40";
const primary =
  "inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-xl bg-primary px-4 text-[13px] font-semibold text-primary-foreground transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40";
function regionHint(c: HTMLCanvasElement) {
  const { width: w, height: h } = c;
  const data = c.getContext("2d")!.getImageData(0, 0, w, h).data;
  let x = w,
    y = h,
    right = 0,
    bottom = 0;
  for (let k = 3; k < data.length; k += 4) {
    if (!data[k]) continue;
    const i = (k - 3) / 4;
    const row = Math.floor(i / w);
    x = Math.min(x, i % w);
    y = Math.min(y, row);
    right = Math.max(right, (i % w) + 1);
    bottom = Math.max(bottom, row + 1);
  }
  if (!right) throw new Error("选区为空，请重新涂抹");
  const pct = (v: number, n: number) => Math.round((v * 100) / n) + "%";
  return (
    "\nApproximate edit bounds from top-left: x " +
    pct(x, w) +
    " to " +
    pct(right, w) +
    ", y " +
    pct(y, h) +
    " to " +
    pct(bottom, h) +
    "."
  );
}
function Control({
  label,
  value,
  min,
  max,
  set,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  set: (v: number) => void;
}) {
  return (
    <label className="flex items-center gap-2.5 text-xs text-ink-2">
      <span className="w-14 shrink-0 whitespace-nowrap">{label}</span>
      <input
        type="range"
        aria-label={label}
        className="min-w-0 flex-1 cursor-pointer accent-accent"
        min={min}
        max={max}
        value={value}
        onChange={(e) => set(Number(e.target.value))}
      />
      <span className="w-8 shrink-0 text-right font-mono text-[11.5px] tabular-nums text-muted">
        {value}
      </span>
    </label>
  );
}

export function PrecisionEditor({ session }: { session: EditSession }) {
  const { fitView } = useReactFlow();
  const close = useCanvasStore((s) => s.closeImageEdit);
  const save = useCanvasStore((s) => s.saveImageEdit);
  const base = useCanvasStore((s) => s.aiConfig);
  const refreshPlatform = useCanvasStore((s) => s.refreshPlatform);
  const [image, setImage] = useState<HTMLImageElement>();
  const [scope, setScope] = useState(session.scope);
  const [brush, setBrush] = useState(36);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const active = useRef<Stroke | null>(null);
  const mask = useRef<HTMLCanvasElement>(null);
  const liveCanvas = useRef<HTMLCanvasElement>(null);
  const previewBase = useRef<{ width: number; height: number; data: Uint8ClampedArray } | null>(
    null,
  );
  const previewMask = useRef<HTMLCanvasElement | null>(null);
  const [text, setText] = useState(session.instruction);
  const [adjust, setAdjust] = useState(() => suggestedAdjustments(session.instruction));
  const [baseMask, setBaseMask] = useState<HTMLCanvasElement>();
  const [erase, setErase] = useState(false);
  const [method, setMethod] = useState("");
  const [tolerance, setTolerance] = useState(42);
  const [mix, setMix] = useState(100);
  const [report, setReport] = useState<QualityReport>();
  const [cutout, setCutout] = useState(() => cutoutRequest(session.instruction));
  const [accepted, setAccepted] = useState(false);
  const [remote, setRemote] = useState(
    () =>
      !cutoutRequest(session.instruction) &&
      Boolean(
        session.instruction &&
          /材质|质感|磨砂|替换|添加|移除|去掉|去除|修复|重绘|擦掉|风格|水彩|插画|换掉|换个背景|换背景|去字|去文字|擦除/.test(
            session.instruction,
          ),
      ),
  );
  const [result, setResult] = useState("");
  const [percent, setPercent] = useState(100);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [cutoutStatus, setCutoutStatus] = useState("");
  const job = useRef<AbortController | null>(null);
  const requiresMask = scope !== "both" && !cutout;
  const ready = !!image && (cutout || !requiresMask || !!baseMask || strokes.some((s) => !s.erase));
  const maskConfig = configForTask(base, "mask");
  const nativeMask = !!maskConfig.maskModel?.trim() && requiresMask;
  const cfg = nativeMask ? maskConfig : configForTask(base, "edit");
  const model = nativeMask ? cfg.maskModel! : cfg.imageModel;
  function clearMask() {
    setBaseMask(undefined);
    setStrokes([]);
    setMethod("");
    setErase(false);
    setError("");
  }
  async function runSmartCutout(targetImage = image) {
    if (!targetImage) return;
    job.current?.abort();
    const ctrl = new AbortController();
    job.current = ctrl;
    setBusy(true);
    setError("");
    setResult("");
    setCutoutStatus("正在启动本机 AI 神经抠图…");
    try {
      const { dataUrl, method: usedMethod } = await runNeuralCutout(session.image, {
        model: "isnet_fp16",
        signal: ctrl.signal,
        onProgress: (msg) => {
          if (!ctrl.signal.aborted) setCutoutStatus(msg);
        },
      });
      ctrl.signal.throwIfAborted();
      setBaseMask(undefined);
      setMethod(usedMethod);
      setStrokes([]);
      setErase(false);
      setReport(undefined);
      setAccepted(false);
      setPercent(100);
      setResult(dataUrl);
    } catch (e) {
      if (!ctrl.signal.aborted) {
        setError((e instanceof Error ? e.message : "智能抠图失败") + "，请检查网络或重试");
      }
    } finally {
      if (job.current === ctrl) {
        job.current = null;
        setBusy(false);
        setCutoutStatus("");
      }
    }
  }
  async function selectArea() {
    if (!image || job.current) return;
    const ctrl = new AbortController();
    job.current = ctrl;
    setBusy(true);
    setError("");
    try {
      const next = await subjectMask(image, scope === "background", ctrl.signal, tolerance);
      ctrl.signal.throwIfAborted();
      setBaseMask(next.canvas);
      setMethod(next.method);
      setStrokes([]);
      setErase(false);
    } catch (e) {
      if (!ctrl.signal.aborted) setError((e as Error).message);
    } finally {
      if (job.current === ctrl) {
        job.current = null;
        setBusy(false);
      }
    }
  }
  let quoteError = "";
  let editQuoteCost: number | undefined;
  if (cfg.platform) {
    try {
      editQuoteCost = quote(cfg.platform, nativeMask ? "mask" : "edit").cost;
    } catch (e) {
      quoteError = (e as Error).message;
    }
  }
  const available = cfg.enabled && !!model.trim() && !!cfg.baseUrl.trim() && !quoteError;
  const dirty = Boolean(
    adjust.brightness || adjust.contrast || adjust.saturation || (adjust.tint && adjust.strength),
  );
  const localGrading = !remote && !cutout;
  const livePreviewActive = localGrading && ready && dirty && !result;
  const undo = () => {
    if (!busy && !result) setStrokes((old) => old.slice(0, -1));
  };
  useEffect(() => {
    let live = true;
    previewBase.current = null;
    loadBitmap(session.image)
      .then((img) => {
        if (!live) return;
        if (
          img.naturalWidth * img.naturalHeight > 16777216 ||
          Math.max(img.naturalWidth, img.naturalHeight) > 8192
        )
          return setError("图片过大，请先缩小原图");
        try {
          const maxEdge = 720;
          const scale = Math.min(1, maxEdge / Math.max(img.naturalWidth, img.naturalHeight));
          const pw = Math.max(1, Math.round(img.naturalWidth * scale));
          const ph = Math.max(1, Math.round(img.naturalHeight * scale));
          const ctx = raster(img, pw, ph);
          previewBase.current = {
            width: pw,
            height: ph,
            data: ctx.getImageData(0, 0, pw, ph).data,
          };
        } catch (e) {
          previewBase.current = null;
          setError(e instanceof Error ? e.message : "无法读取图片像素用于实时预览");
        }
        setImage(img);
        if (cutoutRequest(session.instruction)) {
          void runSmartCutout(img);
        }
      })
      .catch((e) => {
        if (live) setError(e.message);
      });
    return () => {
      live = false;
      job.current?.abort();
    };
  }, [session.image]);
  useEffect(() => {
    const c = mask.current,
      ctx = c?.getContext("2d");
    if (!ctx || !c) return;
    ctx.clearRect(0, 0, c.width, c.height);
    if (baseMask) ctx.drawImage(baseMask, 0, 0, c.width, c.height);
    for (const s of strokes) paintMask(ctx, s);
  }, [strokes, image, baseMask]);
  useEffect(() => {
    if (!livePreviewActive) return;
    const raf = requestAnimationFrame(() => {
      const canvas = liveCanvas.current;
      const base = previewBase.current;
      if (!canvas || !base) return;
      if (canvas.width !== base.width || canvas.height !== base.height) {
        canvas.width = base.width;
        canvas.height = base.height;
      }
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      let maskData: Uint8ClampedArray | undefined;
      if (requiresMask && mask.current) {
        let pm = previewMask.current;
        if (!pm) {
          pm = document.createElement("canvas");
          previewMask.current = pm;
        }
        if (pm.width !== base.width || pm.height !== base.height) {
          pm.width = base.width;
          pm.height = base.height;
        }
        const mctx = pm.getContext("2d");
        if (mctx) {
          mctx.clearRect(0, 0, base.width, base.height);
          mctx.drawImage(mask.current, 0, 0, base.width, base.height);
          maskData = mctx.getImageData(0, 0, base.width, base.height).data;
        }
      }
      const nextPixels = composePixels(base.data, maskData, adjust, undefined, {
        strength: mix,
        cutout: false,
        allowNoChange: true,
      });
      ctx.putImageData(new ImageData(nextPixels, base.width, base.height), 0, 0);
    });
    return () => cancelAnimationFrame(raf);
  }, [livePreviewActive, image, adjust, mix, requiresMask, baseMask, strokes]);
  function point(e: PointerEvent<HTMLCanvasElement>): [number, number] {
    const c = e.currentTarget,
      rect = c.getBoundingClientRect();
    return [
      ((e.clientX - rect.left) * c.width) / rect.width,
      ((e.clientY - rect.top) * c.height) / rect.height,
    ];
  }
  function finishStroke() {
    const stroke = active.current;
    if (!stroke) return;
    active.current = null;
    setStrokes((old) => [...old, stroke]);
    setError("");
  }
  function update(patch: Partial<Adjustments>) {
    setAdjust((v) => ({ ...v, ...patch }));
    setError("");
  }
  function finishSave() {
    const { selectedIds, imageEdit } = useCanvasStore.getState();
    if (!imageEdit && selectedIds.length === 1)
      requestAnimationFrame(
        () =>
          void fitView({
            nodes: [{ id: String(selectedIds[0]) }],
            padding: 0.24,
            maxZoom: 1,
            duration: 220,
          }),
      );
  }
  function commit() {
    if (!image || !result) return;
    save(session, result, [image.naturalWidth, image.naturalHeight], remote, report);
    finishSave();
  }
  function commitLocal() {
    if (!ready || !image || !dirty || busy) return;
    const paint = requiresMask ? mask.current : undefined;
    if (requiresMask && !paint) return setError("选区不可用");
    setError("");
    try {
      const output = renderEdit(image, paint ?? undefined, adjust, undefined, {
        strength: mix,
        cutout: false,
      });
      save(session, output, [image.naturalWidth, image.naturalHeight], false, undefined);
      finishSave();
    } catch (e) {
      setError((e instanceof Error ? e.message : "调色保存失败") + "，已保留原图");
    }
  }
  function stop() {
    job.current?.abort();
    job.current = null;
    setBusy(false);
    setError(remote ? "已停止等待，已提交的请求仍可能计费" : "已停止本机处理");
  }
  async function preview() {
    if (cutout) {
      await runSmartCutout();
      return;
    }
    if (!ready || !image || busy || job.current) return;
    const paint = requiresMask ? mask.current : undefined;
    if (requiresMask && !paint) return setError("选区不可用");
    if (remote) {
      const inferred = inferScope(text);
      if (
        (inferred !== "both" && scope === "both") ||
        (inferred === "subject" && scope === "background") ||
        (inferred === "background" && scope === "subject")
      )
        return setError("指令与所选范围不一致，请检查修改范围和涂抹区域");
    }
    setBusy(true);
    setError("");
    const ctrl = new AbortController();
    job.current = ctrl;
    try {
      let candidate;
      const location = paint ? regionHint(paint) : "";
      setReport(undefined);
      setAccepted(false);
      if (remote) {
        const approved = await useCanvasStore.getState().requestAi(
          nativeMask ? "mask" : "edit", "AI 精修", ctrl.signal, session.image,
        );
        if (!approved || ctrl.signal.aborted) return;
        const outcome = await generateImageWithAi(
          imageInstruction(text + location, scope, true),
          approved,
          session.image,
          ctrl.signal,
          { requireSource: true, mask: nativeMask && paint ? maskPng(paint) : undefined },
        );
        ctrl.signal.throwIfAborted();
        if (!outcome.data) throw new Error(outcome.error || "图片编辑失败");
        candidate = await loadBitmap(outcome.data);
      }
      ctrl.signal.throwIfAborted();
      const output = renderEdit(image, paint ?? undefined, adjust, candidate, {
        strength: mix,
        cutout,
      });
      if (remote) {
        const q = await checkQuality(output, session.image, ctrl.signal);
        ctrl.signal.throwIfAborted();
        setReport(q);
      }
      setPercent(100);
      setResult(output);
    } catch (e) {
      if (!ctrl.signal.aborted)
        setError((e instanceof Error ? e.message : "修图失败") + "，已保留原图");
    } finally {
      if (job.current === ctrl) {
        job.current = null;
        setBusy(false);
      }
    }
  }
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-canvas/75 backdrop-blur-sm" />
        <Dialog.Content
          aria-describedby="precision-hint"
          onKeyDown={(e) => {
            if (
              (e.metaKey || e.ctrlKey) &&
              e.key === "z" &&
              !(e.target instanceof HTMLTextAreaElement)
            ) {
              e.preventDefault();
              undo();
            }
          }}
          className="fixed left-1/2 top-1/2 z-50 max-h-[94dvh] w-[min(1040px,96vw)] -translate-x-1/2 -translate-y-1/2 overflow-auto rounded-[22px] border border-line-strong bg-surface p-5 text-xs text-ink shadow-2xl"
        >
          <div className="mb-4 flex items-center gap-2.5 border-b border-line/70 pb-3.5">
            <Dialog.Title className="shrink-0 text-[16px] font-semibold tracking-tight text-ink">
              局部精修
            </Dialog.Title>
            <span className="truncate rounded-md border border-line bg-well px-2 py-0.5 text-[11px] text-ink-2">
              {session.name}
            </span>
            <span className="ml-auto shrink-0 font-mono text-[11.5px] tabular-nums text-muted">
              {image && image.naturalWidth + " × " + image.naturalHeight}
            </span>
            <Dialog.Close
              disabled={busy}
              aria-label="关闭修图"
              className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-ink-2 transition hover:bg-fill-hover hover:text-ink"
            >
              <X size={15} />
            </Dialog.Close>
          </div>
          <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_304px]">
            <div className="flex min-w-0 flex-col">
              <div className="grid min-h-48 flex-1 place-items-center overflow-hidden rounded-2xl border border-line bg-well">
                {image ? (
                  <div
                    className="relative w-fit max-w-full"
                    style={
                      cutout
                        ? {
                            background:
                              "repeating-conic-gradient(var(--al-line-strong) 0 25%, var(--al-well) 0 50%) 0 0 / 20px 20px",
                          }
                        : undefined
                    }
                  >
                    <img
                      src={session.image}
                      alt="待编辑原图"
                      draggable={false}
                      className="block max-h-[54dvh] max-w-full object-contain"
                      style={
                        result || livePreviewActive
                          ? { clipPath: "inset(0 0 0 " + percent + "%)" }
                          : undefined
                      }
                    />
                    {livePreviewActive && (
                      <>
                        <canvas
                          ref={liveCanvas}
                          aria-label="实时调色预览"
                          className="pointer-events-none absolute inset-0 h-full w-full"
                          style={{ clipPath: "inset(0 " + (100 - percent) + "% 0 0)" }}
                        />
                        {percent > 0 && percent < 100 && (
                          <span
                            className="pointer-events-none absolute inset-y-0 w-0.5 bg-primary"
                            style={{ left: percent + "%" }}
                          />
                        )}
                      </>
                    )}
                    <canvas
                      ref={mask}
                      width={image.naturalWidth}
                      height={image.naturalHeight}
                      aria-label="涂抹要修改的位置"
                      className={
                        "absolute inset-0 h-full w-full touch-none cursor-crosshair opacity-60 " +
                        (!requiresMask || result || busy ? "pointer-events-none invisible" : "")
                      }
                      style={{ filter: "drop-shadow(0 0 2px var(--al-accent))" }}
                      onPointerDown={(e) => {
                        if (!e.isPrimary || e.button !== 0 || active.current) return;
                        const c = e.currentTarget;
                        c.setPointerCapture(e.pointerId);
                        const stroke = {
                          size: (brush * c.width) / c.getBoundingClientRect().width,
                          points: [point(e)],
                          erase,
                        };
                        active.current = stroke;
                        paintMask(c.getContext("2d")!, stroke);
                      }}
                      onPointerMove={(e) => {
                        const stroke = active.current;
                        if (!e.isPrimary || !stroke) return;
                        const last = stroke.points.at(-1)!;
                        const next = point(e);
                        stroke.points.push(next);
                        paintMask(e.currentTarget.getContext("2d")!, {
                          size: stroke.size,
                          points: [last, next],
                          erase: stroke.erase,
                        });
                      }}
                      onPointerUp={finishStroke}
                      onLostPointerCapture={finishStroke}
                    />
                    {result && (
                      <>
                        <img
                          className="absolute inset-0 h-full w-full"
                          draggable={false}
                          style={{ clipPath: "inset(0 " + (100 - percent) + "% 0 0)" }}
                          alt="修图预览"
                          src={result}
                        />
                        {percent > 0 && percent < 100 && (
                          <span
                            className="absolute inset-y-0 w-0.5 bg-primary"
                            style={{ left: percent + "%" }}
                          />
                        )}
                      </>
                    )}
                  </div>
                ) : (
                  <p className="text-muted">{error ? "原图不可用" : "正在读取图片…"}</p>
                )}
              </div>
              <div className="mt-3 flex min-h-8 items-center gap-3">
                {result || (livePreviewActive && !requiresMask) ? (
                  <>
                    <button onClick={() => setPercent(0)}>原图</button>
                    <input
                      type="range"
                      aria-label="修图对比"
                      className="min-w-0 flex-1 accent-accent"
                      value={percent}
                      onChange={(e) => setPercent(Number(e.target.value))}
                    />
                    <button onClick={() => setPercent(100)}>修改后</button>
                  </>
                ) : requiresMask ? (
                  <>
                    <Brush size={15} />
                    <div className="flex-1">
                      <Control label="笔刷" value={brush} min={4} max={120} set={setBrush} />
                    </div>
                    <button disabled={busy || !strokes.length} onClick={undo} className={chip}>
                      <Undo2 size={13} />
                      撤销
                    </button>
                    <button
                      disabled={busy || (!strokes.length && !baseMask)}
                      onClick={clearMask}
                      className={chip}
                    >
                      清空
                    </button>
                  </>
                ) : cutout ? (
                  <p className="text-xs text-muted">
                    {busy
                      ? cutoutStatus || "正在使用 ISNet 神经网络智能抠图…"
                      : "本机 ISNet 神经抠图，不上传原图、不消耗积分，自动输出透明底 PNG"}
                  </p>
                ) : (
                  <p className="text-xs text-muted">当前为整图调整，将自动保留原图比例与透明通道</p>
                )}
              </div>
            </div>
            <div className="flex min-w-0 flex-col gap-4">
              <fieldset disabled={busy || !!result} className="space-y-3.5">
                {/* Section 1: Scope (hidden in smart cutout mode — no manual brushing needed) */}
                {!cutout && (
                  <>
                    <div className="space-y-2">
                      <p className="text-[11.5px] font-medium text-ink-2">调整范围</p>
                      <div className="grid grid-cols-2 gap-1.5">
                        {(Object.keys(scopes) as EditScope[]).map((key) => (
                          <button
                            key={key}
                            className={chip}
                            aria-pressed={scope === key}
                            onClick={() => {
                              if (key !== scope) {
                                setScope(key);
                                clearMask();
                                setPercent(100);
                                setError("");
                              }
                            }}
                          >
                            {scopes[key]}
                          </button>
                        ))}
                      </div>
                    </div>
                    {requiresMask && (
                      <div className="grid grid-cols-[1fr_auto_auto] items-center gap-1.5">
                        <button
                          type="button"
                          className={chip}
                          onClick={() => void selectArea()}
                          disabled={!image}
                        >
                          {scope === "background" ? "自动选背景" : "自动选主体"}
                        </button>
                        <button
                          type="button"
                          className={chip}
                          aria-pressed={!erase}
                          onClick={() => setErase(false)}
                        >
                          涂抹
                        </button>
                        <button
                          type="button"
                          className={chip}
                          aria-pressed={erase}
                          onClick={() => setErase(true)}
                        >
                          橡皮擦
                        </button>
                      </div>
                    )}
                    <Dialog.Description
                      id="precision-hint"
                      className="flex items-start gap-2 rounded-xl border border-line/70 bg-well/65 px-3 py-2 text-[11.5px] leading-relaxed text-ink-2"
                    >
                      <ShieldCheck size={15} className="mt-0.5 shrink-0 text-jade" />
                      <span>
                        {requiresMask
                          ? (method ? `${method}已识别 · ` : "请在左侧涂抹需要修改的") +
                            (scope === "region" ? "区域" : scopes[scope].slice(1)) +
                            "，仅替换高亮区域内的画面。"
                          : "当前会调整整张图片；如需保留背景，可切到「仅主体」或「手涂选区」。"}
                      </span>
                    </Dialog.Description>
                  </>
                )}
                {method === "边缘估算" && (
                  <div className="space-y-1.5 rounded-xl border border-line bg-well/65 p-3">
                    <Control label="选区容差" value={tolerance} min={4} max={120} set={setTolerance} />
                    <p className="text-[11px] leading-relaxed text-muted">
                      调高容差可选中更大范围的背景，重新抠图即可生效。
                    </p>
                  </div>
                )}

                {/* Section 2: Mode */}
                <div className="space-y-2">
                  <p className="text-[11.5px] font-medium text-ink-2">处理方式</p>
                  <div className="grid grid-cols-2 gap-1 rounded-xl border border-line bg-well p-1">
                    <button
                      type="button"
                      className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg text-xs font-medium text-ink-2 transition hover:text-ink aria-pressed:bg-surface-2 aria-pressed:text-ink aria-pressed:shadow-sm"
                      aria-pressed={!remote && !cutout}
                      onClick={() => {
                        setRemote(false);
                        setCutout(false);
                        setPercent(100);
                        setError("");
                      }}
                    >
                      <SlidersHorizontal size={13} />
                      快速调色
                    </button>
                    <button
                      type="button"
                      className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg text-xs font-medium text-ink-2 transition hover:text-ink aria-pressed:bg-surface-2 aria-pressed:text-ink aria-pressed:shadow-sm"
                      aria-pressed={remote}
                      onClick={() => {
                        setRemote(true);
                        setCutout(false);
                        setPercent(100);
                        setError("");
                      }}
                    >
                      <Sparkles size={13} />
                      AI 精修
                    </button>
                  </div>
                  <button
                    type="button"
                    className={chip + " w-full"}
                    aria-pressed={cutout}
                    onClick={() => {
                      clearMask();
                      setScope("background");
                      setCutout(true);
                      setRemote(false);
                      if (image) void runSmartCutout(image);
                    }}
                  >
                    <Scissors size={13} />
                    一键抠图（去除背景）
                  </button>
                </div>

                {/* Section 3: Parameters */}
                <div className="space-y-3 rounded-xl border border-line bg-well/65 p-3.5">
                  {cutout ? (
                    <Dialog.Description
                      id="precision-hint"
                      className="text-[11.5px] leading-relaxed text-ink-2"
                    >
                      {method ? `已通过${method}分离前景主体，` : "点击即可自动识别前景主体并去除背景，"}
                      保存后可导出透明底 PNG，无需手动涂抹。
                    </Dialog.Description>
                  ) : remote ? (
                    <div className="space-y-2.5">
                      <textarea
                        aria-label="修图要求"
                        rows={3}
                        value={text}
                        onChange={(e) => {
                          setText(e.target.value);
                          setError("");
                        }}
                        placeholder="描述你想修改的内容，例如：把衣服换成浅粉色、背景增加柔和阳光…"
                        className="w-full resize-none rounded-lg border border-line bg-surface p-2.5 text-xs leading-relaxed text-ink placeholder:text-muted/75 outline-none focus:border-accent-bright"
                      />
                      {available ? (
                        <p className="text-[11px] leading-relaxed text-muted">
                          {nativeMask
                            ? "将按选区遮罩进行 AI 局部重绘，未涂抹区域自动保护。"
                            : "AI 将结合范围与指令重绘，并仅在本地将结果合成到选区内。"}
                        </p>
                      ) : (
                        <p className="text-[11.5px] text-amber-300">
                          {quoteError || "平台修图服务暂不可用。"}
                          <button
                            type="button"
                            className="ml-1 underline underline-offset-2"
                            onClick={() => void refreshPlatform()}
                          >
                            刷新报价
                          </button>
                        </p>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {session.instruction && (
                        <div className="rounded-lg border border-line/70 bg-surface/60 px-2.5 py-2 text-[11px] text-ink-2">
                          <p className="truncate font-medium text-ink" title={session.instruction}>
                            {session.instruction}
                          </p>
                          <p className="mt-0.5 text-muted">
                            快速调色仅调整色彩参数；如需换物体或材质请切到「AI 精修」。
                          </p>
                        </div>
                      )}
                      {(
                        [
                          ["brightness", "亮度"],
                          ["contrast", "对比度"],
                          ["saturation", "饱和度"],
                        ] as const
                      ).map(([key, label]) => (
                        <Control
                          key={key}
                          label={label}
                          min={-100}
                          max={100}
                          value={adjust[key]}
                          set={(v) => update({ [key]: v })}
                        />
                      ))}
                      <div className="flex items-center justify-between gap-2 pt-0.5">
                        <button
                          type="button"
                          onClick={() =>
                            update({ tint: adjust.tint ? undefined : "#EF4444" })
                          }
                          className="inline-flex items-center gap-2 text-xs text-ink-2 transition hover:text-ink"
                        >
                          <span
                            aria-hidden="true"
                            className={`grid h-4 w-4 shrink-0 place-items-center rounded border transition ${
                              adjust.tint
                                ? "border-accent-bright bg-accent text-white"
                                : "border-line-strong bg-surface text-transparent"
                            }`}
                          >
                            <Check className="h-3 w-3 stroke-[2.5]" />
                          </span>
                          <span className="whitespace-nowrap">色调叠加</span>
                        </button>
                        <div className="flex items-center gap-2.5">
                          <label
                            className="relative grid h-6 w-8 cursor-pointer place-items-center overflow-hidden rounded-md border border-line-strong"
                            style={{ backgroundColor: adjust.tint || "#EF4444" }}
                            title="选择叠加色调"
                          >
                            <input
                              type="color"
                              aria-label="目标颜色"
                              className="absolute inset-0 cursor-pointer opacity-0"
                              value={adjust.tint || "#EF4444"}
                              onChange={(e) => update({ tint: e.target.value })}
                            />
                          </label>
                          <button
                            type="button"
                            className="inline-flex items-center gap-1 whitespace-nowrap text-[11.5px] text-muted transition hover:text-ink"
                            onClick={() => {
                              setAdjust(suggestedAdjustments(""));
                              setMix(100);
                              setPercent(100);
                              setError("");
                            }}
                          >
                            <RotateCcw className="h-3 w-3" />
                            重置
                          </button>
                        </div>
                      </div>
                      {adjust.tint && (
                        <Control
                          label="叠加浓度"
                          min={0}
                          max={100}
                          value={adjust.strength}
                          set={(v) => update({ strength: v })}
                        />
                      )}
                    </div>
                  )}
                  <div className="border-t border-line/70 pt-3">
                    <Control
                      label={remote ? "融合强度" : "整体强度"}
                      min={1}
                      max={100}
                      value={mix}
                      set={setMix}
                    />
                  </div>
                </div>
              </fieldset>
              {result && report && (
                <div>
                  <QualityNote report={report} detailed />
                  {report.warnings.length > 0 && (
                    <label className="mt-2 flex items-center gap-2 text-xs text-ink-2">
                      <input
                        type="checkbox"
                        checked={accepted}
                        onChange={(e) => setAccepted(e.target.checked)}
                      />
                      已核对提示，仍要保存
                    </label>
                  )}
                </div>
              )}
              {error && (
                <p
                  role="alert"
                  className="break-words rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs leading-relaxed text-rose-300"
                >
                  {error}
                </p>
              )}
              <div className="mt-auto space-y-2 pt-1">
                {busy ? (
                  <button className={primary} onClick={stop}>
                    {cutout && cutoutStatus ? cutoutStatus : "正在处理… 点击取消"}
                  </button>
                ) : result ? (
                  <>
                    <button
                      className={primary}
                      disabled={!!report?.warnings.length && !accepted}
                      onClick={commit}
                    >
                      保存为新版本
                    </button>
                    <button className={chip + " w-full"} onClick={() => setResult("")}>
                      返回继续调整
                    </button>
                  </>
                ) : localGrading ? (
                  <button
                    className={primary}
                    disabled={!ready || !dirty}
                    onClick={commitLocal}
                  >
                    {!ready && requiresMask ? "请先在左侧涂抹选区" : "保存为新版本"}
                  </button>
                ) : (
                  <button
                    className={primary}
                    disabled={!ready || (remote ? !available || !text.trim() : !cutout)}
                    onClick={() => void preview()}
                  >
                    {!ready && requiresMask
                      ? "请先在左侧涂抹选区"
                      : cutout
                        ? "一键智能抠图"
                        : editQuoteCost
                          ? `开始 AI 精修 · ${editQuoteCost} 积分`
                          : "开始 AI 精修"}
                  </button>
                )}
                <p className="text-center text-[11px] text-ink-2/70">
                  {remote
                    ? "仅按指令修改 · 原图自动保留可对比"
                    : "实时本地处理 · 不上传图片、不消耗积分"}
                </p>
              </div>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
