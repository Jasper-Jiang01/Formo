import { CreditDialog } from "@/components/ui/CreditDialog.tsx";
import { SmoothCollapse } from "@/nodes/SmoothCollapse.tsx";
import { useMemo, useRef, useState } from "react";
import {
  ArrowUpRight,
  Check,
  Dices,
  Download,
  ImagePlus,
  LoaderCircle,
  Maximize2,
  Pin,
  RefreshCw,
  RotateCcw,
  Shuffle,
  Sparkles,
} from "lucide-react";
import {
  CONCEPTS,
  MUTATION_WIDTH,
  MUTATION_LEVELS,
  MUTATION_AXES,
  mutationInput,
  mutationKey,
  mutationState,
  mutationDescription,
  mutationSource,
  rerollMutation,
  type MutationState,
} from "@core/mutation.ts";
import { needsCloudAuth } from "@core/platform.ts";
import { openCreditPacks, useCanvasStore } from "@/store/canvasStore.ts";
import { mutationQuote } from "@/store/mutationActions.ts";
import { NodeFrame } from "./NodeFrame.tsx";
import {
  letters,
  MutationArt,
  MutationCompare,
  sample,
  useMutationPreviews,
} from "./MutationPreview.tsx";
import type { AlteraNodeProps } from "./types.ts";
import "./mutation.css";

const small =
  "inline-flex h-7 items-center justify-center gap-1.5 rounded-full px-2.5 text-[11px] font-medium text-node-ink-2 hover:bg-node-chip hover:text-node-ink disabled:opacity-40";
const primary =
  "inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-[14px] bg-primary px-3 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-40";
const secondary =
  "inline-flex h-9 items-center justify-center gap-1.5 rounded-[14px] bg-node-btn px-3 text-xs font-medium text-node-ink hover:bg-node-btn-hover disabled:opacity-40";
const floating =
  "inline-flex size-6 items-center justify-center rounded-full bg-node-bg/90 text-node-ink shadow-sm transition-colors hover:bg-node-bg";

export function MutationNode({ data: { node }, selected }: AlteraNodeProps) {
  const source = useCanvasStore((s) => mutationSource(s.nodes, s.edges, node.id));
  const cfg = useCanvasStore((s) => s.aiConfig);
  const service = useCanvasStore((s) => s.service);
  const needsLogin = needsCloudAuth(service);
  const update = useCanvasStore((s) => s.updateNode);
  const adopt = useCanvasStore((s) => s.adoptMutation);
  const attach = useCanvasStore((s) => s.attachImageSource);
  const add = useCanvasStore((s) => s.addNodeConnected);
  const notify = useCanvasStore((s) => s.showToast);
  const file = useRef<HTMLInputElement>(null);
  const [reading, setReading] = useState(false);
  const [chosen, choose] = useState(0);
  const [compare, setCompare] = useState<"result" | "pick">();
  const [confirm, setConfirm] = useState<string>();
  const settings = useMemo(() => mutationState(node.mutation), [node.mutation]);
  const input = useMemo(() => mutationInput(node, source), [source, node]);
  const busy = node.status === "running";
  const locked = busy || !!node.disabled;
  const published =
    !node.stale &&
    node.mutationResult &&
    node.artwork &&
    input &&
    input.sourceStamp === node.mutationResult.sourceStamp
      ? node.mutationResult
      : undefined;
  const compact =
    !!published && !selected && !busy && node.status !== "error" && !confirm && !compare;
  const { slots } = settings;
  const slot = slots[chosen]!;
  const theme = CONCEPTS[slot.theme]!;
  const pins = slots.filter((s) => s.pinned).length;
  const preview = useMutationPreviews(compact ? undefined : source ? input : sample, slots);
  const quote = input?.artwork.image ? mutationQuote(cfg, input, slot) : undefined;
  const same = published && mutationKey(published.pick) === mutationKey(slot);
  const ready = !!input && !!preview?.art?.[chosen] && !locked;
  const dims = input?.poster ? undefined : input?.artwork.nativeSize;
  const ratio = dims ? dims.join(" / ") : (input?.artwork.ratio || "4:3").replace(":", " / ");
  const resultName = published ? CONCEPTS[published.pick.theme]!.name : "";
  const next = (kind: "mutation" | "edit" | "generate") =>
    add(node.id, kind, node.x + MUTATION_WIDTH + 72, node.y);
  const change = (state: MutationState) => {
    if (locked) return;
    update(node.id, {
      mutation: state,
      runMessage: undefined,
      status: node.stale ? "stale" : node.image ? "ready" : "idle",
    });
  };
  const togglePin = (index: number) => {
    const nextSlots = slots.map((s, i) =>
      index !== i
        ? s
        : s.pinned
          ? { ...s, pinned: false, level: settings.level, axes: settings.axes }
          : { ...s, pinned: true },
    );
    change({ ...settings, slots: nextSlots });
  };
  const roll = (index?: number) => {
    const nextState = rerollMutation(settings, index);
    if (nextState !== settings) change(nextState);
  };
  const attachFile = async (chosenFile?: File, useDemo = false) => {
    if (reading || source || locked || (!chosenFile && !useDemo)) return;
    setReading(true);
    try {
      if (useDemo) {
        const response = await fetch(sample.artwork.image!);
        if (!response.ok) throw new Error("无法载入示例，请选择本机图片");
        chosenFile = new File([await response.blob()], "虞美人.jpg", { type: "image/jpeg" });
      }
      if (chosenFile) await attach(node.id, chosenFile);
    } catch (e) {
      notify((e as Error).message || "无法读取图片");
    } finally {
      setReading(false);
    }
  };
  const selectSource = (label?: string) => {
    choose(0);
    setCompare(undefined);
    setConfirm(undefined);
    update(node.id, { upstreamDirectionLabel: label, runMessage: undefined });
  };
  const error = node.status === "error" ? node.runMessage : preview?.error;
  const directions = source?.kind === "generate" ? source.directions : undefined;
  const editLink = source?.kind === "edit" ? source.editLink : undefined;
  const retained = input && source?.stale && editLink?.retainedDirection;
  const origin = editLink?.label
    ? "编辑 · 方向 " + editLink.label + (retained ? "（旧稿）" : "")
    : source?.name || input?.artwork.title || "图片 #" + source?.id;
  const selectedStamp = quote?.token;
  const title = busy
    ? "处理中"
    : node.stale
      ? "原稿已变 · 待采用"
      : compact
        ? (retained ? "已采用 · 基于旧稿" : "已采用")
        : input
          ? "第 " + settings.round + " 组 · 本机预览"
          : "一稿三变";
  return (
    <NodeFrame
      node={node}
      selected={selected}
      disableEditDialog
      widthOverride={MUTATION_WIDTH}
      headerRight={
        <span className={`rounded-full px-2.5 py-0.5 text-[11.5px] font-medium ${compact ? "bg-node-ok-bg text-node-ok-fg" : "bg-node-chip text-node-ink-2"}`}>
          {title}
        </span>
      }
      hideQuickExtend={!published || busy}
      quickExtendTitle="用采用稿继续探索"
      onQuickExtend={() => next("generate")}
      toolbarActions={
        <>
          {input && (
            <button className={small} disabled={!ready} onClick={() => setCompare("pick")}>
              <Maximize2 size={13} />
              放大对比
            </button>
          )}
          <button
            className={small}
            disabled={locked}
            onClick={() => {
              choose(0);
              change(mutationState());
            }}
          >
            <RotateCcw size={13} />
            重置方向
          </button>
          {published && (
            <a className={small} href={node.image} download={resultName + ".png"}>
              <Download size={13} />
              下载 PNG
            </a>
          )}
        </>
      }
    >
      <div className="p-3 text-xs text-ink" onDoubleClick={(e) => e.stopPropagation()}>
        <input
          ref={file}
          hidden
          type="file"
          accept="image/png,image/jpeg,image/webp"
          onChange={(e) => {
            void attachFile(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        {!input ? (
          <>
            <div
              className="mutation-empty relative flex h-[220px] flex-col items-center justify-end overflow-hidden rounded-[18px] bg-node-dock pb-4"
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
                  void attachFile(e.dataTransfer.files[0]);
                }
              }}
            >
              {!source && preview?.art?.[0] ? (
                <div aria-hidden="true" className="mutation-fan">
                  {preview.art.map((a, i) => (
                    <img key={i} draggable={false} alt="" src={a?.image} />
                  ))}
                </div>
              ) : (
                <Dices size={38} className="mb-8 text-muted" strokeWidth={1.3} />
              )}
              <span className="text-[13px] font-medium">
                {source
                  ? source.disabled
                    ? "输入已暂停"
                    : source.stale
                      ? (editLink && source.reason) || "请先更新上游结果"
                      : source.status === "running"
                        ? "等待上游完成"
                        : source.status === "error"
                          ? "请先处理上游错误"
                          : "等待可用的原稿"
                  : "一份原稿，三个新方向"}
              </span>
              <span className="mt-1.5 text-[11px] text-muted">
                {source
                  ? editLink
                    ? "请在编辑卡中检查连线或切换到可用方向"
                    : "连接一张主图或选择有效的探索方向"
                  : "拖入图片或连接上游，免费预览三种变化"}
              </span>
            </div>
            {!source ? (
              <div className="nodrag nopan mt-3 flex gap-2">
                <button
                  className={primary}
                  disabled={reading || locked}
                  onClick={() => file.current?.click()}
                >
                  <ImagePlus size={15} />
                  {reading ? "正在读取…" : "添加图片"}
                </button>
                <button
                  className={secondary}
                  disabled={reading || locked}
                  onClick={() => void attachFile(undefined, true)}
                >
                  <Dices size={15} />
                  用示例试试
                </button>
              </div>
            ) : (
              directions?.some((d) => d.artwork && !d.error) &&
              !source.disabled &&
              !source.stale &&
              source.status !== "running" && (
                <button
                  className={secondary + " nodrag mt-2 w-full"}
                  onClick={() => selectSource()}
                >
                  使用可用方向
                </button>
              )
            )}
          </>
        ) : (
          <>
            <SmoothCollapse open={compact}>
              <button
                type="button"
                className="relative block h-[246px] w-full cursor-zoom-in overflow-hidden rounded-xl bg-well"
                onClick={() => setCompare("result")}
              >
                <MutationArt art={node.artwork!} label={"已采用 · " + resultName} />
              </button>
              <button
                className={small + " nodrag mt-2 w-full justify-between"}
                onClick={() => useCanvasStore.getState().selectNode(node.id)}
              >
                <span>
                  {resultName} · {published?.method === "ai" ? "AI 演绎" : "本机采用"}
                </span>
                <span>查看其他方向 →</span>
              </button>
            </SmoothCollapse>
            <SmoothCollapse open={!compact}>
              <div className="nodrag nopan mb-3 flex items-center gap-2">
              <button
                type="button"
                className="size-8 shrink-0 overflow-hidden rounded-lg bg-well"
                title="与原稿并排查看"
                aria-label="放大原稿与方向"
                disabled={!ready}
                onClick={() => setCompare("pick")}
              >
                <MutationArt art={input.artwork} label="原稿缩略图" />
              </button>
              <div className="min-w-0 flex-1">
                {directions ? (
                  <select
                    aria-label="选择突变原稿"
                    value={input.label}
                    disabled={locked}
                    className="max-w-full truncate rounded-md bg-surface text-xs text-ink"
                    onChange={(e) => selectSource(e.target.value)}
                  >
                    {directions.map((d) => (
                      <option key={d.id} value={d.label} disabled={!!d.error || !d.artwork}>
                        方向 {d.label}{d.concept ? ` · ${d.concept}` : ""}
                      </option>
                    ))}
                  </select>
                ) : (
                  <div className="truncate text-xs text-ink-2">
                    原稿 · {origin}
                  </div>
                )}
              </div>
              <button className={small} disabled={!ready} onClick={() => setCompare("pick")}>
                <Maximize2 size={13} />
                对比
              </button>
              <button
                className={small + " bg-fill-hover"}
                disabled={locked || pins === 3}
                onClick={() => roll()}
              >
                <Shuffle size={14} />
                换一组
              </button>
            </div>
            <div className="nodrag nopan grid grid-cols-3 gap-2" role="group" aria-label="突变方向">
              {slots.map((item, i) => {
                const c = CONCEPTS[item.theme]!;
                const art = preview?.art?.[i];
                const active = i === chosen;
                return (
                  <div className="mutation-choice group/idea relative min-w-0" key={i}>
                    <button
                      type="button"
                      disabled={locked}
                      className="mutation-tile block w-full overflow-hidden rounded-[16px] border border-node-border/70 bg-node-chip text-left hover:border-node-border-hover aria-pressed:border-node-accent"
                      aria-label={"选择方向 " + letters[i] + " · " + c.name}
                      aria-pressed={active}
                      onClick={() => choose(i)}
                      onDoubleClick={() => {
                        if (art) setCompare("pick");
                      }}
                    >
                      <span
                        className="mutation-image relative grid place-items-center overflow-hidden"
                        style={{ aspectRatio: ratio }}
                      >
                        {art ? (
                          <MutationArt art={art} label={letters[i] + " · " + c.name} />
                        ) : preview?.error ? (
                          <Dices className="text-muted" />
                        ) : (
                          <LoaderCircle className="animate-spin text-muted" size={17} />
                        )}
                        {!input.poster && (
                          <span className="absolute left-2 top-2 inline-flex h-5 min-w-5 items-center justify-center rounded-md bg-surface/90 px-1 font-mono text-[11px]">
                            {letters[i]}
                          </span>
                        )}
                      </span>
                      <span
                        className={
                          "flex h-9 items-center gap-1.5 pl-2.5 " +
                          (input.poster ? "pr-9" : "justify-between pr-2.5")
                        }
                      >
                        {input.poster && (
                          <span className="font-mono text-[11px] text-muted">{letters[i]}</span>
                        )}
                        <span className="truncate text-xs font-medium">{c.name}</span>
                        {active ? (
                          <span className="grid size-4 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground">
                            <Check size={11} strokeWidth={3} />
                          </span>
                        ) : (
                          !input.poster &&
                          !!(item.axes & 1) && (
                            <span className="flex -space-x-0.5">
                              {c.palette.slice(1).map((color) => (
                                <span
                                  key={color}
                                  className="size-2.5 rounded-full border border-surface"
                                  style={{ backgroundColor: color }}
                                />
                              ))}
                            </span>
                          )
                        )}
                      </span>
                    </button>
                    <button
                      type="button"
                      className={
                        floating +
                        " absolute aria-pressed:bg-primary aria-pressed:text-primary-foreground " +
                        (input.poster ? "bottom-1.5 right-1.5" : "right-2 top-2")
                      }
                      disabled={locked}
                      title={
                        item.pinned
                          ? "取消固定，跟随当前设置"
                          : "固定该方向的效果和程度，换一组时保留"
                      }
                      aria-label={(item.pinned ? "取消固定" : "固定") + "方向 " + letters[i]}
                      aria-pressed={item.pinned}
                      onClick={() => togglePin(i)}
                    >
                      <Pin
                        size={13}
                        fill={item.pinned ? "currentColor" : "none"}
                        className={item.pinned ? "-rotate-45" : ""}
                      />
                    </button>
                    {!item.pinned && (
                      <button
                        className={
                          floating +
                          " absolute bottom-[44px] right-2 opacity-0 group-hover/idea:opacity-100 focus-visible:opacity-100"
                        }
                        disabled={locked}
                        title="只换这一个"
                        aria-label={"只换方向 " + letters[i]}
                        onClick={() => roll(i)}
                      >
                        <RefreshCw size={12} />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
            <div className="mt-2 flex min-h-5 items-center justify-between gap-2 text-[11px] text-muted">
              <span>
                {letters[chosen]} · {mutationDescription(slot, input.poster)}
                {slot.pinned && " · 已固定"}
              </span>
              <span>
                {pins === 3
                  ? "取消固定后可继续变化"
                  : pins
                    ? "已固定 " + pins + " 版，只调整其余方向"
                    : "点击图钉固定喜欢的效果"}
              </span>
            </div>
            <fieldset
              disabled={locked || pins === 3}
              className="nodrag nopan mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3 disabled:opacity-50"
            >
              <div role="group" aria-label="允许变化的部分" className="flex items-center gap-1.5">
                <span className="mr-1 text-[11px] text-muted">允许改变</span>
                {MUTATION_AXES.map(({ bit, label }) => (
                  <button
                    type="button"
                    key={bit}
                    aria-pressed={!!(settings.axes & bit)}
                    title={
                      settings.axes === bit
                        ? "至少保留一个变化项"
                        : settings.axes & bit
                          ? "点击保留原" + label
                          : "允许改变" + label
                    }
                    className="inline-flex h-7 items-center gap-1 rounded-lg border border-line px-2 text-[11px] text-muted hover:border-line-strong aria-pressed:border-line-strong aria-pressed:bg-fill-hover aria-pressed:text-ink"
                    onClick={() => {
                      if (settings.axes === bit) return notify("请至少选择一个变化项");
                      change(mutationState({ ...settings, axes: settings.axes ^ bit }));
                    }}
                  >
                    {!!(settings.axes & bit) && <Check size={11} />}
                    {label}
                  </button>
                ))}
              </div>
              <div
                role="group"
                aria-label="突变程度"
                className="flex items-center gap-1 rounded-lg bg-well p-0.5"
              >
                {MUTATION_LEVELS.map((label, level) => (
                  <button
                    key={label}
                    aria-pressed={settings.level === level}
                    className="h-6 rounded-md px-2.5 text-[11px] text-muted hover:text-ink aria-pressed:bg-surface-2 aria-pressed:text-ink"
                    onClick={() => change(mutationState({ ...settings, level }))}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </fieldset>
            {published && (
              <div className="nodrag nopan mt-3 flex items-center gap-2 rounded-lg bg-well px-2 py-1.5">
                <button
                  className="size-8 overflow-hidden rounded-md"
                  aria-label="查看采用稿"
                  onClick={() => setCompare("result")}
                >
                  <MutationArt art={node.artwork!} label="采用稿" />
                </button>
                <span className="min-w-0 flex-1 truncate text-[11px]">
                  已采用 · {resultName}
                  {published.method === "ai" && " · AI"}
                </span>
                <button disabled={locked} className={small} onClick={() => next("edit")}>
                  继续编辑
                  <ArrowUpRight size={13} />
                </button>
                <button disabled={locked} className={small} onClick={() => next("mutation")}>
                  <Dices size={14} />
                  以此再变
                </button>
              </div>
            )}
            {node.stale && (
              <p className="mt-2 text-[11px] text-ink-2">原稿已更新，旧稿暂不输出，请重新采用。</p>
            )}
            {published?.warning && (
              <p role="status" className="mt-2 text-[11px] text-ink-2">
                {published.warning}
              </p>
            )}
            <div className="nodrag nopan mt-3 flex gap-2">
              {busy ? (
                <button
                  className={secondary + " w-full"}
                  onClick={() => useCanvasStore.getState().cancelExplore(node.id)}
                >
                  <LoaderCircle size={14} className="animate-spin" />
                  {node.runMessage} · 取消
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    className={primary}
                    disabled={!ready || (same && published?.method === "local")}
                    onClick={() => void adopt(node.id, chosen)}
                  >
                    <Check size={14} />
                    {same && published?.method === "local"
                      ? "已采用 " + letters[chosen]
                      : (published ? "改用 " : node.stale ? "重新采用 " : "采用 ") +
                        letters[chosen] +
                        " · 免费"}
                    {retained && "（基于旧稿）"}
                  </button>
                  {quote && (
                    <button
                      type="button"
                      className={secondary}
                      disabled={!ready}
                      onClick={() => setConfirm(selectedStamp ?? "unavailable")}
                    >
                      <Sparkles size={14} />
                      AI 演绎{retained && "旧稿"}{quote.cost !== undefined && " · " + quote.cost + " 积分"}
                    </button>
                  )}
                </>
              )}
            </div>
            </SmoothCollapse>
          </>
        )}
        {error && (
          <p role="alert" className="mt-2 break-words text-[11px] leading-5 text-ink-2">
            {error}
          </p>
        )}
      </div>
      {input && compare && (
        <MutationCompare
          input={input}
          slots={slots}
          chosen={chosen}
          onChoose={choose}
          close={() => setCompare(undefined)}
          result={
            compare === "result" && published ? { art: node.artwork!, name: resultName } : undefined
          }
        />
      )}
      {confirm && (
        <CreditDialog
          title={`AI 演绎 · ${theme.name}`}
          description={retained ? `发送${origin}，生成并采用 1 张新稿` : "发送原图，生成并采用 1 张新稿"}
          detail={input && `${MUTATION_LEVELS[slot.level]} · ${mutationDescription(slot, input.poster)}。结果可能与预览不同，原稿保留。`}
          preview={input?.artwork.image}
          model={quote?.model}
          cost={quote?.cost}
          available={needsLogin ? undefined : service?.usage.available}
          onRecharge={openCreditPacks}
          error={quote?.error || (confirm !== selectedStamp ? "输入或报价已变化，请重新确认。" : undefined)}
          disabled={!quote?.error && (!ready || !selectedStamp || selectedStamp !== confirm)}
          confirmLabel={quote?.error ? "刷新报价" : needsLogin ? "登录后使用" : "生成并采用"}
          onCancel={() => setConfirm(undefined)}
          onConfirm={() => {
            setConfirm(undefined);
            if (quote?.error) void useCanvasStore.getState().refreshPlatform();
            else void adopt(node.id, chosen, confirm);
          }}
        />
      )}
    </NodeFrame>
  );
}
