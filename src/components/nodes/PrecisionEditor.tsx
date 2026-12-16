import { quote } from "@core/platform.ts";
import { subjectMask, checkQuality, type QualityReport } from "@core/imageQuality.ts";
import { maskPng } from "@core/imageFrame.ts";
import { cutoutRequest } from "@core/imageTask.ts";
import { QualityNote } from "./VersionList.tsx";
import { useReactFlow } from "@xyflow/react";
import * as Dialog from "@radix-ui/react-dialog";
import { Brush, Undo2, X, ShieldCheck, SlidersHorizontal, Sparkles } from "lucide-react";
import { useEffect, useRef, useState, type PointerEvent } from "react";
import { generateImageWithAi } from "@core/aiClient.ts";
import { imageInstruction, inferScope, type EditSession, type EditScope } from "@core/imageTask.ts";
import {
  loadBitmap,
  paintMask,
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
  both: "整图",
};
const chip =
  "inline-flex items-center justify-center gap-1 rounded-lg border border-line px-2 py-1.5 text-ink-2 hover:bg-fill-hover aria-pressed:border-accent-bright/60 aria-pressed:bg-accent/15 aria-pressed:text-accent-bright disabled:opacity-40";
const primary =
  "w-full rounded-xl bg-primary py-2.5 font-semibold text-primary-foreground disabled:opacity-40";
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
    <label className="flex items-center gap-2 text-ink-2">
      <span className="w-12 shrink-0">{label}</span>
      <input
        type="range"
        aria-label={label}
        className="min-w-0 flex-1 accent-accent"
        min={min}
        max={max}
        value={value}
        onChange={(e) => set(Number(e.target.value))}
      />
      <span className="w-7 text-right tabular-nums">{value}</span>
    </label>
  );
}

export function PrecisionEditor({ session }: { session: EditSession }) {
  const { fitView } = useReactFlow();
  const close = useCanvasStore((s) => s.closeImageEdit);
  const save = useCanvasStore((s) => s.saveImageEdit);
  const cfg = useCanvasStore((s) => s.aiConfig);
  const settings = useCanvasStore((s) => s.setSettingsOpen);
  const [image, setImage] = useState<HTMLImageElement>();
  const [scope, setScope] = useState(session.scope);
  const [brush, setBrush] = useState(36);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const active = useRef<Stroke | null>(null);
  const mask = useRef<HTMLCanvasElement>(null);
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
  const job = useRef<AbortController | null>(null);
  const requiresMask = scope !== "both";
  const ready = !!image && (!requiresMask || !!baseMask || strokes.some((s) => !s.erase));
  const nativeMask = !!cfg.maskModel?.trim() && requiresMask;
  const model = nativeMask ? cfg.maskModel! : cfg.imageModel;
  function clearMask() {
    setBaseMask(undefined);
    setStrokes([]);
    setMethod("");
    setErase(false);
    setError("");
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
  const remaining = useCanvasStore((s) => s.service?.usage.available);
  let quoteError = "";
  let label = model + " · " + cfg.baseUrl;
  if (cfg.platform) {
    try {
      const q = quote(cfg.platform, nativeMask ? "mask" : "edit");
      label = q.label + " · 余 " + (remaining ?? 0) + " 点";
      if (remaining !== undefined && q.cost > remaining)
        quoteError = "剩余 " + remaining + " 点，本次最多需要 " + q.cost + " 点。";
    } catch (e) {
      quoteError = (e as Error).message;
    }
  }
  const available = cfg.enabled && !!model.trim() && !!cfg.baseUrl.trim() && !quoteError;
  const dirty = Boolean(
    adjust.brightness || adjust.contrast || adjust.saturation || (adjust.tint && adjust.strength),
  );
  const undo = () => {
    if (!busy && !result) setStrokes((old) => old.slice(0, -1));
  };
  useEffect(() => {
    let live = true;
    loadBitmap(session.image)
      .then((img) => {
        if (!live) return;
        if (
          img.naturalWidth * img.naturalHeight > 16777216 ||
          Math.max(img.naturalWidth, img.naturalHeight) > 8192
        )
          return setError("图片过大，请先缩小原图");
        setImage(img);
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
  function commit() {
    if (!image || !result) return;
    save(session, result, [image.naturalWidth, image.naturalHeight], remote, report);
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
  function stop() {
    job.current?.abort();
    job.current = null;
    setBusy(false);
    setError(remote ? "已停止等待，已提交的请求仍可能计费" : "已停止本机处理");
  }
  async function preview() {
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
        const outcome = await generateImageWithAi(
          imageInstruction(text + location, scope, true),
          cfg,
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
          <div className="mb-4 flex items-center gap-3">
            <Dialog.Title className="shrink-0 text-base font-semibold">精准修图</Dialog.Title>
            <span className="truncate text-ink-2">{session.name}</span>
            <span className="ml-auto shrink-0 text-muted">
              {image && image.naturalWidth + " × " + image.naturalHeight}
            </span>
            <Dialog.Close
              disabled={busy}
              aria-label="关闭修图"
              className="rounded-lg p-1 hover:bg-fill-hover"
            >
              <X size={16} />
            </Dialog.Close>
          </div>
          <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_284px]">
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
                      style={result ? { clipPath: "inset(0 0 0 " + percent + "%)" } : undefined}
                    />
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
                {result ? (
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
                ) : (
                  <p className="text-ink-2">整图调整 · 保留画幅和透明度</p>
                )}
              </div>
            </div>
            <div className="flex min-w-0 flex-col gap-3">
              <fieldset disabled={busy || !!result} className="space-y-4">
                <div>
                  <p className="mb-2 font-medium">修改范围</p>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(Object.keys(scopes) as EditScope[]).map((key) => (
                      <button
                        key={key}
                        className={chip}
                        disabled={cutout && key !== "background"}
                        aria-pressed={scope === key}
                        onClick={() => {
                          if (key !== scope) {
                            setScope(key);
                            clearMask();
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
                  <div className="flex flex-wrap items-center gap-1">
                    <button
                      type="button"
                      className={chip}
                      onClick={() => void selectArea()}
                      disabled={!image}
                    >
                      {scope === "background" ? "智能选背景" : "智能选主体"}
                    </button>
                    <button
                      type="button"
                      className={chip}
                      aria-pressed={!erase}
                      onClick={() => setErase(false)}
                    >
                      补选
                    </button>
                    <button
                      type="button"
                      className={chip}
                      aria-pressed={erase}
                      onClick={() => setErase(true)}
                    >
                      擦除
                    </button>
                  </div>
                )}
                {method === "边缘估算" && (
                  <div className="space-y-1">
                    <Control label="容差" value={tolerance} min={4} max={120} set={setTolerance} />
                    <p className="text-muted">
                      提高容差可选取更多背景。重新智能选择会替换当前选区。
                    </p>
                  </div>
                )}
                <Dialog.Description
                  id="precision-hint"
                  className="flex items-start gap-1.5 text-xs leading-relaxed text-ink-2"
                >
                  <ShieldCheck size={16} className="shrink-0 text-jade" />
                  {requiresMask
                    ? (method ? method + " · 请检查并修正" : "请识别或涂抹要修改的") +
                      (scope === "region" ? "区域" : scopes[scope].slice(1)) +
                      "。只替换选区内的像素。"
                    : "整张图片都可以改变。如需保留背景，请选择「仅主体」并涂抹。"}
                </Dialog.Description>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    className={chip}
                    aria-pressed={!remote && !cutout}
                    onClick={() => {
                      setRemote(false);
                      setCutout(false);
                      setError("");
                    }}
                  >
                    <SlidersHorizontal size={14} />
                    本机调色
                  </button>
                  <button
                    className={chip}
                    aria-pressed={remote}
                    onClick={() => {
                      setRemote(true);
                      setCutout(false);
                      setError("");
                    }}
                  >
                    <Sparkles size={14} />
                    模型修图
                  </button>
                </div>
                <button
                  className={chip + " w-full mt-1"}
                  aria-pressed={cutout}
                  onClick={() => {
                    if (scope !== "background") clearMask();
                    setScope("background");
                    setCutout(true);
                    setRemote(false);
                  }}
                >
                  抠图 · 背景转透明
                </button>
                {cutout ? (
                  <p className="text-ink-2">选区将变透明，未选区域保留原图。请导出 PNG。</p>
                ) : remote ? (
                  <div className="space-y-2">
                    <textarea
                      aria-label="修图要求"
                      rows={3}
                      value={text}
                      onChange={(e) => {
                        setText(e.target.value);
                        setError("");
                      }}
                      placeholder="描述需要修改的内容，例如改成磨砂陶瓷"
                      className="w-full resize-none rounded-lg border border-line bg-well p-2.5 leading-relaxed outline-none focus:border-accent-bright"
                    />
                    {available ? (
                      <p className="break-all text-xs leading-relaxed text-ink-2">
                        {label}
                        <br />
                        {nativeMask
                          ? "将发送整图、指令和 PNG 遮罩。"
                          : "将发送整图、范围和指令。遮罩仅在本机合成。"}
                        {!cfg.platform && "可能收费。"}
                      </p>
                    ) : (
                      <p className="text-ink-2">
                        {quoteError || "未启用图片编辑模型。"}
                        <button className="underline" onClick={() => settings(true)}>
                          查看设置
                        </button>
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="space-y-3.5">
                    {session.instruction && (
                      <div className="space-y-1">
                        <p className="truncate" title={session.instruction}>
                          {session.instruction}
                        </p>
                        <p className="text-ink-2">
                          本机只应用下列参数。替换物体或材质请用模型修图。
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
                    <div className="flex items-center justify-between">
                      <label className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={!!adjust.tint}
                          onChange={(e) =>
                            update({ tint: e.target.checked ? "#EF4444" : undefined })
                          }
                        />
                        着色
                      </label>
                      <input
                        type="color"
                        aria-label="目标颜色"
                        className="h-6 w-10 cursor-pointer bg-transparent"
                        value={adjust.tint || "#EF4444"}
                        onChange={(e) => update({ tint: e.target.value })}
                      />
                      <button
                        className="text-muted hover:text-ink"
                        onClick={() => setAdjust(suggestedAdjustments(""))}
                      >
                        重置参数
                      </button>
                    </div>
                    {adjust.tint && (
                      <Control
                        label="强度"
                        min={0}
                        max={100}
                        value={adjust.strength}
                        set={(v) => update({ strength: v })}
                      />
                    )}
                  </div>
                )}
                <Control label="修改强度" min={1} max={100} value={mix} set={setMix} />
              </fieldset>
              {result && report && (
                <div>
                  <QualityNote report={report} detailed />
                  {report.warnings.length > 0 && (
                    <label className="mt-2 flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={accepted}
                        onChange={(e) => setAccepted(e.target.checked)}
                      />
                      已检查提示，仍要保存
                    </label>
                  )}
                </div>
              )}
              {error && (
                <p role="alert" className="break-words leading-relaxed text-rose-400">
                  {error}
                </p>
              )}
              <div className="mt-auto space-y-2">
                {busy ? (
                  <button className={primary} onClick={stop}>
                    处理中 · 停止等待
                  </button>
                ) : result ? (
                  <>
                    <button
                      className={primary}
                      disabled={!!report?.warnings.length && !accepted}
                      onClick={commit}
                    >
                      保存为新稿
                    </button>
                    <button className={chip + " w-full"} onClick={() => setResult("")}>
                      返回调整
                    </button>
                  </>
                ) : (
                  <button
                    className={primary}
                    disabled={!ready || (remote ? !available || !text.trim() : !dirty && !cutout)}
                    onClick={() => void preview()}
                  >
                    {!ready && requiresMask
                      ? "请先涂抹选区"
                      : remote
                        ? "确认发送 · 生成 1 张"
                        : cutout
                          ? "预览透明背景"
                          : "预览本机调整"}
                  </button>
                )}
                <p className="text-center text-[11px] text-muted">
                  {remote ? "已要求模型不加字 · 原图保留" : "本机处理 · 不上传图片"}
                </p>
              </div>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
