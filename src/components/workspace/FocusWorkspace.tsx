import { workspaceKey } from "@core/workspaceScope.ts";
import { FormoLogo } from "@/components/ui/FormoLogo.tsx";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogClose,
  DialogTrigger,
} from "@/components/ui/dialog.tsx";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Blend,
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  Download,
  ImagePlus,
  Info,
  LayoutGrid,
  Palette,
  Pencil,
  Sparkles,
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

function ArtworkSvgCard({ svg, className = "" }: { svg: string; className?: string }) {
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
  const storageKey = workspaceKey(isDemo ? "formo_focus_demo_decision_v1" : "formo_focus_decision_v1");
  const [saveFailed, setSaveFailed] = useState(false);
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

  const [step, setStep] = useState<FocusStep>(restored?.step ?? (demoSession ? "pick" : "input"));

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
  const [seriesItems, setSeriesItems] = useState<SeriesItem[] | null>(() =>
    restored?.seriesItems?.length ? restored.seriesItems : null,
  );
  const [compareTarget, setCompareTarget] = useState<"color" | "layout">("layout");
  const [sliderPct, setSliderPct] = useState(0);
  const [sliding, setSliding] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  useEffect(() => {
    container.current?.scrollTo({ top: 0 });
  }, [step]);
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
      setSaveFailed(false);
    } catch {
      setSaveFailed(true);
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
    trackEvent("generate_success", {
      meta: { mode: "focus", count: generated.length, cloud: false },
    });
  };

  const handleComposeD = () => {
    if (!directions.length) return;
    trackEvent("mix_start", { meta: { mode: "focus", colorId, layoutId } });
    const composed = composeFocusResult(directions, colorId, layoutId);
    setMixResult(composed);
    setSeriesItems(null);
    setSeriesItems(null);
    setCompareTarget(colorId === layoutId ? "color" : "layout");
    setSliderPct(0);
    setSliding(false);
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
        setExportNotice(
          `已导出 ${receipt.filename}（${receipt.width}×${receipt.height} px · ${kb} KB）。`,
        );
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
        setExportNotice("已确认选稿并复制「给设计师的决策说明」。");
      } else {
        setExportNotice("已确认当前选稿决策，可直接截图或进入画布继续深化。");
      }
    } catch {
      setExportNotice("已确认当前选稿决策，可直接发给设计师或进入画布深化。");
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
      );
      const projectName = isDemo
        ? "我的第一次混搭"
        : currentInput.title.slice(0, 20) || "聚焦混搭项目";
      await onOpenInCanvas({
        name: projectName,
        nodes: graph.nodes,
        edges: graph.edges,
        focusNodeId: graph.mixNodeId,
        accent: mixResult.artwork.accent,
      });
    } finally {
      setBusyCanvas(false);
    }
  };

  const stepIndex = step === "input" ? 1 : step === "pick" ? 2 : 3;

  return (
    <div ref={container} className="h-dvh w-full overflow-y-auto bg-canvas text-ink">
      {/* Minimal Topbar */}
      <header className="sticky top-0 z-30 border-b border-line bg-canvas/90 backdrop-blur-md">
        <div className="mx-auto flex h-20 xl:h-24 items-center justify-between gap-2 px-4 sm:px-12">
          <button
            type="button"
            onClick={onBack}
            className="hidden items-center md:flex"
          >
            <FormoLogo />
          </button>

          {/* Compact 3-step indicator */}
          <div className="flex items-center gap-1.5 text-[11px] sm:gap-2 sm:text-xs">
            {[
              { idx: 1, label: "01　填写需求" },
              { idx: 2, label: "02　挑选方向" },
              { idx: 3, label: "03　组合交付" },
            ].map((item) => (
              <span
                key={item.idx}
                className={`rounded-xl px-1 sm:px-4 py-3 sm:text-sm font-medium transition ${
                  stepIndex === item.idx
                    ? "bg-surface-2 text-ink"
                    : stepIndex > item.idx
                      ? "text-jade"
                      : "text-muted"
                }`}
              >
                {item.label}
              </span>
            ))}
          </div>

          <button type="button" onClick={onBack} aria-label="返回工作台" className="studio-action">
            <ArrowLeft size={16} />
            <span className="hidden sm:block">返回工作台</span>
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-[1536px] px-5 py-8 sm:px-12 xl:py-14">
        <p className="mb-4 text-xs leading-5 text-muted" role={saveFailed ? "alert" : "status"}>
          {saveFailed ? "浏览器无法暂存这份草稿，请先导出作品或带入画布保存。" : "草稿暂存在当前标签页，关闭前请导出作品或带入画布保存。"}
        </p>
        {/* 1.1 Isolated Demo Notice */}
        {isDemo && (
          <div className="mb-5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-accent/30 bg-accent/10 px-3.5 py-2.5 text-xs text-ink">
            <span className="flex items-center gap-2">
              <Info className="h-3.5 w-3.5 shrink-0 text-accent-bright" />
              <span>
                <b>演示项目副本</b>：你可以在这里放心点选混搭，修改不会保存到原示例项目「
                {title.trim() || "示例项目"}」。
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
          <section className="grid gap-10 lg:grid-cols-[1.06fr_1fr] lg:gap-[8%] items-start">
            <div className="min-w-0">
              <div className="mb-6 space-y-1.5">
                <h1 className="text-2xl font-medium tracking-tight text-ink xl:text-[34px] xl:leading-tight">
                  先给海报一个主题<span className="sr-only">，先给你 3 个差异方向</span>
                </h1>
                <p className="text-[13px] text-ink-2">填写需要保留的信息，先在本机生成三个方向。</p>
              </div>

              <div className="space-y-6 [&_input]:text-[15px] [&_input]:h-12 xl:[&_input]:h-14 [&_label]:text-sm [&_label]:mb-2">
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

                <div className="grid grid-cols-1 gap-6">
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-ink-2">
                      时间、地点或卖点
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
                    <label className="text-xs font-medium text-ink-2">
                      风格参考（选色系或上传参考图）
                    </label>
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
                    {showExtraNote ? (
                      <ChevronUp className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5" />
                    )}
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
            </div>
            <aside className="hidden lg:block rounded-[22px] bg-surface border border-line p-[8%]">
              <div className="relative mx-auto aspect-[3/4] overflow-hidden rounded-xl bg-well">
                <img
                  src={referenceImage ?? "/moon.png"}
                  className="h-full w-full object-cover"
                  alt={referenceImage ? "上传的风格参考图" : "月球漫游海报示例"}
                />
                {!referenceImage && (
                  <div className="absolute inset-0 flex flex-col justify-between bg-linear-to-t from-[#06081c] via-transparent to-transparent text-white p-[7%]">
                    <span className="tracking-[.35em] text-xs">FORMO　/　LIVE</span>
                    <div>
                      <strong className="block text-[clamp(32px,3.5vw,68px)] font-bold">
                        月球漫游
                      </strong>
                      <p className="mt-3 xl:text-lg">12.19　19:30　·　金山天文台</p>
                    </div>
                  </div>
                )}
              </div>
              <div className="flex justify-between items-center mt-6 gap-3">
                <div>
                  <h2 className="text-lg font-medium">参考预览</h2>
                  <p className="mt-2 text-sm text-muted">
                    {referenceImage ? "已上传风格参考" : "3:4　/　活动海报示例"}
                  </p>
                </div>
                <button
                  type="button"
                  className="studio-action"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <ImagePlus size={16} />
                  替换参考
                </button>
              </div>
            </aside>
          </section>
        )}

        {/* STEP 2: 3 Large Direction Cards + Explicit Gene Picker (1.3 & 1.4) */}
        {step === "pick" && (
          <section className="space-y-5">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div className="space-y-1">
                <h1 className="text-2xl font-medium tracking-tight text-ink xl:text-[34px] xl:leading-tight">
                  挑出你喜欢的配色和版式
                </h1>
                <p className="text-[13px] text-ink-2">选一张借配色，再选一张保留版式。</p>
              </div>
              {!isDemo && (
                <button type="button" onClick={() => setStep("input")} className="studio-action">
                  <Pencil size={16} />
                  修改需求
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 gap-5 md:grid-cols-3 xl:gap-9 pt-3">
              {directions.map((dir) => {
                const isColorPicked = colorId === dir.id;
                const isLayoutPicked = layoutId === dir.id;
                return (
                  <article
                    key={dir.id}
                    className={`flex flex-col rounded-[22px] border bg-surface p-4 xl:p-6 transition ${
                      isColorPicked || isLayoutPicked ? "border-accent/50 shadow-lg" : "border-line"
                    }`}
                  >
                    <ArtworkSvgCard
                      svg={directionSvgs[dir.id] || ""}
                      className="aspect-[3/4] w-full max-w-[380px] mx-auto"
                    />
                    <details className="my-4 w-full max-w-[380px] mx-auto">
                      <summary className="flex cursor-pointer items-center gap-3 text-[17px] font-medium">
                        {dir.label}
                        <span className="truncate">{dir.genes.paletteName}</span>
                        <span className="ml-auto flex h-[18px] w-[36%] shrink-0 rounded-md overflow-hidden">
                          {dir.artwork.colors.slice(0, 5).map((color, i) => (
                            <span key={i} className="flex-1" style={{ backgroundColor: color }} />
                          ))}
                        </span>
                        <ChevronDown size={14} className="shrink-0 text-muted" />
                      </summary>
                      <p className="mt-3 text-sm leading-6 text-ink-2">
                        版式　{dir.genes.layoutName}
                        <br />
                        字体气质　{dir.genes.typographyMood}
                      </p>
                    </details>
                    {/* Explicit Gene Source Picker Buttons (1.4) */}
                    <div className="grid grid-cols-2 gap-2 mt-auto w-full max-w-[380px] mx-auto xl:gap-5">
                      <button
                        type="button"
                        onClick={() => setColorId(dir.id)}
                        aria-pressed={isColorPicked}
                        className={`studio-action !px-1 !text-xs xl:!text-sm ${isColorPicked ? "studio-primary" : ""}`}
                      >
                        {isColorPicked ? <Check size={15} /> : <Palette size={15} />}
                        借它的配色
                      </button>
                      <button
                        type="button"
                        onClick={() => setLayoutId(dir.id)}
                        aria-pressed={isLayoutPicked}
                        className={`studio-action !px-1 !text-xs xl:!text-sm ${isLayoutPicked ? "studio-primary" : ""}`}
                      >
                        {isLayoutPicked ? <Check size={15} /> : <LayoutGrid size={15} />}
                        留它的版式
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>

            <div className="fixed sm:sticky inset-x-0 bottom-0 z-20 flex flex-wrap items-center justify-between gap-3 border border-line bg-well p-3 sm:rounded-[20px] sm:bottom-4 lg:px-7 lg:py-5">
              <span className="inline-flex items-center gap-3 text-sm lg:text-lg">
                <Blend size={20} />
                {selectedColorCard?.label} 的配色<span className="text-muted">+</span>
                {selectedLayoutCard?.label} 的版式
              </span>
              <button
                type="button"
                onClick={handleComposeD}
                className="studio-action studio-primary lg:!h-[54px]"
              >
                <ArrowRight size={16} />
                生成组合稿 D　·　0 积分
              </button>
            </div>
          </section>
        )}

        {/* STEP 3: D Deliverable Page (1.5) */}
        {step === "deliver" && mixResult && (
          <section className="space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-[1.16fr_1fr] lg:gap-[7%] gap-7">
              <div className="space-y-4 bg-well border border-line rounded-[22px] p-5 lg:p-10">
                {sliding && (
                  <>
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
                    <div className="relative mx-auto aspect-[3/4] w-full max-w-[550px] select-none overflow-hidden rounded-2xl border border-accent/40 bg-well shadow-2xl">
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
                        原稿{" "}
                        {compareTarget === "color"
                          ? mixResult.colorSource.label
                          : mixResult.layoutSource.label}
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
                      <span>← 偏组合稿</span>
                      <span>左右滑动对比</span>
                      <span>查看完整原稿 →</span>
                    </div>
                  </>
                )}
                {!sliding && (
                  <ArtworkSvgCard
                    svg={resultSvg}
                    className="aspect-[3/4] mx-auto w-full max-w-[582px]"
                  />
                )}
                <div className="flex items-center justify-between text-sm">
                  <span>组合稿 D　·　{mixResult.artwork.ratio}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setSliding(!sliding);
                      setSliderPct(50);
                    }}
                    className="studio-action !h-10"
                  >
                    {sliding ? "看完整 D 稿" : "滑动对比"}
                  </button>
                </div>
              </div>
              <div className="flex min-w-0 flex-col gap-5 lg:pt-12">
                <h1 className="text-3xl xl:text-[40px] font-medium tracking-tight">
                  你的组合稿 D 已生成
                </h1>
                <p className="text-ink-2 mb-2">保留了需求信息，可以直接导出，或进入画布精修。</p>
                {[mixResult.colorSource, mixResult.layoutSource].map((d, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => setCompareTarget(i ? "layout" : "color")}
                    aria-pressed={compareTarget === (i ? "layout" : "color")}
                    className="flex items-center gap-4 p-3 rounded-2xl bg-surface border border-line hover:border-line-strong aria-pressed:border-muted"
                  >
                    <ArtworkSvgCard
                      svg={directionSvgs[d.id] || ""}
                      className="w-[54px] aspect-[3/4] shrink-0"
                    />
                    <span className="truncate text-base">
                      {d.label}　{d.genes.paletteName}
                    </span>
                    <span className="ml-auto text-sm text-ink-2 shrink-0">
                      {i ? "保留版式" : "借用配色"}
                    </span>
                    <Check size={16} className="text-jade" />
                  </button>
                ))}
                <details className="space-y-3 text-sm text-ink-2">
                  <summary className="cursor-pointer">继承说明与注意事项</summary>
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
                    <div className="text-[11px] font-medium text-amber-300">
                      ! 哪里不确定 / 注意事项
                    </div>
                    <ul className="space-y-1 text-xs leading-relaxed text-ink-2">
                      {mixResult.inheritance.uncertain.map((item) => (
                        <li key={item}>· {item}</li>
                      ))}
                    </ul>
                  </div>
                </details>
                <button
                  className="studio-action studio-primary !h-14"
                  type="button"
                  disabled={busyCanvas}
                  onClick={() => void handleContinueInCanvas()}
                >
                  <Pencil size={16} />
                  {busyCanvas ? "正在打开画布…" : "进入画布继续编辑"}
                </button>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    className="studio-action !px-1"
                    type="button"
                    onClick={() => void handleExport("png")}
                  >
                    <Download size={16} />
                    导出 PNG
                  </button>
                  <button
                    className="studio-action !px-1"
                    type="button"
                    onClick={() => void handleExport("svg")}
                  >
                    <Download size={16} />
                    导出可编辑 SVG
                  </button>
                </div>
                {!seriesItems && (
                  <button
                    className="studio-action"
                    type="button"
                    onClick={() => {
                      setSeriesItems(generateSeriesFromArtwork(mixResult.artwork));
                      requestAnimationFrame(() =>
                        document.getElementById("series-output")?.scrollIntoView(),
                      );
                    }}
                  >
                    <Sparkles size={16} />
                    导出其他尺寸
                  </button>
                )}
                <div className="flex justify-between">
                  <button className="studio-action" onClick={() => setStep("pick")} type="button">
                    <ArrowLeft size={16} />
                    换个组合
                  </button>
                  <Dialog>
                    <DialogTrigger className="studio-action">
                      <Blend size={16} />
                      并排对比
                    </DialogTrigger>
                    <DialogContent
                      size="xl"
                      className="w-[min(94vw,1160px)] overflow-y-auto"
                      aria-describedby={undefined}
                    >
                      <DialogTitle>并排对比</DialogTitle>
                      <div className="grid grid-cols-2 gap-5 my-6 lg:gap-16 lg:px-9">
                        {[compareSvg, resultSvg].map((svg, i) => (
                          <div key={i}>
                            <ArtworkSvgCard
                              svg={svg}
                              className="aspect-[3/4] mx-auto max-h-[60dvh]"
                            />
                            <h3 className="mt-4 text-base font-medium">
                              {i
                                ? "D　组合稿"
                                : compareTarget === "color"
                                  ? mixResult.colorSource.label + "　配色来源"
                                  : mixResult.layoutSource.label + "　版式来源"}
                            </h3>
                          </div>
                        ))}
                      </div>
                      <div className="flex flex-wrap gap-3 justify-end">
                        <DialogClose className="studio-action">返回结果</DialogClose>
                        <button
                          className="studio-action studio-primary"
                          type="button"
                          disabled={busyCanvas}
                          onClick={() => void handleContinueInCanvas()}
                        >
                          继续编辑 D
                        </button>
                      </div>
                    </DialogContent>
                  </Dialog>
                </div>
                <div className="grid gap-3">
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
                    {sentToDesigner
                      ? "已复制选稿决策单（点击再次复制）"
                      : "复制选稿决策单（发给设计师）"}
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

            {seriesItems && (
              <div id="series-output" className="scroll-mt-28">
                <SeriesExtensionPanel items={seriesItems} onChange={setSeriesItems} />
              </div>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
