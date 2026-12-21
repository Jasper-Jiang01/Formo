import { CreditDialog } from "@/components/ui/CreditDialog.tsx";
import { SmoothCollapse } from "@/nodes/SmoothCollapse.tsx";
import { useEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  Brush,
  Check,
  Columns2,
  Download,
  ImagePlus,
  LoaderCircle,
  Maximize2,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog.tsx";
import { openCreditPacks, useCanvasStore } from "@/store/canvasStore.ts";
import { materialQuote } from "@/store/materialActions.ts";
import {
  DEFAULT_MATERIAL,
  MATERIALS,
  materialInput,
  materialSettings,
  materialSource,
} from "@core/material.ts";
import { renderMaterial } from "@core/materialRender.ts";
import { needsCloudAuth } from "@core/platform.ts";
import { NodeFrame } from "./NodeFrame.tsx";
import { MaterialSample } from "./MaterialSample.tsx";
import { MaterialSelectionDialog } from "./MaterialSelectionDialog.tsx";
import type { AlteraNodeProps } from "./types.ts";
import "./material.css";

const pill =
  "rounded-full bg-node-bg/90 border border-node-border px-2.5 py-1 text-[11px] font-medium text-node-ink";
const primary =
  "inline-flex flex-1 items-center justify-center gap-1.5 rounded-[14px] bg-primary px-3 h-9 font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-40";
const secondary =
  "inline-flex items-center justify-center gap-1.5 rounded-[14px] bg-node-btn px-3 h-9 font-medium text-node-ink hover:bg-node-btn-hover disabled:opacity-40";

export function MaterialNode({ data: { node }, selected }: AlteraNodeProps) {
  const source = useCanvasStore((s) => materialSource(s.nodes, s.edges, node.id));
  const update = useCanvasStore((s) => s.updateNode);
  const add = useCanvasStore((s) => s.addNodeConnected);
  const apply = useCanvasStore((s) => s.applyMaterial);
  const attach = useCanvasStore((s) => s.attachImageSource);
  const cancel = useCanvasStore((s) => s.cancelExplore);
  const cfg = useCanvasStore((s) => s.aiConfig);
  const service = useCanvasStore((s) => s.service);
  const needsLogin = needsCloudAuth(service);
  const settings = materialSettings(node.materialSettings);
  const input = materialInput(node, source);
  const active = MATERIALS.find((m) => m.id === settings.preset)!;
  const file = useRef<HTMLInputElement>(null);
  const [strengthDraft, setStrengthDraft] = useState<number>();
  const strength = strengthDraft ?? settings.strength;
  const [large, setLarge] = useState(false);
  const [compare, setCompare] = useState(false);
  const [split, setSplit] = useState(50);
  const [confirm, setConfirm] = useState<string>();
  const [editingMask, setEditingMask] = useState<string>();
  const [reading, setReading] = useState(false);
  const [preview, setPreview] = useState<{
    image?: string;
    error?: string;
    key: string;
    src: string;
    strength: number;
  }>();
  const busy = node.status === "running";
  const committed = Boolean(
    input &&
      node.image &&
      !node.stale &&
      node.materialResult?.stamp === input.stamp &&
      strengthDraft === undefined,
  );
  const compact = committed && !selected && !busy && !editingMask && !confirm;
  const quote = materialQuote(cfg, input?.stamp ?? "");
  const original = input?.image;
  // Keep the last frame while dragging, but never show pixels from a different input.
  const previewKey = input?.stamp ?? "";
  const showSample = preview?.key === previewKey && preview.src === original;
  const error = showSample ? preview.error : undefined;
  const previewImage = showSample ? preview.image : undefined;
  const waiting = !!input && !committed && !previewImage && !error;
  const ready = showSample && !!previewImage && preview.strength === strength;
  useEffect(() => {
    if (!original || committed) {
      setPreview(undefined);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void renderMaterial(
        original,
        {
          preset: settings.preset,
          keepColor: settings.keepColor,
          subjectOnly: settings.subjectOnly,
          strength,
        },
        large ? 1280 : 640,
        controller.signal,
        input?.mask,
      ).then(
        (result) => {
          if (!controller.signal.aborted)
            setPreview({ image: result.image, key: previewKey, src: original, strength });
        },
        (cause: Error) => {
          if (!controller.signal.aborted)
            setPreview({ error: cause.message, key: previewKey, src: original, strength });
        },
      );
    }, 32);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [
    original,
    committed,
    previewKey,
    large,
    input?.mask,
    strength,
    settings.preset,
    settings.subjectOnly,
    settings.keepColor,
  ]);

  const change = (patch: Partial<typeof settings>) => {
    if (
      Object.entries(patch).every(
        ([key, value]) => settings[key as keyof typeof settings] === value,
      )
    )
      return;
    setConfirm(undefined);
    update(node.id, {
      materialSettings: { ...settings, ...patch },
      runMessage: undefined,
      status: node.image ? "stale" : "idle",
    });
  };
  const changeSelection = (mask?: string) => {
    if (!input) return;
    setEditingMask(undefined);
    update(node.id, {
      materialSelection: mask ? { sourceStamp: input.sourceStamp, image: mask } : undefined,
      status: node.image ? "stale" : "idle",
      runMessage: undefined,
    });
  };
  const commitStrength = () => {
    if (strengthDraft !== undefined && strengthDraft !== settings.strength)
      change({ strength: strengthDraft });
    setStrengthDraft(undefined);
  };
  const upload = async (chosen?: File) => {
    if (!chosen || reading || source) return;
    setReading(true);
    try {
      await attach(node.id, chosen);
    } finally {
      setReading(false);
    }
  };
  const next = (kind: "generate" | "edit") => add(node.id, kind, node.x + 460, node.y);
  const current = node.materialResult?.method === "ai" ? "AI 重塑" : "已应用";
  const message =
    node.status === "error"
      ? node.runMessage
      : error ||
        (committed && node.materialResult?.warning) ||
        (source &&
          !input &&
          (source.disabled
            ? "输入已暂停"
            : source.status === "error"
              ? "请先修复上游错误"
              : source.stale
                ? "请先更新上游结果"
                : "等待上游图片，排版稿仅使用底图，请选择含底图的方向"));
  const staleLabel = node.materialResult?.method === "ai" ? "旧 AI 稿待更新" : "待重新应用";

  const comparison = original && (
    <>
      <img
        src={original}
        alt="材质转换原图"
        draggable={false}
        className="absolute inset-0 size-full object-contain"
        style={{
          clipPath:
            committed || previewImage
              ? "inset(0 " + (compare ? 100 - split : 100) + "% 0 0)"
              : undefined,
        }}
      />
      {(committed || previewImage) && (
        <img
          src={committed ? node.image : previewImage}
          draggable={false}
          alt={active.name + (committed ? "结果" : "预览")}
          className="absolute inset-0 size-full object-contain"
          style={{ clipPath: compare ? "inset(0 0 0 " + split + "%)" : undefined }}
        />
      )}
      {compare && (
        <div className="nodrag nopan absolute inset-0">
          <span
            className="pointer-events-none absolute inset-y-0 w-px bg-primary"
            style={{ left: split + "%" }}
          >
            <span className="absolute top-1/2 grid size-6 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-primary text-primary-foreground">
              ↔
            </span>
          </span>
          <input
            className="absolute inset-0 size-full cursor-ew-resize opacity-0"
            type="range"
            aria-label="左右对比原图与材质效果"
            min="1"
            max="99"
            value={split}
            onChange={(e) => setSplit(Number(e.target.value))}
          />
        </div>
      )}
      <button
        type="button"
        title="左侧原图，右侧材质效果"
        aria-pressed={compare}
        disabled={!committed && !previewImage}
        className={pill + " nodrag nopan absolute right-2 top-2 flex items-center gap-1"}
        onClick={() => setCompare(!compare)}
      >
        <Columns2 size={13} />
        {compare ? "结束对比" : "对比"}
      </button>
    </>
  );
  const canEnlarge = Boolean(original && (committed || previewImage));
  return (
    <NodeFrame
      node={node}
      selected={selected}
      disableEditDialog
      widthOverride={380}
      headerRight={
        <span className={`rounded-full px-2.5 py-0.5 text-[11.5px] font-medium ${committed ? "bg-node-ok-bg text-node-ok-fg" : "bg-node-chip text-node-ink-2"}`}>
          {busy
            ? "处理中"
            : node.stale
              ? staleLabel
              : committed
                ? current
                : source
                  ? "本机预览"
                  : "材质试样"}
        </span>
      }
      hideQuickExtend={!committed || busy}
      quickExtendTitle="用材质结果继续探索"
      onQuickExtend={() => next("generate")}
      toolbarActions={
        <>
          {canEnlarge && (
            <button
              type="button"
              className="flex h-7 items-center gap-1 rounded-lg px-2 hover:bg-fill-hover"
              onClick={() => setLarge(true)}
            >
              <Maximize2 size={14} />
              放大查看
            </button>
          )}
          <button
            type="button"
            disabled={busy}
            className="flex h-7 items-center gap-1 rounded-lg px-2 hover:bg-fill-hover"
            onClick={() => {
              setStrengthDraft(undefined);
              update(node.id, {
                materialSettings: { ...DEFAULT_MATERIAL },
                materialSelection: undefined,
                runMessage: undefined,
                status: node.image ? (node.stale ? "stale" : "ready") : "idle",
              });
            }}
          >
            <RotateCcw size={14} />
            重置
          </button>
          {committed && (
            <a
              className="flex h-7 items-center gap-1 rounded-lg px-2 hover:bg-fill-hover"
              href={node.image}
              download={active.name + ".png"}
            >
              <Download size={14} />
              下载 PNG
            </a>
          )}
        </>
      }
    >
      <div className="p-3 text-xs text-ink" onDoubleClick={(e) => e.stopPropagation()}>
        <input
          type="file"
          ref={file}
          hidden
          accept="image/png,image/jpeg,image/webp"
          onChange={(e) => {
            void upload(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        <div
          className="material-stage relative flex h-[218px] items-center justify-center overflow-hidden rounded-[18px] bg-node-dock"
          onDoubleClick={(e) => {
            if (canEnlarge && !(e.target as HTMLElement).closest("button,select")) setLarge(true);
          }}
          onDragOver={(e) => {
            if (!source) {
              e.preventDefault();
              e.stopPropagation();
            }
          }}
          onDrop={(e) => {
            if (!source) {
              e.preventDefault();
              e.stopPropagation();
              void upload(e.dataTransfer.files[0]);
            }
          }}
        >
          {original ? (
            <>
              {comparison}
              {source?.kind === "generate" ? (
                <select
                  aria-label="选择主图方向"
                  className={pill + " nodrag nopan absolute left-2 top-2"}
                  disabled={busy}
                  value={input?.label ?? ""}
                  onChange={(e) => update(node.id, { upstreamDirectionLabel: e.target.value })}
                >
                  {source.directions?.map((d) => (
                    <option key={d.id} value={d.label} disabled={!d.artwork.image || !!d.error}>
                      方向 {d.label}
                    </option>
                  ))}
                </select>
              ) : (
                <span
                  className={pill + " pointer-events-none absolute left-2 top-2 max-w-36 truncate"}
                >
                  {compare ? "原图" : source?.name || "主图 #" + source?.id}
                </span>
              )}
            </>
          ) : (
            <>
              <MaterialSample
                ring
                preset={active.id}
                className="material-sculpture -translate-y-3"
              />
              <span className="absolute bottom-3 text-[11px] text-ink-2">
                {source ? "材质示例" : "拖入图片，或连接左侧输入"}
              </span>
            </>
          )}
          {(busy || reading || waiting) && (
            <div role="status" className={pill + " absolute flex items-center gap-2"}>
              <LoaderCircle size={14} className="animate-spin" />
              {busy ? node.runMessage : "正在准备预览…"}
            </div>
          )}
        </div>
        {source?.kind === "generate" &&
          !original &&
          !source.stale &&
          !source.disabled &&
          source.status !== "running" &&
          source.directions?.some((d) => d.artwork.image && !d.error) && (
            <button
              className={secondary + " nodrag mt-2 w-full"}
              onClick={() => update(node.id, { upstreamDirectionLabel: undefined })}
            >
              使用可用主图
            </button>
          )}
        <SmoothCollapse open={compact}>
          <button
            type="button"
            className="nodrag nopan mt-2 flex w-full items-center gap-2 rounded-lg px-1 py-1 text-ink-2 hover:bg-fill-hover"
            onClick={() => useCanvasStore.getState().selectNode(node.id)}
          >
            <MaterialSample preset={active.id} className="size-6" />
            <span>
              {active.name} · {strength}%
              {settings.subjectOnly && (input?.mask ? " · 手动选区" : " · 仅主体")}
            </span>
            <span className="ml-auto text-[11px]">调整材质</span>
          </button>
        </SmoothCollapse>
        <SmoothCollapse open={!compact}>
            <fieldset disabled={busy} className="nodrag nopan">
              <div className="grid grid-cols-6 gap-1.5 pt-3" role="group" aria-label="选择材质">
                {MATERIALS.map((item) => (
                  <button
                    type="button"
                    key={item.id}
                    aria-pressed={settings.preset === item.id}
                    onClick={() => change({ preset: item.id })}
                    className="material-choice flex flex-col items-center gap-1 rounded-[10px] border border-transparent py-1.5 text-[11px] text-ink-2 hover:bg-fill-hover aria-pressed:border-ink aria-pressed:bg-fill-hover aria-pressed:text-ink"
                  >
                    <MaterialSample preset={item.id} className="size-9" />
                    {item.name}
                  </button>
                ))}
              </div>
              {source && (
                <>
                  <label className="mt-3 flex items-center gap-3 text-ink-2">
                    强度
                    <input
                      aria-label="材质强度"
                      type="range"
                      min={1}
                      max={100}
                      value={strength}
                      className="material-strength min-w-0 flex-1 cursor-pointer accent-primary"
                      style={{
                        backgroundImage:
                          "linear-gradient(to right,var(--al-primary) " +
                          strength +
                          "%,var(--al-fill-selected) " +
                          strength +
                          "%)",
                      }}
                      onChange={(e) => setStrengthDraft(Number(e.target.value))}
                      onPointerUp={commitStrength}
                      onPointerCancel={() => setStrengthDraft(undefined)}
                      onKeyUp={commitStrength}
                      onBlur={commitStrength}
                    />
                    <span className="w-9 text-right tabular-nums text-ink">{strength}%</span>
                  </label>
                  <div className="mt-3 flex items-center justify-between">
                    <div className="flex gap-1 rounded-lg bg-well p-0.5">
                      {[false, true].map((only) => (
                        <button
                          type="button"
                          key={String(only)}
                          title={only ? "本机按轮廓识别，适合纯色背景和透明图" : "调整整张图片"}
                          className="rounded-md px-3 py-1.5 text-[11px] text-muted aria-pressed:bg-surface-2 aria-pressed:text-ink"
                          aria-pressed={settings.subjectOnly === only}
                          onClick={() => change({ subjectOnly: only })}
                        >
                          {only ? "仅主体" : "全图"}
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={settings.keepColor}
                      className="flex items-center gap-2 text-[11px] text-ink-2"
                      onClick={() => change({ keepColor: !settings.keepColor })}
                    >
                      保留原色
                      <span
                        className={
                          "flex h-4 w-7 items-center rounded-full px-0.5 " +
                          (settings.keepColor ? "bg-primary" : "bg-fill-selected")
                        }
                      >
                        <span
                          className={
                            "size-3 rounded-full transition-transform " +
                            (settings.keepColor
                              ? "translate-x-3 bg-primary-foreground"
                              : "bg-ink-2")
                          }
                        />
                      </span>
                    </button>
                  </div>
                </>
              )}
            </fieldset>
            {settings.subjectOnly && input && !busy && (
              <div className="nodrag nopan mt-2 flex items-center justify-between text-[11px] text-muted">
                {input.mask ? "使用手动选区" : "自动识别 · 请检查主体边缘"}
                <button
                  type="button"
                  onClick={() => setEditingMask(input.sourceStamp)}
                  className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-ink-2 hover:bg-fill-hover"
                >
                  <Brush size={12} />
                  修正范围
                </button>
              </div>
            )}
            {message && (
              <p role="status" className="mt-2 break-words text-[11px] leading-5 text-ink-2">
                {message}
              </p>
            )}
            <div className="nodrag nopan mt-3 flex gap-2">
              {!source ? (
                <button
                  type="button"
                  className={primary}
                  disabled={reading}
                  onClick={() => file.current?.click()}
                >
                  <ImagePlus size={15} />
                  添加图片
                </button>
              ) : busy ? (
                <button
                  type="button"
                  className={secondary + " flex-1"}
                  onClick={() => cancel(node.id)}
                >
                  取消处理
                </button>
              ) : (
                <>
                  {committed ? (
                    <button className={primary} onClick={() => next("edit")}>
                      <Check size={14} />
                      继续编辑
                      <ArrowUpRight size={14} />
                    </button>
                  ) : (
                    <button
                      type="button"
                      className={primary}
                      disabled={!input || !ready || strengthDraft !== undefined}
                      onClick={() => void apply(node.id, "local")}
                    >
                      {node.stale ? "重新应用" : "应用材质"} · 免费
                    </button>
                  )}
                  <button
                    type="button"
                    className={secondary}
                    disabled={!input || (!committed && !ready) || strengthDraft !== undefined}
                    onClick={() => setConfirm(quote.token ?? "unavailable")}
                  >
                    <Sparkles size={14} />
                    {node.stale && node.materialResult?.method === "ai" ? "AI 重新生成" : "AI 重塑"}
                    {quote.cost !== undefined && " · " + quote.cost + " 积分"}
                  </button>
                </>
              )}
            </div>
        </SmoothCollapse>
      </div>
      <Dialog open={large && canEnlarge} onOpenChange={setLarge}>
        <DialogContent
          size="xl"
          className="nodrag nopan nowheel text-ink"
          onDoubleClick={(e) => e.stopPropagation()}
        >
          <DialogTitle>
            {active.name} · {committed ? "应用结果" : "材质预览"}
          </DialogTitle>
          <DialogDescription className="mt-1 text-xs text-ink-2">
            {compare
              ? "拖动分隔线，左侧是原图，右侧是材质效果。"
              : "强度 " +
                strength +
                "% · " +
                (settings.subjectOnly ? "仅主体" : "全图") +
                (settings.keepColor ? " · 保留原色" : "")}
          </DialogDescription>
          <div className="material-stage relative mt-4 h-[68dvh] overflow-hidden rounded-xl bg-well">
            {comparison}
          </div>
        </DialogContent>
      </Dialog>
      {input && editingMask === input.sourceStamp && settings.subjectOnly && (
        <MaterialSelectionDialog
          image={input.image}
          mask={input.mask}
          close={() => setEditingMask(undefined)}
          save={changeSelection}
        />
      )}
      {confirm && (
        <CreditDialog
          title={`AI 重塑 · ${active.name}`}
          description="发送原图，生成 1 张新图并替换当前结果"
          detail={`${settings.subjectOnly ? "仅主体 · 本机合成选区" : "全图"} · 强度 ${strength}%${settings.keepColor ? " · 保留原色" : ""}。上游原图保留。`}
          preview={original}
          model={quote.model}
          cost={quote.cost}
          available={needsLogin ? undefined : service?.usage.available}
          onRecharge={openCreditPacks}
          error={quote.error || (confirm !== quote.token ? "输入或报价已变化，请重新确认。" : undefined)}
          disabled={!quote.error && (!input || confirm !== quote.token)}
          confirmLabel={quote.error ? "刷新报价" : needsLogin ? "登录后使用" : "确认生成"}
          onCancel={() => setConfirm(undefined)}
          onConfirm={() => {
            setConfirm(undefined);
            if (quote.error) void useCanvasStore.getState().refreshPlatform();
            else void apply(node.id, "ai", confirm);
          }}
        />
      )}
    </NodeFrame>
  );
}
