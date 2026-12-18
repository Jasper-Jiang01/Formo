import {
  ArrowRight,
  Camera,
  Check,
  Layers,
  LayoutGrid,
  Lock,
  Palette,
  Plus,
  RotateCw,
  Sparkles,
  Sun,
  Unlock,
  Upload,
} from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { buildLocalDecomposition } from "@core/designDeconstruct.ts";
import { analyzeImageSource } from "@core/imageAnalyzer.ts";
import { renderArtworkSvg, type ArtworkSpec } from "@core/posterSvg.ts";
import {
  generateSeriesFromArtwork,
  SERIES_PALETTE_THEMES,
  syncSeriesItems,
  toggleSeriesItemLock,
  type SeriesItem,
} from "@core/seriesEngine.ts";
import { trackEvent } from "@core/telemetry.ts";
import type { CanvasEdge, CanvasNode, DesignDecomposition } from "@core/types.ts";

export type HeroTabId = "deconstruct" | "series" | "studio";

interface DeconstructSample {
  id: string;
  label: string;
  src: string;
  name: string;
  ratio: string;
  colors: string[];
  lockColor: string;
  paletteName: string;
  layouts: string[];
  moodTags: string[];
  subjectLabel: string;
}

const DECONSTRUCT_SAMPLES: readonly DeconstructSample[] = [
  {
    id: "moon",
    label: "天文展览海报",
    src: "/moon.png",
    name: "月球漫游主视觉",
    ratio: "3:4",
    colors: ["#12162E", "#262D59", "#6247EF", "#9CA7DB", "#F5F7FF"],
    lockColor: "#6247EF",
    paletteName: "星夜靛蓝",
    layouts: ["大图沉浸"],
    moodTags: ["暗调留白", "科技感", "冷调月光"],
    subjectLabel: "月球环形山主体",
  },
  {
    id: "ecommerce",
    label: "护肤精华主图",
    src: "/templates/ecommerce-hero.jpg",
    name: "琥珀精华瓶商业主图",
    ratio: "3:4",
    colors: ["#1E1A16", "#5E4330", "#B87A4B", "#D8C5B0", "#F5EFE6"],
    lockColor: "#B87A4B",
    paletteName: "暖砂琥珀",
    layouts: ["杂志分栏"],
    moodTags: ["暖调自然光", "编辑感", "极简石材"],
    subjectLabel: "琥珀磨砂滴管瓶",
  },
  {
    id: "ip",
    label: "潮玩角色视觉",
    src: "/templates/ip-character.jpg",
    name: "宇航潮玩角色设定",
    ratio: "1:1",
    colors: ["#131824", "#2B3A55", "#5B8DEF", "#E5C6A8", "#F4F6FA"],
    lockColor: "#5B8DEF",
    paletteName: "雾蓝潮玩",
    layouts: ["模块网格"],
    moodTags: ["柔光棚拍", "哑光材质", "克制留白"],
    subjectLabel: "宇航头盔角色主体",
  },
];

interface StudioPreset {
  id: "front" | "angle45" | "heroDark";
  label: string;
  angleDeg: number;
  pitchDeg: number;
  cameraLabel: string;
  lightingLabel: string;
  backdropLabel: string;
  image: string;
  fallbackImage: string;
  briefText: string;
}

const STUDIO_PRESETS: readonly StudioPreset[] = [
  {
    id: "front",
    label: "平视正拍 · 柔光棚拍",
    angleDeg: 0,
    pitchDeg: 4,
    cameraLabel: "平视正交 · 85mm 棚拍",
    lightingLabel: "冷白柔光箱 · 均匀漫反射",
    backdropLabel: "浅灰建筑石材台面",
    image: "/demos/studio-front-cool.jpg",
    fallbackImage: "/templates/ecommerce-hero.jpg",
    briefText:
      "锁定产品瓶身结构与比例，平视正交 85mm 棚拍视角，冷白柔光箱均匀打光，浅灰哑光建筑石材台面，极简商业静物摄影",
  },
  {
    id: "angle45",
    label: "45° 俯拍 · 午后窗光",
    angleDeg: 42,
    pitchDeg: 24,
    cameraLabel: "45° 等轴商业俯拍",
    lightingLabel: "午后暖阳窗光 · 植物斑驳投影",
    backdropLabel: "暖色洞石自然台面",
    image: "/demos/studio-angle-warm.jpg",
    fallbackImage: "/templates/ecommerce-hero.jpg",
    briefText:
      "锁定产品瓶身结构，45 度等轴商业俯拍机位，金色午后窗光与细腻植物投影，暖砂洞石材质台面，高定杂志护肤摄影",
  },
  {
    id: "heroDark",
    label: "3/4 英雄视角 · 暗调金边",
    angleDeg: -36,
    pitchDeg: -10,
    cameraLabel: "3/4 低角度英雄机位",
    lightingLabel: "暗调轮廓金边光 · 玻璃水波折射",
    backdropLabel: "深黑玄武岩暗调背景",
    image: "/demos/studio-hero-dark.jpg",
    fallbackImage: "/templates/ecommerce-hero.jpg",
    briefText:
      "锁定产品瓶身结构，3/4 低角度英雄机位，暗调高奢摄影棚轮廓金边光与玻璃折射细节，深黑玄武岩台面",
  },
];

const SERIES_QUICK_TITLES = ["月球漫游", "新品发布会", "独立书展", "夏日音乐节"] as const;

const BASE_SERIES_ARTWORK: ArtworkSpec = {
  mode: "poster",
  layout: "hero",
  ratio: "3:4",
  bg: "#143125",
  fg: "#F4F1E8",
  accent: "#E09F3E",
  colors: ["#143125", "#2D6A4F", "#E09F3E", "#84C7A5", "#F4F1E8"],
  visualMotif: "botanical",
  texture: "linen",
  image: "/demos/remix-result-hero.jpg",
  title: SERIES_QUICK_TITLES[0],
  sub: "4 月 18 日 10:00 · 杭州良渚艺术中心",
  badge: "ALTERA LIVE",
  cta: "立即预约",
  idea: "真实 AI 主视觉 + 一套同步延展四种尺寸",
};

const TABS: readonly {
  id: HeroTabId;
  title: string;
  subtitle: string;
  icon: typeof Layers;
}[] = [
  {
    id: "deconstruct",
    title: "拆解一张设计",
    subtitle: "上传海报 → 配色、排版、主体秒级分离",
    icon: Layers,
  },
  {
    id: "series",
    title: "生成一整套物料",
    subtitle: "改一次活动名 → 四张不同尺寸同步联动",
    icon: LayoutGrid,
  },
  {
    id: "studio",
    title: "搭建产品摄影棚",
    subtitle: "旋转产品白模 → 切换机位、布光与成片",
    icon: Camera,
  },
];

export interface HeroPlaygroundProps {
  creating?: boolean;
  onCreateFromGraph: (
    name: string,
    nodes: CanvasNode[],
    edges: CanvasEdge[],
    accent?: string,
  ) => Promise<void>;
  onOpenFocusMode: () => void;
}

function LayoutSkeletonMini({ skeleton }: { skeleton: string }) {
  if (skeleton === "杂志分栏") {
    return (
      <div className="grid h-14 w-12 shrink-0 grid-cols-2 gap-1 rounded-md border border-line bg-well p-1">
        <div className="rounded-xs bg-accent/45" />
        <div className="flex flex-col justify-between py-0.5">
          <div className="h-1.5 w-full rounded-full bg-ink/50" />
          <div className="h-1 w-4/5 rounded-full bg-ink/25" />
          <div className="h-2 w-full rounded-xs bg-ink/15" />
        </div>
      </div>
    );
  }
  if (skeleton === "模块网格") {
    return (
      <div className="grid h-14 w-12 shrink-0 grid-cols-2 grid-rows-2 gap-1 rounded-md border border-line bg-well p-1">
        <div className="rounded-xs bg-accent/45" />
        <div className="rounded-xs bg-ink/20" />
        <div className="rounded-xs bg-ink/20" />
        <div className="rounded-xs bg-ink/35" />
      </div>
    );
  }
  return (
    <div className="flex h-14 w-12 shrink-0 flex-col justify-between rounded-md border border-line bg-well p-1">
      <div className="h-1.5 w-2/3 rounded-full bg-ink/35" />
      <div className="h-6 w-full rounded-xs bg-accent/45" />
      <div className="space-y-0.5">
        <div className="h-1.5 w-full rounded-full bg-ink/50" />
        <div className="h-1 w-3/4 rounded-full bg-ink/25" />
      </div>
    </div>
  );
}

export function HeroPlayground({
  creating = false,
  onCreateFromGraph,
  onOpenFocusMode,
}: HeroPlaygroundProps) {
  const [activeTab, setActiveTab] = useState<HeroTabId>("deconstruct");

  // --- Tab 1: Deconstruct state ---
  const [sampleIdx, setSampleIdx] = useState(0);
  const [customImage, setCustomImage] = useState<{
    src: string;
    name: string;
    decomp: DesignDecomposition;
  } | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);

  const currentSample = DECONSTRUCT_SAMPLES[sampleIdx] ?? DECONSTRUCT_SAMPLES[0]!;
  const activeDecomp = useMemo<DesignDecomposition>(() => {
    if (customImage) return customImage.decomp;
    const base = buildLocalDecomposition({
      name: currentSample.name,
      analyzedColors: [...currentSample.colors],
      analyzedLock: currentSample.lockColor,
      analyzedPaletteName: currentSample.paletteName,
      analyzedRatio: currentSample.ratio,
      analyzedLayouts: [...currentSample.layouts],
      analyzedMoodTags: [...currentSample.moodTags],
    });
    return {
      ...base,
      subject: {
        ...base.subject,
        label: currentSample.subjectLabel,
      },
    };
  }, [customImage, currentSample]);

  const activeDecompSrc = customImage ? customImage.src : currentSample.src;
  const activeDecompName = customImage ? customImage.name : currentSample.name;

  const handleUploadPoster = async (file: File | undefined) => {
    if (!file) return;
    setUploadError("");
    setAnalyzing(true);
    try {
      const analyzed = await analyzeImageSource(file);
      const decomp = buildLocalDecomposition({
        name: analyzed.name,
        analyzedColors: analyzed.colors,
        analyzedLock: analyzed.lockColor,
        analyzedPaletteName: analyzed.paletteName,
        analyzedRatio: analyzed.ratio,
        analyzedLayouts: analyzed.layouts,
        analyzedMoodTags: analyzed.moodTags,
      });
      setCustomImage({
        src: analyzed.dataUrl,
        name: analyzed.name.replace(/\.[^.]+$/, "") || "上传海报",
        decomp,
      });
      trackEvent("demo_interact", { meta: { tab: "deconstruct", action: "upload_poster" } });
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "无法解析这张图片，请换一张 PNG/JPG");
    } finally {
      setAnalyzing(false);
    }
  };

  // --- Tab 2: Series state ---
  const [seriesTitle, setSeriesTitle] = useState<string>(SERIES_QUICK_TITLES[0]);
  const [seriesThemeIdx, setSeriesThemeIdx] = useState(0);
  const [seriesItems, setSeriesItems] = useState<SeriesItem[]>(() =>
    generateSeriesFromArtwork(BASE_SERIES_ARTWORK),
  );

  const handleSeriesTitleChange = (nextTitle: string) => {
    setSeriesTitle(nextTitle);
    const clean = nextTitle.trim() || "月球漫游";
    setSeriesItems((prev) => syncSeriesItems(prev, { title: clean }));
  };

  const handleSeriesThemeChange = (idx: number) => {
    setSeriesThemeIdx(idx);
    const theme = SERIES_PALETTE_THEMES[idx];
    if (!theme) return;
    setSeriesItems((prev) =>
      syncSeriesItems(prev, {
        palette: {
          bg: theme.bg,
          fg: theme.fg,
          accent: theme.accent,
          colors: [...theme.colors],
        },
      }),
    );
    trackEvent("demo_interact", { meta: { tab: "series", theme: theme.id } });
  };

  const handleToggleLock = (id: SeriesItem["id"]) => {
    setSeriesItems((prev) => toggleSeriesItemLock(prev, id));
    trackEvent("demo_interact", { meta: { tab: "series", toggleLock: id } });
  };

  const seriesSvgs = useMemo(() => {
    const map: Record<string, string> = {};
    for (const item of seriesItems) {
      map[item.id] = renderArtworkSvg(item.artwork, null);
    }
    return map;
  }, [seriesItems]);

  // --- Tab 3: Studio state ---
  const [studioIdx, setStudioIdx] = useState(1);
  const [studioImgFailed, setStudioImgFailed] = useState<Record<string, boolean>>({});
  const activeStudio = STUDIO_PRESETS[studioIdx] ?? STUDIO_PRESETS[0]!;
  const [manualAngle, setManualAngle] = useState(activeStudio.angleDeg);

  const handleAngleSlider = (deg: number) => {
    setManualAngle(deg);
    if (deg <= -16) setStudioIdx(2);
    else if (deg >= 18) setStudioIdx(1);
    else setStudioIdx(0);
  };

  // --- Canvas handoffs ---
  const launchDeconstructCanvas = async () => {
    trackEvent("demo_interact", { meta: { tab: "deconstruct", action: "open_canvas" } });
    const colors = activeDecomp.palette.colors;
    const lockColor = activeDecomp.palette.lockColor || colors[0] || "#6247EF";
    const nodes: CanvasNode[] = [
      {
        id: 1,
        kind: "asset",
        x: 60,
        y: 80,
        width: 280,
        status: "ready",
        name: activeDecompName,
        image: activeDecompSrc,
        analyzedColors: colors,
        analyzedLock: lockColor,
        analyzedPaletteName: activeDecomp.palette.name,
        analyzedRatio: activeDecomp.layout.ratio,
        analyzedLayouts: [activeDecomp.layout.skeleton],
        analyzedMoodTags: activeDecomp.texture.moodTags,
        decomposition: activeDecomp,
      },
      {
        id: 2,
        kind: "palette",
        x: 410,
        y: 40,
        width: 260,
        status: "ready",
        name: activeDecomp.palette.name,
        colors,
        lockColor,
        lockedColors: [lockColor],
      },
      {
        id: 3,
        kind: "style",
        x: 410,
        y: 330,
        width: 260,
        status: "ready",
        name: `${activeDecomp.layout.skeleton} · 氛围基因`,
        tags: [...activeDecomp.texture.moodTags, activeDecomp.typography.style],
        note: `${activeDecomp.layout.summary} · ${activeDecomp.texture.lighting}`,
      },
      {
        id: 4,
        kind: "brief",
        x: 410,
        y: 660,
        width: 280,
        status: "ready",
        text: `基于「${activeDecompName}」的拆解基因（${activeDecomp.palette.name}、${activeDecomp.layout.skeleton}、${activeDecomp.texture.lighting}）延展新设计方案`,
        title: activeDecompName,
        lockedFacts: {
          title: activeDecompName,
          sub: `${activeDecomp.layout.skeleton} · ${activeDecomp.palette.name}`,
          badge: "DECONSTRUCT",
          cta: "查看方案",
        },
      },
      {
        id: 5,
        kind: "generate",
        x: 780,
        y: 120,
        width: 520,
        status: "idle",
        mode: "poster",
        ratio: activeDecomp.layout.ratio === "1:1" ? "1:1" : "3:4",
        reason: "已载入拆解出的配色、版式与氛围基因，点击生成即可发散",
      },
    ];
    const edges: CanvasEdge[] = [
      { from: 1, to: 2 },
      { from: 1, to: 3 },
      { from: 1, to: 5 },
      { from: 2, to: 5 },
      { from: 3, to: 5 },
      { from: 4, to: 5 },
    ];
    await onCreateFromGraph(`${activeDecompName} · 拆解重组`, nodes, edges, lockColor);
  };

  const launchSeriesCanvas = async () => {
    trackEvent("demo_interact", { meta: { tab: "series", action: "open_canvas" } });
    const cleanTitle = seriesTitle.trim() || "月球漫游";
    const theme = SERIES_PALETTE_THEMES[seriesThemeIdx] ?? SERIES_PALETTE_THEMES[0]!;
    const primaryArtwork = seriesItems[0]?.artwork ?? BASE_SERIES_ARTWORK;
    const nodes: CanvasNode[] = [
      {
        id: 1,
        kind: "brief",
        x: 60,
        y: 120,
        width: 280,
        status: "ready",
        text: `「${cleanTitle}」全套活动视觉物料，主色 ${theme.accent}，包含 3:4 主海报、16:9 横幅、1:1 方图与 9:16 竖版快拍`,
        title: cleanTitle,
        lockedFacts: {
          title: cleanTitle,
          sub: primaryArtwork.sub,
          badge: primaryArtwork.badge,
          cta: primaryArtwork.cta,
        },
      },
      {
        id: 2,
        kind: "generate",
        x: 410,
        y: 80,
        width: 360,
        status: "ready",
        mode: "poster",
        ratio: "3:4",
        directionCount: 1,
        reason: `${cleanTitle} 主定稿 · ${theme.label}`,
        directions: [
          {
            id: "series-main",
            label: `${cleanTitle} 主定稿`,
            concept: theme.label,
            rationale: `主色 ${theme.accent}，同步驱动 4 尺寸联动延展`,
            artwork: primaryArtwork,
          },
        ],
      },
      {
        id: 3,
        kind: "series",
        x: 840,
        y: 60,
        width: 560,
        status: "ready",
        reason: `已同步「${cleanTitle}」的 4 种联动尺寸（含单张锁定状态）`,
        seriesItems,
      },
    ];
    const edges: CanvasEdge[] = [
      { from: 1, to: 2 },
      { from: 2, to: 3 },
    ];
    await onCreateFromGraph(`${cleanTitle} · 整套物料`, nodes, edges, theme.accent);
  };

  const launchStudioCanvas = async () => {
    trackEvent("demo_interact", {
      meta: { tab: "studio", preset: activeStudio.id, action: "open_canvas" },
    });
    const studioSrc = studioImgFailed[activeStudio.id]
      ? activeStudio.fallbackImage
      : activeStudio.image;
    const nodes: CanvasNode[] = [
      {
        id: 1,
        kind: "asset",
        x: 60,
        y: 60,
        width: 280,
        status: "ready",
        name: "产品主体参考",
        image: studioSrc,
        analyzedColors: ["#1E1A16", "#5E4330", "#B87A4B", "#D8C5B0", "#F5EFE6"],
        analyzedLock: "#B87A4B",
        analyzedPaletteName: "暖砂琥珀",
        analyzedRatio: "4:3",
      },
      {
        id: 2,
        kind: "brief",
        x: 60,
        y: 500,
        width: 280,
        status: "ready",
        text: activeStudio.briefText,
        title: "商业产品棚拍",
      },
      {
        id: 3,
        kind: "generate",
        x: 430,
        y: 120,
        width: 520,
        status: "idle",
        mode: "visual",
        ratio: "3:4",
        reason: `已锁定机位「${activeStudio.cameraLabel}」与布光「${activeStudio.lightingLabel}」`,
      },
    ];
    const edges: CanvasEdge[] = [
      { from: 1, to: 3 },
      { from: 2, to: 3 },
    ];
    await onCreateFromGraph(`产品摄影棚 · ${activeStudio.label}`, nodes, edges, "#B87A4B");
  };

  const studioSrc = studioImgFailed[activeStudio.id]
    ? activeStudio.fallbackImage
    : activeStudio.image;

  return (
    <section className="mb-8 overflow-hidden rounded-2xl border border-line bg-surface">
      {/* Top 3-Case Interactive Demo Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-well/55 px-4 py-3 sm:px-6">
        <div role="tablist" aria-label="核心能力演示" className="grid w-full grid-cols-1 gap-2 sm:grid-cols-3">
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => {
                  setActiveTab(tab.id);
                  trackEvent("demo_interact", { meta: { switchTab: tab.id } });
                }}
                className={`group flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-left transition ${
                  active
                    ? "border-accent/60 bg-fill-selected text-ink shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]"
                    : "border-transparent bg-transparent text-ink-2 hover:border-line hover:bg-surface/70 hover:text-ink"
                }`}
              >
                <span
                  className={`mt-0.5 grid size-7 shrink-0 place-items-center rounded-lg border transition ${
                    active
                      ? "border-accent/40 bg-accent/18 text-accent-bright"
                      : "border-line bg-surface-2 text-muted group-hover:text-ink"
                  }`}
                >
                  <Icon size={15} />
                </span>
                <span className="min-w-0">
                  <span className="block text-[13px] font-semibold leading-tight">{tab.title}</span>
                  <span className="mt-0.5 block truncate text-[11px] text-muted">
                    {tab.subtitle}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Split Stage: Left 40% Controls, Right 60% Live Visual Result */}
      <div className="grid grid-cols-1 gap-6 p-5 sm:p-6 lg:grid-cols-[minmax(0,360px)_minmax(0,1fr)] lg:items-center">
        {/* ================= TAB 1: DECONSTRUCT ================= */}
        {activeTab === "deconstruct" && (
          <>
            <div className="space-y-4">
              <div>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-accent/35 bg-accent/12 px-2.5 py-0.5 text-[11px] font-medium text-accent-bright">
                  <Sparkles className="h-3 w-3" />
                  本机零等待 · 5 维设计解构
                </span>
                <h2 className="mt-2.5 text-[20px] font-semibold leading-snug tracking-tight text-ink">
                  把喜欢的海报，拆成可复用的设计基因
                </h2>
                <p className="mt-1.5 text-[13px] leading-relaxed text-ink-2">
                  上传任意参考图，立即分离出锁定色板、排版骨架、主体与光影基因，直接带进画布重组。
                </p>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11.5px] font-medium text-muted">选择示例或上传你的海报</span>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1 rounded-lg border border-accent/45 bg-accent/12 px-2.5 py-1 text-[11.5px] font-medium text-accent-bright transition hover:bg-accent/20"
                  >
                    <Upload size={12} />
                    {analyzing ? "解析中…" : "上传海报"}
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => {
                      void handleUploadPoster(e.target.files?.[0]);
                      e.target.value = "";
                    }}
                  />
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {DECONSTRUCT_SAMPLES.map((sample, idx) => {
                    const selected = !customImage && sampleIdx === idx;
                    return (
                      <button
                        key={sample.id}
                        type="button"
                        onClick={() => {
                          setCustomImage(null);
                          setSampleIdx(idx);
                          setUploadError("");
                          trackEvent("demo_interact", {
                            meta: { tab: "deconstruct", sample: sample.id },
                          });
                        }}
                        className={`group overflow-hidden rounded-xl border text-left transition ${
                          selected
                            ? "border-accent/70 bg-fill-selected ring-1 ring-accent/30"
                            : "border-line bg-well/60 hover:border-line-strong"
                        }`}
                      >
                        <div className="aspect-[4/3] w-full overflow-hidden bg-[#121211]">
                          <img
                            src={sample.src}
                            alt={sample.label}
                            className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                          />
                        </div>
                        <span className="block truncate px-2 py-1.5 text-[11px] font-medium text-ink-2 group-hover:text-ink">
                          {sample.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
                {uploadError && <p className="text-[11.5px] text-rose-300">{uploadError}</p>}
              </div>

              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <button
                  type="button"
                  disabled={creating}
                  onClick={() => void launchDeconstructCanvas()}
                  className="inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-4 text-[13px] font-medium text-primary-foreground transition hover:opacity-90"
                >
                  带这组基因进画布
                  <ArrowRight size={15} />
                </button>
                <button
                  type="button"
                  disabled={creating}
                  onClick={onOpenFocusMode}
                  className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-line bg-surface-2 px-3.5 text-[13px] font-medium text-ink-2 transition hover:border-line-strong hover:text-ink"
                >
                  <Plus size={14} />
                  从我的需求开始
                </button>
              </div>
            </div>

            {/* Right Showcase Stage: Source Poster -> 3 Exploded Gene Cards */}
            <div className="rounded-2xl border border-line/80 bg-well/75 p-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-[164px_minmax(0,1fr)] sm:items-center">
                <div className="flex flex-col gap-2">
                  <div className="relative aspect-[3/4] w-full overflow-hidden rounded-xl border border-white/15 bg-[#121211] shadow-lg">
                    <img
                      src={activeDecompSrc}
                      alt={activeDecompName}
                      className="h-full w-full object-cover"
                    />
                    <span className="absolute top-2 left-2 rounded-md bg-black/70 px-2 py-0.5 text-[10px] font-medium text-white backdrop-blur-xs">
                      原图输入
                    </span>
                  </div>
                  <span className="truncate text-[11px] font-medium text-ink-2">
                    {activeDecompName}
                  </span>
                </div>

                <div className="space-y-2.5">
                  {/* Card 1: Extracted Palette */}
                  <div className="rounded-xl border border-line bg-surface/90 p-3">
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 text-[11.5px] font-semibold text-ink">
                        <Palette size={13} className="text-accent-bright" />
                        1. 配色基因 · {activeDecomp.palette.name}
                      </span>
                      <span className="rounded-md bg-accent/15 px-1.5 py-0.5 text-[10px] font-medium text-accent-bright">
                        主色锁定 {activeDecomp.palette.lockColor}
                      </span>
                    </div>
                    <div className="grid grid-cols-5 gap-1.5">
                      {activeDecomp.palette.colors.slice(0, 5).map((hex) => {
                        const isLock =
                          Boolean(activeDecomp.palette.lockColor) &&
                          hex.toUpperCase() === activeDecomp.palette.lockColor!.toUpperCase();
                        return (
                          <div key={hex} className="space-y-1">
                            <div
                              className={`relative h-8 w-full rounded-lg border ${
                                isLock
                                  ? "border-white/70 ring-1 ring-accent"
                                  : "border-white/15"
                              }`}
                              style={{ backgroundColor: hex }}
                            >
                              {isLock && (
                                <Lock
                                  size={10}
                                  className="absolute right-1 bottom-1 text-white drop-shadow"
                                />
                              )}
                            </div>
                            <span className="block truncate font-mono text-[9.5px] text-muted">
                              {hex}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Card 2: Layout Skeleton */}
                  <div className="flex items-center gap-3 rounded-xl border border-line bg-surface/90 p-3">
                    <LayoutSkeletonMini skeleton={activeDecomp.layout.skeleton} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11.5px] font-semibold text-ink">
                          2. 排版骨架 · {activeDecomp.layout.skeleton}
                        </span>
                        <span className="rounded-md border border-line bg-well px-1.5 py-0.5 font-mono text-[10px] text-ink-2">
                          {activeDecomp.layout.ratio}
                        </span>
                      </div>
                      <p className="mt-1 text-[11.5px] text-ink-2">
                        视觉焦点：{activeDecomp.layout.focalPoint} · {activeDecomp.layout.whitespace}
                      </p>
                      <p className="mt-0.5 truncate text-[11px] text-muted">
                        字体倾向：{activeDecomp.typography.style}（{activeDecomp.typography.hierarchy}）
                      </p>
                    </div>
                  </div>

                  {/* Card 3: Subject & Lighting */}
                  <div className="rounded-xl border border-line bg-surface/90 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11.5px] font-semibold text-ink">
                        3. 主体分离 · {activeDecomp.subject.label}
                      </span>
                      <span className="rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">
                        可独立替换主体
                      </span>
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      <span className="rounded-md border border-line bg-well px-2 py-0.5 text-[10.5px] text-ink-2">
                        光影：{activeDecomp.texture.lighting}
                      </span>
                      <span className="rounded-md border border-line bg-well px-2 py-0.5 text-[10.5px] text-ink-2">
                        材质：{activeDecomp.texture.material}
                      </span>
                      {activeDecomp.texture.moodTags.slice(0, 2).map((tag) => (
                        <span
                          key={tag}
                          className="rounded-md border border-line bg-well px-2 py-0.5 text-[10.5px] text-muted"
                        >
                          #{tag}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </>
        )}

        {/* ================= TAB 2: SERIES EXTENSION ================= */}
        {activeTab === "series" && (
          <>
            <div className="space-y-4">
              <div>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-accent/35 bg-accent/12 px-2.5 py-0.5 text-[11px] font-medium text-accent-bright">
                  <LayoutGrid className="h-3 w-3" />
                  一稿变四稿 · 实时联动 + 单张锁定
                </span>
                <h2 className="mt-2.5 text-[20px] font-semibold leading-snug tracking-tight text-ink">
                  改一次活动名，四张尺寸同步重排
                </h2>
                <p className="mt-1.5 text-[13px] leading-relaxed text-ink-2">
                  输入任意标题或切换配色，右侧主海报、横幅、方图、手机长图即时同步；点击锁图标可冻结任意单张。
                </p>
              </div>

              <div className="space-y-2.5">
                <label className="block">
                  <span className="text-[11.5px] font-medium text-muted">修改活动名称（实时生效）</span>
                  <input
                    type="text"
                    value={seriesTitle}
                    onChange={(e) => handleSeriesTitleChange(e.target.value)}
                    placeholder="输入你的活动名称…"
                    maxLength={18}
                    className="mt-1.5 h-10 w-full rounded-xl border border-line bg-well px-3 text-[13.5px] font-medium text-ink outline-none transition focus:border-accent"
                  />
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {SERIES_QUICK_TITLES.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => handleSeriesTitleChange(preset)}
                      className={`rounded-lg border px-2 py-1 text-[11px] transition ${
                        seriesTitle === preset
                          ? "border-accent/60 bg-accent/15 text-accent-bright"
                          : "border-line bg-well/70 text-ink-2 hover:border-line-strong hover:text-ink"
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <span className="text-[11.5px] text-muted">联动脉冲配色：</span>
                  {SERIES_PALETTE_THEMES.map((theme, idx) => (
                    <button
                      key={theme.id}
                      type="button"
                      onClick={() => handleSeriesThemeChange(idx)}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
                        seriesThemeIdx === idx
                          ? "border-accent/60 bg-fill-selected text-ink"
                          : "border-line bg-well/60 text-ink-2 hover:text-ink"
                      }`}
                    >
                      <span
                        className="size-2.5 rounded-full"
                        style={{ backgroundColor: theme.dot }}
                      />
                      {theme.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <button
                  type="button"
                  disabled={creating}
                  onClick={() => void launchSeriesCanvas()}
                  className="inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-4 text-[13px] font-medium text-primary-foreground transition hover:opacity-90"
                >
                  带这套 4 尺寸进画布
                  <ArrowRight size={15} />
                </button>
                <button
                  type="button"
                  disabled={creating}
                  onClick={onOpenFocusMode}
                  className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-line bg-surface-2 px-3.5 text-[13px] font-medium text-ink-2 transition hover:border-line-strong hover:text-ink"
                >
                  <Plus size={14} />
                  从我的需求开始
                </button>
              </div>
            </div>

            {/* Right Showcase Stage: 4 Live Synchronized Formats */}
            <div className="rounded-2xl border border-line/80 bg-well/75 p-4">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 sm:items-end">
                {seriesItems.map((item) => {
                  const aspectClass =
                    item.ratio === "16:9"
                      ? "aspect-[16/9]"
                      : item.ratio === "1:1"
                        ? "aspect-square"
                        : item.ratio === "9:16"
                          ? "aspect-[9/16] max-h-[210px] mx-auto"
                          : "aspect-[3/4]";
                  return (
                    <div
                      key={item.id}
                      className={`flex flex-col gap-1.5 rounded-xl border p-2 transition ${
                        item.locked
                          ? "border-amber-400/50 bg-amber-500/8"
                          : "border-line bg-surface/80"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="truncate text-[10.5px] font-semibold text-ink">
                          {item.label}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleToggleLock(item.id)}
                          title={item.locked ? "已锁定，点击解锁联动" : "点击锁定此尺寸，不随全局改动"}
                          className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[9.5px] font-medium transition ${
                            item.locked
                              ? "bg-amber-400/20 text-amber-200"
                              : "bg-well text-muted hover:text-ink"
                          }`}
                        >
                          {item.locked ? <Lock size={9} /> : <Unlock size={9} />}
                          {item.locked ? "已锁" : item.ratio}
                        </button>
                      </div>
                      <div
                        className={`relative w-full overflow-hidden rounded-lg border border-white/10 shadow-md [&_svg]:h-full [&_svg]:w-full ${aspectClass}`}
                        dangerouslySetInnerHTML={{ __html: seriesSvgs[item.id] ?? "" }}
                      />
                    </div>
                  );
                })}
              </div>
              <p className="mt-2.5 text-right text-[11px] text-muted">
                提示：试着点亮任意一张右上角「锁图标」，再改标题或切配色，观察单张锁定效果
              </p>
            </div>
          </>
        )}

        {/* ================= TAB 3: PRODUCT STUDIO ================= */}
        {activeTab === "studio" && (
          <>
            <div className="space-y-4">
              <div>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-accent/35 bg-accent/12 px-2.5 py-0.5 text-[11px] font-medium text-accent-bright">
                  <Camera className="h-3 w-3" />
                  可控机位与布光 · 告别抽卡
                </span>
                <h2 className="mt-2.5 text-[20px] font-semibold leading-snug tracking-tight text-ink">
                  旋转产品白模，切换机位与商业布光
                </h2>
                <p className="mt-1.5 text-[13px] leading-relaxed text-ink-2">
                  锁住产品瓶身与比例，拖动机位滑杆或切换棚拍预设，直观预览不同机位与光影氛围。
                </p>
              </div>

              {/* Interactive White-Model Rotation Slider */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between text-[11.5px]">
                  <span className="flex items-center gap-1 font-medium text-muted">
                    <RotateCw size={12} />
                    旋转白模机位角度
                  </span>
                  <span className="font-mono text-ink-2">
                    {manualAngle > 0 ? `+${manualAngle}°` : `${manualAngle}°`}
                  </span>
                </div>
                <input
                  type="range"
                  min={-45}
                  max={45}
                  step={3}
                  value={manualAngle}
                  aria-label="旋转产品白模机位角度"
                  onChange={(e) => handleAngleSlider(Number(e.target.value))}
                  className="w-full accent-[var(--color-accent)]"
                />

                <div className="grid grid-cols-1 gap-1.5 pt-1">
                  {STUDIO_PRESETS.map((preset, idx) => {
                    const active = studioIdx === idx;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => {
                          setStudioIdx(idx);
                          setManualAngle(preset.angleDeg);
                          trackEvent("demo_interact", {
                            meta: { tab: "studio", preset: preset.id },
                          });
                        }}
                        className={`flex items-center justify-between rounded-xl border px-3 py-2 text-left text-[12px] transition ${
                          active
                            ? "border-accent/65 bg-fill-selected text-ink"
                            : "border-line bg-well/60 text-ink-2 hover:border-line-strong hover:text-ink"
                        }`}
                      >
                        <span className="flex items-center gap-2 font-medium">
                          <Sun size={13} className={active ? "text-accent-bright" : "text-muted"} />
                          {preset.label}
                        </span>
                        {active && <Check size={13} className="text-accent-bright" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <button
                  type="button"
                  disabled={creating}
                  onClick={() => void launchStudioCanvas()}
                  className="inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-4 text-[13px] font-medium text-primary-foreground transition hover:opacity-90"
                >
                  用这套机位布光开棚拍
                  <ArrowRight size={15} />
                </button>
                <button
                  type="button"
                  disabled={creating}
                  onClick={onOpenFocusMode}
                  className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-line bg-surface-2 px-3.5 text-[13px] font-medium text-ink-2 transition hover:border-line-strong hover:text-ink"
                >
                  <Plus size={14} />
                  从我的需求开始
                </button>
              </div>
            </div>

            {/* Right Showcase Stage: Rotating White Model + Commercial Studio Shot */}
            <div className="rounded-2xl border border-line/80 bg-well/75 p-4">
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-[170px_minmax(0,1fr)] sm:items-stretch">
                <div className="flex flex-col justify-between gap-2.5">
                  <div className="relative overflow-hidden rounded-xl border border-white/12 bg-[#141413]">
                    <img
                      src="/demos/clay-white-model.jpg"
                      alt="3D 白模结构参考"
                      style={{
                        transform: `perspective(640px) rotateY(${Math.round(manualAngle * 0.45)}deg) rotateX(${Math.round(-activeStudio.pitchDeg * 0.2)}deg) scale(1.04)`,
                      }}
                      className="aspect-[3/4] w-full object-cover transition-transform duration-300"
                    />
                    <span className="absolute top-2 left-2 rounded-md bg-black/65 px-1.5 py-0.5 text-[10px] font-medium text-white/90 backdrop-blur-sm">
                      白模原图 · 机位锁定
                    </span>
                  </div>
                  <div className="space-y-1.5 rounded-xl border border-line bg-surface/85 p-2.5 text-[11px]">
                    <div className="flex items-center justify-between text-ink-2">
                      <span className="text-muted">机位锁定</span>
                      <span className="truncate font-medium text-ink">
                        {activeStudio.cameraLabel.split("·")[0]}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-ink-2">
                      <span className="text-muted">布光方案</span>
                      <span className="truncate font-medium text-ink">
                        {activeStudio.lightingLabel.split("·")[0]}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-ink-2">
                      <span className="text-muted">产品结构</span>
                      <span className="font-medium text-emerald-300">100% 锁定</span>
                    </div>
                  </div>
                </div>

                <div className="relative overflow-hidden rounded-xl border border-white/15 bg-[#121211] shadow-xl">
                  <img
                    key={studioSrc}
                    src={studioSrc}
                    alt={activeStudio.label}
                    onError={() =>
                      setStudioImgFailed((prev) => ({ ...prev, [activeStudio.id]: true }))
                    }
                    className="aspect-[4/3] h-full w-full object-cover transition duration-500"
                  />
                  <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/35 to-transparent p-3">
                    <p className="text-[12px] font-semibold text-white">{activeStudio.label}</p>
                    <p className="mt-0.5 text-[11px] text-white/75">
                      {activeStudio.cameraLabel} · {activeStudio.backdropLabel}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
