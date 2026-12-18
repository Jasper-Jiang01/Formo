import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  Download,
  GitMerge,
  ImagePlus,
  Info,
  LayoutGrid,
  Palette,
  Pencil,
  RefreshCw,
  Sparkles,
  Type,
  X,
} from "lucide-react";
import {
  FOCUS_STYLE_PRESETS,
  composeFocusResult,
  generateFocusDirections,
  materializeFocusGraph,
  type FocusBriefInput,
  type FocusDemoSession,
  type FocusDirectionCard,
  type FocusMixResult,
  type FocusSlotId,
} from "@core/focusMode.ts";
import { generateSeriesFromArtwork, type SeriesItem } from "@core/seriesEngine.ts";
import { SeriesExtensionPanel } from "./SeriesExtensionPanel.tsx";
import { renderArtworkSvg } from "@core/posterSvg.ts";
import { exportArtworkAsPng, exportArtworkAsSvg } from "@core/exportImage.ts";
import { analyzeImageSource } from "@core/imageAnalyzer.ts";
import { trackEvent } from "@core/telemetry.ts";
import type { CanvasEdge, CanvasNode } from "@core/types.ts";
import type { AuthUser } from "@core/auth.ts";

interface FocusWorkspaceProps {
  user: AuthUser | null;
  demoSession?: FocusDemoSession;
  onBack: () => void;
  onOpenAuth: () => void;
  onOpenInCanvas: (payload: {
    name: string;
    nodes: CanvasNode[];
    edges: CanvasEdge[];
    focusNodeId: number;
    accent: string;
  }) => Promise<void>;
}

type FocusStep = "input" | "pick" | "deliver";

function ArtworkSvgCard({
  svg,
  className = "",
}: {
  svg: string;
  className?: string;
}) {
  return (
    <div
      className={`overflow-hidden rounded-xl border border-line bg-well [&_svg]:h-full [&_svg]:w-full ${className}`}
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}

export function FocusWorkspace({
  user,
  demoSession,
  onBack,
  onOpenAuth,
  onOpenInCanvas,
}: FocusWorkspaceProps) {
  const isDemo = Boolean(demoSession?.isDemo);
  const storageKey = isDemo ? "formo_focus_demo_decision_v1" : "formo_focus_decision_v1";
  const restored = useMemo(() => {
    if (typeof sessionStorage === "undefined") return null;
    try {
      const raw = sessionStorage.getItem(storageKey);
      if (!raw) return null;
      return JSON.parse(raw) as {
        step?: FocusStep;
        title?: string;
        sub?: string;
        aux?: string;
        stylePresetId?: string;
        colorId?: FocusSlotId;
        layoutId?: FocusSlotId;
        directions?: FocusDirectionCard[];
        mixResult?: FocusMixResult | null;
        seriesItems?: SeriesItem[] | null;
      };
    } catch {
      return null;
    }
  }, [storageKey]);

  const [step, setStep] = useState<FocusStep>(
    restored?.step ?? (demoSession ? "pick" : "input"),
  );

  // Step 1: Structured brief input
  const [title, setTitle] = useState(restored?.title ?? demoSession?.input.title ?? "");
  const [sub, setSub] = useState(restored?.sub ?? demoSession?.input.sub ?? "");
  const [aux, setAux] = useState(restored?.aux ?? demoSession?.input.aux ?? "");
  const [stylePresetId, setStylePresetId] = useState(
    restored?.stylePresetId ?? demoSession?.input.stylePresetId ?? "auto",
  );
  const [extraNote, setExtraNote] = useState("");
  const [showExtraNote, setShowExtraNote] = useState(false);
  const [referenceImage, setReferenceImage] = useState<string | undefined>();
  const [referenceColors, setReferenceColors] = useState<string[] | undefined>();
  const [formError, setFormError] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Step 2: 3 Directions + Gene Picks
  const [directions, setDirections] = useState<FocusDirectionCard[]>(
    () => (restored?.directions?.length ? restored.directions : demoSession?.directions) ?? [],
  );
  const [colorId, setColorId] = useState<FocusSlotId>(
    restored?.colorId ?? demoSession?.defaultColorId ?? "A",
  );
  const [layoutId, setLayoutId] = useState<FocusSlotId>(
    restored?.layoutId ?? demoSession?.defaultLayoutId ?? "B",
  );

  // Step 3: D Deliverable + Compare Slider + Series Extension
  const [mixResult, setMixResult] = useState<FocusMixResult | null>(
    () => restored?.mixResult ?? null,
  );
  const [seriesItems, setSeriesItems] = useState<SeriesItem[] | null>(
    () => (restored?.seriesItems?.length ? restored.seriesItems : null),
  );
  const [compareTarget, setCompareTarget] = useState<"color" | "layout">("layout");
  const [sliderPct, setSliderPct] = useState(50);
  const [exportNotice, setExportNotice] = useState("");
  const [sentToDesigner, setSentToDesigner] = useState(false);
  const [busyCanvas, setBusyCanvas] = useState(false);

  useEffect(() => {
    if (typeof sessionStorage === "undefined") return;
    try {
      sessionStorage.setItem(
        storageKey,
        JSON.stringify({
          step,
          title,
          sub,
          aux,
          stylePresetId,
          colorId,
          layoutId,
          directions,
          mixResult,
          seriesItems,
        }),
      );
    } catch {
      // ignore storage quota
    }
  }, [
    storageKey,
    step,
    title,
    sub,
    aux,
    stylePresetId,
    colorId,
    layoutId,
    directions,
    mixResult,
    seriesItems,
  ]);

  const currentInput: FocusBriefInput = useMemo(
    () => ({
      title: title.trim() || "夏日柠檬气泡水 · 第二杯半价",
      sub: sub.trim(),
      aux: aux.trim(),
      stylePresetId,
      extraNote: extraNote.trim() || undefined,
      referenceImage,
      referenceColors,
    }),
    [title, sub, aux, stylePresetId, extraNote, referenceImage, referenceColors],
  );

  const directionSvgs = useMemo(() => {
    const map: Record<string, string> = {};
    for (const d of directions) {
      map[d.id] = renderArtworkSvg(d.artwork);
    }
    return map;
  }, [directions]);

  const resultSvg = useMemo(
    () => (mixResult ? renderArtworkSvg(mixResult.artwork) : ""),
    [mixResult],
  );

  const compareSvg = useMemo(() => {
    if (!mixResult) return "";
    const src = compareTarget === "color" ? mixResult.colorSource : mixResult.layoutSource;
    return renderArtworkSvg(src.artwork);
  }, [mixResult, compareTarget]);

  const selectedColorCard = directions.find((d) => d.id === colorId) ?? directions[0];
  const selectedLayoutCard = directions.find((d) => d.id === layoutId) ?? directions[1];

  const handleUploadRef = async (file: File | undefined) => {
    if (!file) return;
    try {
      const analyzed = await analyzeImageSource(file);
      setReferenceImage(analyzed.dataUrl);
      if (analyzed.colors?.length) setReferenceColors(analyzed.colors);
      setFormError("");
    } catch {
      setFormError("这张参考图暂时无法读取，请换一张 JPG 或 PNG 图片试试。");
    }
  };

  const handleGenerateDirections = () => {
    if (!title.trim()) {
      setFormError("请先填写主标题，例如「夏日柠檬气泡水 · 第二杯半价」");
      return;
    }
    setFormError("");
    trackEvent("generate_start", { meta: { mode: "focus" } });
    const generated = generateFocusDirections(currentInput);
    setDirections(generated);
    setColorId("A");
    setLayoutId("B");
    setMixResult(null);
    setSeriesItems(null);
    setStep("pick");
    trackEvent("generate_success", { meta: { mode: "focus", count: generated.length, cloud: false } });
  };

  const handleComposeD = () => {
    if (!directions.length) return;
    trackEvent("mix_start", { meta: { mode: "focus", colorId, layoutId } });
    const composed = composeFocusResult(directions, colorId, layoutId);
    setMixResult(composed);
    setSeriesItems(null);
    setSeriesItems(null);
    setCompareTarget(colorId === layoutId ? "color" : "layout");
    setSliderPct(50);
    setExportNotice("");
    setStep("deliver");
    trackEvent("mix_complete", { meta: { mode: "focus", colorId, layoutId } });
  };

  const handleExport = async (format: "png" | "svg") => {
    if (!mixResult) return;
    trackEvent("export_click", { meta: { format, mode: "focus" } });
    const baseName =
      (mixResult.artwork.title || "formo-d")
        .replace(/[^\w\u4e00-\u9fa5-]+/g, "-")
        .replace(/^-+|-+$/g, "") || "formo-d";
    try {
      if (format === "png") {
        const receipt = await exportArtworkAsPng(mixResult.artwork, baseName, 2);
        const kb = Math.max(1, Math.round(receipt.bytes / 1024));
        setExportNotice(`已导出 ${receipt.filename}（${receipt.width}×${receipt.height} px · ${kb} KB）。`);
      } else {
        const receipt = await exportArtworkAsSvg(mixResult.artwork, baseName);
        const kb = Math.max(1, Math.round(receipt.bytes / 1024));
        setExportNotice(`已导出 ${receipt.filename}（${kb} KB），拖进 Figma 即可直接改字改色。`);
      }
    } catch (err) {
      setExportNotice(err instanceof Error ? err.message : "导出没有成功，请重试或换一种格式。");
    }
  };

  const handleConfirmForDesigner = async () => {
    if (!mixResult) return;
    const summary = [
      `【Formo 选稿决策确认】`,
      `项目：${currentInput.title}`,
      `颜色方案：使用 ${colorId} 的颜色（主色 ${mixResult.artwork.accent}）`,
      `排版骨架：使用 ${layoutId} 的排版（${mixResult.layoutSource.concept}）`,
      currentInput.sub ? `时间/地点：${currentInput.sub}` : "",
      `确认时间：${new Date().toLocaleString("zh-CN")}`,
    ]
      .filter(Boolean)
      .join("\n");
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(summary);
        setExportNotice("已确认选稿并复制「给设计师的决策说明」，刷新页面也会保留当前选择。");
      } else {
        setExportNotice("已确认并保存当前选稿决策（刷新不丢失），可直接截图或进入画布继续深化。");
      }
    } catch {
      setExportNotice("已确认并保存当前选稿决策（刷新不丢失），可直接发给设计师或进入画布深化。");
    }
    setSentToDesigner(true);
  };

  const handleContinueInCanvas = async () => {
    if (!mixResult || busyCanvas) return;
    setBusyCanvas(true);
    try {
      const graph = materializeFocusGraph(
        currentInput,
        directions,
        mixResult,
        seriesItems ?? undefined,
      );
      const projectName = isDemo
        ? "我的第一次混搭"
        : (currentInput.title.slice(0, 20) || "聚焦混搭项目");
      await onOpenInCanvas({
        name: projectName,
        nodes: graph.nodes,
        edges: graph.edges,
        focusNodeId: graph.seriesNodeId ?? graph.mixNodeId,
        accent: mixResult.artwork.accent,
      });
    } finally {
      setBusyCanvas(false);
    }
  };

  const stepIndex = step === "input" ? 1 : step === "pick" ? 2 : 3;

  return (
    <div className="min-h-screen w-full overflow-x-hidden bg-canvas text-ink">
      {/* Minimal Topbar */}
      <header className="sticky top-0 z-30 border-b border-line bg-canvas/90 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-3 px-4 sm:px-6">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-medium text-ink-2 transition hover:bg-fill-hover hover:text-ink"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            返回首页
          </button>

          {/* Compact 3-step indicator */}
          <div className="flex items-center gap-1.5 text-[11px] sm:gap-2 sm:text-xs">
            {[
              { idx: 1, label: "1. 写需求" },
              { idx: 2, label: "2. 选基因" },
              { idx: 3, label: "3. 拿 D 稿" },
            ].map((item) => (
              <span
                key={item.idx}
                className={`rounded-full px-2.5 py-0.5 font-medium transition ${
                  stepIndex === item.idx
                    ? "bg-accent/20 text-accent-bright ring-1 ring-accent/40"
                    : stepIndex > item.idx
                      ? "text-jade"
                      : "text-muted"
                }`}
              >
                {item.label}
              </span>
            ))}
          </div>

          <div className="flex items-center gap-2 text-xs">
            <span className="rounded-full border border-jade/35 bg-jade/12 px-2.5 py-0.5 text-[11px] font-medium text-jade">
              本机免费 · 0 积分
            </span>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-6 pb-28 sm:px-6 sm:py-8 sm:pb-14">
        {/* 1.1 Isolated Demo Notice */}
        {isDemo && (
          <div className="mb-5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-accent/30 bg-accent/10 px-3.5 py-2.5 text-xs text-ink">
            <span className="flex items-center gap-2">
              <Info className="h-3.5 w-3.5 shrink-0 text-accent-bright" />
              <span>
                <b>演示项目副本</b>：你可以在这里放心点选混搭，修改不会保存到原示例项目「{title.trim() || "示例项目"}」。
              </span>
            </span>
            <button
              type="button"
              onClick={() => {
                setTitle("");
                setSub("");
                setAux("");
                setStep("input");
              }}
              className="text-accent-bright underline underline-offset-2 hover:opacity-85"
            >
              换成我自己的需求
            </button>
          </div>
        )}

        {/* STEP 1: Structured Brief Input (1.2) */}
        {step === "input" && (
          <section className="mx-auto max-w-2xl">
            <div className="mb-6 space-y-1.5">
              <h1 className="text-xl font-semibold tracking-tight text-ink sm:text-2xl">
                告诉我们你要做什么，先给你 3 个差异方向
              </h1>
              <p className="text-[13px] text-ink-2">
                填好核心文字，30 秒生成 A / B / C 三个方向，再把喜欢的配色和版式组合成 D 稿。
              </p>
            </div>

            <div className="space-y-4 rounded-2xl border border-line bg-surface p-4 sm:p-6">
              <div>
                <label className="mb-1.5 flex items-center justify-between text-xs font-medium text-ink">
                  <span>
                    主标题 <span className="text-accent-bright">*</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setTitle("夏日柠檬气泡水 · 第二杯半价");
                      setSub("限时 7 天 · 买一送一 · 全城门店通用");
                      setAux("立即抢购");
                      setStylePresetId("fresh");
                      setFormError("");
                    }}
                    className="text-[11px] font-normal text-accent-bright hover:underline"
                  >
                    填入示例
                  </button>
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => {
                    setTitle(e.target.value);
                    if (formError) setFormError("");
                  }}
                  placeholder="例如：夏日柠檬气泡水 · 第二杯半价"
                  className="h-11 w-full rounded-xl border border-line bg-well px-3.5 text-sm text-ink placeholder:text-muted focus:border-accent focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-ink-2">
                    次要信息（卖点 / 时间 / 地点）
                  </label>
                  <input
                    type="text"
                    value={sub}
                    onChange={(e) => setSub(e.target.value)}
                    placeholder="例如：限时 7 天 · 全城门店通用"
                    className="h-10 w-full rounded-xl border border-line bg-well px-3.5 text-[13px] text-ink placeholder:text-muted focus:border-accent focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-ink-2">
                    辅助信息（角标 / 按钮文案）
                  </label>
                  <input
                    type="text"
                    value={aux}
                    onChange={(e) => setAux(e.target.value)}
                    placeholder="例如：立即抢购"
                    className="h-10 w-full rounded-xl border border-line bg-well px-3.5 text-[13px] text-ink placeholder:text-muted focus:border-accent focus:outline-none"
                  />
                </div>
              </div>

              {/* Style Reference: Preset cards + Optional Reference Image */}
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <label className="text-xs font-medium text-ink-2">风格参考（选色系或上传参考图）</label>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1 rounded-lg border border-line bg-well px-2.5 py-1 text-[11px] text-ink-2 transition hover:border-line-strong hover:text-ink"
                  >
                    <ImagePlus className="h-3.5 w-3.5" />
                    {referenceImage ? "更换参考图" : "上传参考图"}
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => void handleUploadRef(e.target.files?.[0])}
                  />
                </div>

                {referenceImage && (
                  <div className="mb-3 flex items-center gap-3 rounded-xl border border-line bg-well p-2.5">
                    <img
                      src={referenceImage}
                      alt="已上传参考图"
                      className="h-12 w-12 rounded-lg object-cover"
                    />
                    <div className="min-w-0 flex-1 text-xs">
                      <p className="font-medium text-ink">已自动提取参考图色板</p>
                      {referenceColors && (
                        <div className="mt-1 flex items-center gap-1">
                          {referenceColors.slice(0, 5).map((c) => (
                            <span
                              key={c}
                              className="h-3.5 w-3.5 rounded-full border border-white/20"
                              style={{ background: c }}
                            />
                          ))}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setReferenceImage(undefined);
                        setReferenceColors(undefined);
                      }}
                      className="rounded-lg p-1.5 text-muted hover:bg-fill-hover hover:text-ink"
                      aria-label="移除参考图"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {FOCUS_STYLE_PRESETS.map((preset) => {
                    const active = stylePresetId === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => setStylePresetId(preset.id)}
                        className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-left text-xs transition ${
                          active
                            ? "border-accent bg-accent/15 text-ink"
                            : "border-line bg-well/70 text-ink-2 hover:border-line-strong hover:text-ink"
                        }`}
                      >
                        <span className="flex shrink-0 -space-x-1">
                          {preset.colors.slice(0, 3).map((hex) => (
                            <span
                              key={hex}
                              className="h-3.5 w-3.5 rounded-full border border-black/30"
                              style={{ background: hex }}
                            />
                          ))}
                        </span>
                        <span className="truncate font-medium">{preset.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Optional free-form note (collapsed by default) */}
              <div className="border-t border-line pt-3">
                <button
                  type="button"
                  onClick={() => setShowExtraNote((v) => !v)}
                  className="inline-flex items-center gap-1 text-xs text-muted hover:text-ink-2"
                >
                  {showExtraNote ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                  补充自由描述（可选）
                </button>
                {showExtraNote && (
                  <textarea
                    rows={2}
                    value={extraNote}
                    onChange={(e) => setExtraNote(e.target.value)}
                    placeholder="例如：希望整体清爽有夏日感，不要太暗沉"
                    className="mt-2 w-full rounded-xl border border-line bg-well p-3 text-xs text-ink placeholder:text-muted focus:border-accent focus:outline-none"
                  />
                )}
              </div>

              {formError && (
                <p role="alert" className="text-xs text-amber-300">
                  {formError}
                </p>
              )}

              {/* Single Primary CTA */}
              <div className="space-y-1.5 pt-1">
                <button
                  type="button"
                  onClick={handleGenerateDirections}
                  className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary text-sm font-medium text-primary-foreground transition hover:opacity-90"
                >
                  <Sparkles className="h-4 w-4" />
                  生成 3 个方向（免费 · 0 积分）
                </button>
                <p className="text-center text-[11px] text-muted">
                  全程在本机即时生成，不消耗任何云端积分，草稿仅存本机浏览器
                </p>
              </div>
            </div>
          </section>
        )}

        {/* STEP 2: 3 Large Direction Cards + Explicit Gene Picker (1.3 & 1.4) */}
        {step === "pick" && (
          <section className="space-y-5">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div className="space-y-1">
                <h1 className="text-xl font-semibold tracking-tight text-ink sm:text-2xl">
                  挑出你喜欢的配色和版式，组合成 D 稿
                </h1>
                <p className="text-[13px] text-ink-2">
                  每张卡都拆好了配色、版式与字体气质。点选「借配色」和「留版式」，下方会实时挂出你的基因组合。
                </p>
              </div>
              {!isDemo && (
                <button
                  type="button"
                  onClick={() => setStep("input")}
                  className="text-xs text-ink-2 underline underline-offset-4 hover:text-ink"
                >
                  修改需求文案
                </button>
              )}
            </div>

            {/* Active Gene Pills Summary Bar */}
            <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-surface px-4 py-3 text-xs">
              <span className="text-muted">当前组合：</span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-accent/40 bg-accent/15 px-3 py-1 font-medium text-accent-bright">
                <Palette className="h-3.5 w-3.5" />
                借 {selectedColorCard?.label} 配色 · {selectedColorCard?.genes.paletteName}
              </span>
              <span className="text-muted">+</span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-jade/40 bg-jade/15 px-3 py-1 font-medium text-jade">
                <LayoutGrid className="h-3.5 w-3.5" />
                留 {selectedLayoutCard?.label} 版式 · {selectedLayoutCard?.genes.layoutName}
              </span>
            </div>

            {/* 3 Large Cards Side-by-Side (Responsive 1-col on 390px, 3-col on md+) */}
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              {directions.map((dir) => {
                const isColorPicked = colorId === dir.id;
                const isLayoutPicked = layoutId === dir.id;
                return (
                  <article
                    key={dir.id}
                    className={`flex flex-col rounded-2xl border bg-surface p-3.5 transition ${
                      isColorPicked || isLayoutPicked
                        ? "border-accent/50 shadow-lg"
                        : "border-line"
                    }`}
                  >
                    <div className="mb-2.5 flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink">
                        <span className="grid h-6 w-6 place-items-center rounded-lg bg-well text-xs font-bold text-ink">
                          {dir.label}
                        </span>
                        <span className="truncate">{dir.genes.paletteName}</span>
                      </span>
                      <div className="flex items-center gap-1">
                        {isColorPicked && (
                          <span className="rounded-md bg-accent/20 px-1.5 py-0.5 text-[10px] font-medium text-accent-bright">
                            配色来源
                          </span>
                        )}
                        {isLayoutPicked && (
                          <span className="rounded-md bg-jade/20 px-1.5 py-0.5 text-[10px] font-medium text-jade">
                            版式来源
                          </span>
                        )}
                      </div>
                    </div>

                    <ArtworkSvgCard svg={directionSvgs[dir.id] || ""} className="aspect-[3/4] w-full" />

                    {/* Plain-Chinese Gene Labels (1.3) */}
                    <div className="mt-3 space-y-1.5 rounded-xl border border-line/70 bg-well/70 p-2.5 text-[11.5px]">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1 text-muted">
                          <Palette className="h-3 w-3" /> 配色
                        </span>
                        <span className="flex items-center gap-1.5 font-medium text-ink">
                          <span className="flex -space-x-1">
                            {dir.artwork.colors.slice(0, 3).map((hex, i) => (
                              <span
                                key={`${hex}-${i}`}
                                className="h-3 w-3 rounded-full border border-white/20"
                                style={{ background: hex }}
                              />
                            ))}
                          </span>
                          {dir.genes.paletteName}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1 text-muted">
                          <LayoutGrid className="h-3 w-3" /> 版式
                        </span>
                        <span className="font-medium text-ink">{dir.genes.layoutName}</span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1 text-muted">
                          <Type className="h-3 w-3" /> 字体气质
                        </span>
                        <span className="font-medium text-ink">{dir.genes.typographyMood}</span>
                      </div>
                    </div>

                    {/* Explicit Gene Source Picker Buttons (1.4) */}
                    <div className="mt-3 grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setColorId(dir.id)}
                        className={`inline-flex h-9 items-center justify-center gap-1 rounded-xl border text-xs font-medium transition ${
                          isColorPicked
                            ? "border-accent bg-accent/20 text-accent-bright"
                            : "border-line bg-well text-ink-2 hover:border-line-strong hover:text-ink"
                        }`}
                      >
                        {isColorPicked && <Check className="h-3.5 w-3.5" />}
                        借它的配色
                      </button>
                      <button
                        type="button"
                        onClick={() => setLayoutId(dir.id)}
                        className={`inline-flex h-9 items-center justify-center gap-1 rounded-xl border text-xs font-medium transition ${
                          isLayoutPicked
                            ? "border-jade bg-jade/20 text-jade"
                            : "border-line bg-well text-ink-2 hover:border-line-strong hover:text-ink"
                        }`}
                      >
                        {isLayoutPicked && <Check className="h-3.5 w-3.5" />}
                        留它的版式
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>

            {/* Single Primary Action Bar (sticky on mobile 390px) */}
            <div className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-canvas/95 p-3 backdrop-blur-md sm:static sm:border-0 sm:bg-transparent sm:p-0 sm:pt-2">
              <div className="mx-auto flex max-w-md flex-col items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleComposeD}
                  className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary px-6 text-sm font-medium text-primary-foreground shadow-lg transition hover:opacity-90"
                >
                  <GitMerge className="h-4 w-4" />
                  生成组合稿（{colorId} 配色 + {layoutId} 版式 · 0 积分）
                  <ArrowRight className="h-4 w-4" />
                </button>
                <span className="text-[11px] text-muted">本机实时合成，不扣积分</span>
              </div>
            </div>
          </section>
        )}

        {/* STEP 3: D Deliverable Page (1.5) */}
        {step === "deliver" && mixResult && (
          <section className="space-y-6">
            <div className="space-y-1">
              <h1 className="text-xl font-semibold tracking-tight text-ink sm:text-2xl">
                你的组合稿 D 已生成
              </h1>
              <p className="text-[13px] text-ink-2">
                拖动滑杆对照原方向，确认满意后可直接导出 PNG / SVG，或进入完整画布继续微调。
              </p>
            </div>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              {/* Left: Interactive Before/After Comparison Slider */}
              <div className="space-y-3 lg:col-span-6">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-ink-2">拖动对比原稿与组合稿 D</span>
                  <div className="inline-flex rounded-lg border border-line bg-surface p-0.5">
                    <button
                      type="button"
                      onClick={() => setCompareTarget("color")}
                      className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition ${
                        compareTarget === "color"
                          ? "bg-fill-selected text-ink"
                          : "text-muted hover:text-ink"
                      }`}
                    >
                      对比 {mixResult.colorSource.label}（配色源）
                    </button>
                    <button
                      type="button"
                      onClick={() => setCompareTarget("layout")}
                      className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition ${
                        compareTarget === "layout"
                          ? "bg-fill-selected text-ink"
                          : "text-muted hover:text-ink"
                      }`}
                    >
                      对比 {mixResult.layoutSource.label}（版式源）
                    </button>
                  </div>
                </div>

                {/* Visual Before/After Container */}
                <div className="relative mx-auto aspect-[3/4] w-full max-w-[400px] select-none overflow-hidden rounded-2xl border border-accent/40 bg-well shadow-2xl">
                  {/* Base layer: D Result */}
                  <div
                    className="absolute inset-0 [&_svg]:h-full [&_svg]:w-full"
                    dangerouslySetInnerHTML={{ __html: resultSvg }}
                  />
                  {/* Clipped overlay: Original A or B */}
                  <div
                    className="absolute inset-0 [&_svg]:h-full [&_svg]:w-full"
                    style={{ clipPath: `inset(0 ${100 - sliderPct}% 0 0)` }}
                    dangerouslySetInnerHTML={{ __html: compareSvg }}
                  />
                  {/* Divider line */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-y-0 w-0.5 bg-white/90 shadow-[0_0_8px_rgba(0,0,0,0.6)]"
                    style={{ left: `${sliderPct}%` }}
                  />
                  <span className="pointer-events-none absolute top-3 left-3 rounded-md bg-black/70 px-2 py-0.5 text-[10.5px] font-medium text-white backdrop-blur-xs">
                    原稿 {compareTarget === "color" ? mixResult.colorSource.label : mixResult.layoutSource.label}
                  </span>
                  <span className="pointer-events-none absolute top-3 right-3 rounded-md bg-accent/90 px-2 py-0.5 text-[10.5px] font-semibold text-white backdrop-blur-xs">
                    组合稿 D
                  </span>
                  <input
                    type="range"
                    aria-label="原稿与组合稿对比滑杆"
                    min={0}
                    max={100}
                    value={sliderPct}
                    onChange={(e) => setSliderPct(Number(e.target.value))}
                    className="absolute inset-0 h-full w-full cursor-ew-resize opacity-0"
                  />
                </div>

                <div className="mx-auto flex max-w-[400px] items-center justify-between text-[11px] text-muted">
                  <span>← 偏原稿</span>
                  <span>左右滑动对比</span>
                  <span>看完整 D 稿 →</span>
                </div>
              </div>

              {/* Right: Inheritance Breakdown + 3 Actions */}
              <div className="flex flex-col justify-between gap-5 lg:col-span-6">
                <div className="space-y-4 rounded-2xl border border-line bg-surface p-4 sm:p-5">
                  <h2 className="text-sm font-semibold text-ink">继承说明</h2>

                  <div className="space-y-1.5">
                    <div className="text-[11px] font-medium text-jade">✓ 保留了什么</div>
                    <ul className="space-y-1 text-xs leading-relaxed text-ink-2">
                      {mixResult.inheritance.kept.map((item) => (
                        <li key={item}>· {item}</li>
                      ))}
                    </ul>
                  </div>

                  <div className="space-y-1.5">
                    <div className="text-[11px] font-medium text-accent-bright">✦ 改了什么</div>
                    <ul className="space-y-1 text-xs leading-relaxed text-ink-2">
                      {mixResult.inheritance.changed.map((item) => (
                        <li key={item}>· {item}</li>
                      ))}
                    </ul>
                  </div>

                  <div className="space-y-1.5 border-t border-line pt-3">
                    <div className="text-[11px] font-medium text-amber-300">! 哪里不确定 / 注意事项</div>
                    <ul className="space-y-1 text-xs leading-relaxed text-ink-2">
                      {mixResult.inheritance.uncertain.map((item) => (
                        <li key={item}>· {item}</li>
                      ))}
                    </ul>
                  </div>
                </div>

                {/* 3 Actions: [导出] [继续编辑] [换个组合] */}
                <div className="space-y-3 rounded-2xl border border-line bg-surface p-4 sm:p-5">
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => void handleExport("png")}
                      className="inline-flex h-11 items-center justify-center gap-1.5 rounded-xl bg-primary text-xs font-medium text-primary-foreground transition hover:opacity-90 sm:text-[13px]"
                    >
                      <Download className="h-4 w-4" />
                      导出 PNG
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleExport("svg")}
                      className="inline-flex h-11 items-center justify-center gap-1.5 rounded-xl border border-line-strong bg-surface-2 text-xs font-medium text-ink transition hover:bg-fill-hover sm:text-[13px]"
                    >
                      <Download className="h-4 w-4" />
                      导出可编辑 SVG
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      disabled={busyCanvas}
                      onClick={() => void handleContinueInCanvas()}
                      className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-accent/40 bg-accent/12 text-xs font-medium text-accent-bright transition hover:bg-accent/20 disabled:opacity-50"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      {busyCanvas ? "正在打开画布…" : "继续编辑"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setStep("pick")}
                      className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-line bg-well text-xs font-medium text-ink-2 transition hover:border-line-strong hover:text-ink"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      换个组合
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleConfirmForDesigner()}
                    className={`flex h-10 w-full items-center justify-center gap-1.5 rounded-xl border text-xs font-medium transition ${
                      sentToDesigner
                        ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                        : "border-jade/40 bg-jade/12 text-jade hover:bg-jade/20"
                    }`}
                  >
                    <Check className="h-3.5 w-3.5" />
                    {sentToDesigner ? "已复制选稿决策单（点击再次复制）" : "复制选稿决策单（发给设计师）"}
                  </button>

                  {exportNotice && (
                    <div className="rounded-xl border border-jade/30 bg-jade/10 px-3 py-2 text-xs text-jade">
                      {exportNotice}
                    </div>
                  )}

                  {/* 1.6 Deferred Login Value Nudge (non-blocking) */}
                  {!user && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-well/80 px-3 py-2 text-[11.5px] text-ink-2">
                      <span>登录可云端保存项目、获取云端生图额度与长期分享链接</span>
                      <button
                        type="button"
                        onClick={onOpenAuth}
                        className="font-medium text-accent-bright underline underline-offset-2 hover:opacity-85"
                      >
                        去登录
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Series Extension: 1 -> 4 Live-Synced Visual Series */}
            {!seriesItems ? (
              <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-accent/35 bg-gradient-to-r from-accent/12 via-surface to-surface p-4 sm:p-5">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-sm font-semibold text-ink">
                    <Sparkles className="h-4 w-4 text-accent-bright" />
                    <span>把这张 D 稿一键延展成一整套系列物料</span>
                  </div>
                  <p className="text-xs text-ink-2">
                    自动重排为 主海报（3:4）+ 社媒方图（1:1）+ 活动横幅（16:9）+ 竖版快拍（9:16），支持改字联动与单张锁定（0 积分）。
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSeriesItems(generateSeriesFromArtwork(mixResult.artwork))}
                  className="inline-flex h-10 shrink-0 items-center gap-2 rounded-xl bg-primary px-4 text-xs font-medium text-primary-foreground transition hover:opacity-90 sm:text-[13px]"
                >
                  一键延展整套物料
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            ) : (
              <SeriesExtensionPanel items={seriesItems} onChange={setSeriesItems} />
            )}
          </section>
        )}
      </main>
    </div>
  );
}
