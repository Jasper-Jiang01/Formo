import { EXPLORATION_CARD_WIDTH } from "@core/canvasGroups.ts";
import {
  ArrowRight,
  Camera,
  Check,
  Layers,
  Lock,
  Palette,
  Dna,
  RotateCw,
  Sun,
  Upload,
} from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { buildLocalDecomposition } from "@core/designDeconstruct.ts";
import { analyzeImageSource } from "@core/imageAnalyzer.ts";
import { trackEvent } from "@core/telemetry.ts";
import type { CanvasEdge, CanvasNode, DesignDecomposition } from "@core/types.ts";

export type HeroTabId = "deconstruct" | "studio";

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
    id: "bloom",
    label: "高山花卉展览",
    src: "/website/bloom.jpg",
    name: "Bloom 高山花卉主视觉",
    ratio: "3:4",
    colors: ["#102859", "#24478F", "#FF692D", "#FFD492", "#FFF5E2"],
    lockColor: "#FF692D",
    paletteName: "高山蓝橙",
    layouts: ["大图沉浸"],
    moodTags: ["冷暖撞色", "编辑感构图", "高定纸感"],
    subjectLabel: "橙红罂粟花主体",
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
  {
    id: "moon",
    label: "天文展览海报",
    src: "/moon-preview.jpg",
    name: "月球漫游主视觉",
    ratio: "3:4",
    colors: ["#141735", "#303973", "#6567CB", "#ACA1FF", "#E4DFFF"],
    lockColor: "#ACA1FF",
    paletteName: "月夜摄影",
    layouts: ["大图沉浸"],
    moodTags: ["中心构图", "冷调逆光", "银盐颗粒"],
    subjectLabel: "月球环形山主体",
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

export function HeroPlayground({ creating = false, onCreateFromGraph }: HeroPlaygroundProps) {
  const [activeTab, setActiveTab] = useState<HeroTabId>("deconstruct");

  // --- Tab 1: Deconstruct state ---
  const [expanded, setExpanded] = useState(false);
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
        analyzedSize: [analyzed.width, analyzed.height],
        analyzedFocus: analyzed.focus,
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

  // --- Tab 2: Studio state ---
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
        tags: [...activeDecomp.texture.moodTags, activeDecomp.typography.style].filter(Boolean),
        note: [activeDecomp.layout.summary, activeDecomp.texture.lighting].filter(Boolean).join(" · "),
      },
      {
        id: 4,
        kind: "brief",
        x: 410,
        y: 660,
        width: 280,
        status: "ready",
        text: `基于「${activeDecompName}」的拆解基因（${activeDecomp.palette.name}、${activeDecomp.layout.skeleton}${activeDecomp.texture.lighting ? `、${activeDecomp.texture.lighting}` : ""}）延展新设计方案`,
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
        width: EXPLORATION_CARD_WIDTH,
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
        width: EXPLORATION_CARD_WIDTH,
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
    <section className="mb-9 @container">
      <div role="tablist" aria-label="核心能力演示" className="flex gap-1 sm:gap-3 mb-5">
        {TABS.map(({ id, title, icon: Icon, subtitle }) => (
          <button
            key={id}
            role="tab"
            type="button"
            aria-selected={activeTab === id}
            title={subtitle}
            onClick={() => {
              setActiveTab(id);
              trackEvent("demo_interact", { meta: { switchTab: id } });
            }}
            className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-[10px] text-xs text-ink-2 transition hover:bg-fill-hover aria-selected:bg-surface-2 aria-selected:text-ink sm:max-w-[174px] sm:text-sm"
          >
            <Icon size={16} className="hidden sm:block" />
            {title}
          </button>
        ))}
      </div>
      {activeTab === "deconstruct" && (
        <>
          <div className="studio-hero">
            <img alt={activeDecompName} src={activeDecompSrc} className="studio-hero-art" />
            <div className="relative z-10 flex flex-col items-start">
              <span className="text-[13px] font-medium text-[#c1b9fa]">01　/　DESIGN DNA</span>
              <h2 className="mt-5 text-[clamp(22px,2.82cqw,42px)] font-medium tracking-tight">
                从一张图，读懂它的设计
              </h2>
              <p className="mt-4 text-sm text-white/85 @5xl:text-lg">
                提取配色、构图与光影，带到画布里重新组合。
              </p>
              <div className="flex flex-wrap gap-3 pt-9 @4xl:mt-auto">
                <button
                  type="button"
                  className="studio-action studio-primary"
                  disabled={creating || analyzing}
                  onClick={() => void launchDeconstructCanvas()}
                >
                  <ArrowRight size={16} />
                  带这组基因进画布
                </button>
                <button
                  type="button"
                  className="studio-action"
                  disabled={analyzing}
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Upload size={16} />
                  {analyzing ? "正在拆解…" : "上传图片"}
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
            </div>
            <button
              type="button"
              className="studio-analysis"
              aria-expanded={expanded}
              aria-controls="design-details"
              title="切换示例或查看配色、排版与光影"
              onClick={() => setExpanded(!expanded)}
            >
              <span className="flex items-center gap-2.5 text-sm">
                <Dna size={18} className="text-[#c5baff]" />
                <span className="truncate mr-auto">{activeDecomp.palette.name}</span>
                <Check size={14} className="text-jade" />
                <span className="text-xs text-ink-2 whitespace-nowrap">
                  {expanded ? "收起详情" : "已拆解"}
                </span>
              </span>
              <span className="my-4 flex h-10 overflow-hidden rounded-lg">
                {activeDecomp.palette.colors.slice(0, 5).map((color, i) => (
                  <span key={i} className="flex-1" style={{ backgroundColor: color }} />
                ))}
              </span>
              <span className="block truncate text-[13px] text-ink-2">
                {customImage ? activeDecompName : currentSample.moodTags.join("　·　")}
              </span>
            </button>
          </div>
          {uploadError && (
            <p role="alert" className="mt-3 text-sm text-rose-400">
              {uploadError}
            </p>
          )}
          <div
            id="design-details"
            hidden={!expanded}
            className="mt-4 grid gap-6 rounded-2xl bg-surface p-6 @5xl:grid-cols-[1fr_2fr]"
          >
            <div>
              <h3 className="mb-4 text-sm">切换参考图</h3>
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
                                isLock ? "border-white/70 ring-1 ring-accent" : "border-white/15"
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
                        构图：{activeDecomp.layout.summary || "未识别"}
                      </p>
                      <p className="mt-0.5 truncate text-[11px] text-muted">
                        字体：{activeDecomp.typography.style || "未识别"}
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
                        光影：{activeDecomp.texture.lighting || "未识别"}
                      </span>
                      <span className="rounded-md border border-line bg-well px-2 py-0.5 text-[10.5px] text-ink-2">
                        材质：{activeDecomp.texture.material || "未识别"}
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
          </div>
        </>
      )}
      {activeTab !== "deconstruct" && (
        <div
          className="studio-scenario grid gap-6 @3xl:grid-cols-[minmax(305px,37%)_1fr] items-center"
          data-scene={activeTab}
        >
          {/* ================= TAB 2: PRODUCT STUDIO ================= */}
          {activeTab === "studio" && (
            <>
              <div className="space-y-4">
                <div>
                  <span className="text-[13px] text-[#fed6ac]">02　/　STUDIO</span>
                  <h2 className="my-3 text-[clamp(23px,2.82cqw,42px)] tracking-tight">
                    先定机位，再选光线
                  </h2>
                  <p className="text-sm text-white/80">锁定白模视角，探索不同布光下的产品质感。</p>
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

                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {STUDIO_PRESETS.map((preset, idx) => {
                      const active = studioIdx === idx;
                      return (
                        <button
                          key={preset.id}
                          aria-pressed={active}
                          aria-label={preset.label}
                          title={preset.label}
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
                            <Sun
                              size={13}
                              className={active ? "text-accent-bright" : "text-muted"}
                            />
                            {preset.label.split(" · ")[1]}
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
                    className="studio-action studio-primary"
                  >
                    用这套机位布光开棚拍
                    <ArrowRight size={15} />
                  </button>
                </div>
              </div>

              {/* Right Showcase Stage: Rotating White Model + Commercial Studio Shot */}
              <div className="min-w-0">
                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-[4fr_5fr] sm:items-stretch sm:gap-6">
                  <div className="flex flex-col justify-between gap-2.5">
                    <div className="relative flex-1 overflow-hidden rounded-xl border border-white/12 bg-[#141413]">
                      <img
                        src="/demos/clay-white-model.jpg"
                        alt="3D 白模结构参考"
                        style={{
                          transform: `perspective(640px) rotateY(${Math.round(manualAngle * 0.45)}deg) rotateX(${Math.round(-activeStudio.pitchDeg * 0.2)}deg) scale(1.04)`,
                        }}
                        className="aspect-[4/3] h-full w-full object-cover transition-transform duration-300"
                      />
                      <span className="absolute top-2 left-2 rounded-md bg-black/65 px-1.5 py-0.5 text-[10px] font-medium text-white/90 backdrop-blur-sm">
                        白模原图 · 机位锁定
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-3 text-xs">
                      <div className="flex items-center justify-between text-ink-2">
                        <span className="truncate font-medium text-ink">
                          {activeStudio.cameraLabel.split("·")[0]}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-ink-2">
                        <span className="truncate font-medium text-ink">
                          {activeStudio.lightingLabel.split("·")[0]}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-ink-2">
                        <span className="font-medium text-emerald-300">结构锁定</span>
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
                      className="aspect-[4/3] h-full w-full object-cover transition duration-500 sm:absolute sm:inset-0"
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
      )}
    </section>
  );
}
