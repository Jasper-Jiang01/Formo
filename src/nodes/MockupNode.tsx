import {
  Download,
  Grid2x2,
  Loader2,
  Maximize2,
  Minimize2,
  Sparkles,
  Square,
  Sun,
} from "lucide-react";
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { registerMockupPreview } from "@/store/mockupPreview.ts";
import { confirmAction } from "@/components/ui/ConfirmDialog.tsx";
import { loadModelClient } from "@/store/loadModelClient.ts";
import {
  buildMockupAiPrompt,
  createDefaultMockupState,
  downloadMockupDataUrl,
  getMockupScene,
  loadMockupSourceImage,
  loadTotePlate,
  MOCKUP_LIGHTING_PRESETS,
  MOCKUP_SCENES,
  mockupEditQuality,
  quoteMockupEdit,
  renderMockupCanvas,
  resolveMockupInput,
  type MockupFitMode,
  type MockupLightingId,
  type MockupSceneId,
  type MockupState,
} from "@core/mockupEngine.ts";
import { ShapeFlipLoader } from "@/components/ui/ShapeFlipLoader.tsx";
import { NodeFrame } from "@/nodes/NodeFrame.tsx";
import type { AlteraNodeProps } from "@/nodes/types.ts";
import { reportCreditShortfall } from "@core/platform.ts";
import { openCreditPacks, useCanvasStore } from "@/store/canvasStore.ts";
import { artworkStamp } from "@core/seriesEngine.ts";
import { fingerprintParts, fnv1aHash } from "@core/inputSignature.ts";
import { collectUpstreamNodes } from "@/store/graphHelpers.ts";

export const MockupNode = memo(function MockupNode({ data, selected }: AlteraNodeProps) {
  const { node } = data;
  const nodes = useCanvasStore((s) => s.nodes);
  const edges = useCanvasStore((s) => s.edges);
  const aiEditUnits = useCanvasStore(({ service, quality }) => {
    const tier = service && mockupEditQuality(service, quality);
    return tier ? service.catalog[tier].edit?.units : undefined;
  });
  const updateNode = useCanvasStore((s) => s.updateNode);
  const showToast = useCanvasStore((s) => s.showToast);

  const fallbackRef = useRef<MockupState | null>(null);
  if (!fallbackRef.current) fallbackRef.current = createDefaultMockupState("lightbox");
  const mockup: MockupState = node.mockup ?? fallbackRef.current;

  const needsTote = mockup.sceneId === "tote_bag" || mockup.viewMode === "grid";
  const [loaded, setLoaded] = useState<{
    stamp: string;
    image: HTMLImageElement;
    plate?: HTMLImageElement;
  } | null>(null);
  const [previewMap, setPreviewMap] = useState<Partial<Record<MockupSceneId, string>>>({});
  const [checking, setChecking] = useState(false);
  const [refining, setRefining] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!refining) {
      setElapsedSec(0);
      return;
    }
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - startedAt) / 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [refining]);

  const handleCancelRefine = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setRefining(false);
  };

  const input = useMemo(() => {
    const [source] = collectUpstreamNodes(nodes, edges, node.id);
    if (source) return resolveMockupInput(source, node.upstreamDirectionLabel);
    if (edges.some((edge) => edge.to === node.id)) return { message: "上游已暂停，请先启用上游节点" };
    return undefined;
  }, [edges, node.id, node.upstreamDirectionLabel, nodes]);

  const upstreamVisual = input?.visual;
  const sourceLabel = upstreamVisual?.retained
    ? [upstreamVisual.label, "上游待更新 · 旧稿"].filter(Boolean).join(" · ")
    : upstreamVisual?.label;
  const sourceImage = upstreamVisual?.image;
  const sourceArtwork = upstreamVisual?.artwork;
  const sourceStamp = useMemo(() => fingerprintParts([upstreamVisual?.sourceId,
    sourceArtwork ? artworkStamp(sourceArtwork) : fnv1aHash(sourceImage ?? "")]),
    [upstreamVisual?.sourceId, sourceArtwork, sourceImage]);
  const sourceImg = loaded?.stamp === sourceStamp && (!needsTote || loaded.plate) ? loaded.image : null;
  const sceneStamp = (scene: MockupSceneId) => fingerprintParts([
    sourceStamp, scene, mockup.fitMode, mockup.lighting,
  ]);
  const validRefinement = (scene: MockupSceneId) =>
    sourceImg && mockup.refinedStamps?.[scene] === sceneStamp(scene) ? mockup.refinedImages?.[scene] : undefined;
  useEffect(() => {
    let cancelled = false;
    setLoaded(null);
    setErrorMsg(null);
    if (!sourceImage && !sourceArtwork) {
      setPreviewMap({});
      return;
    }
    void Promise.all([
      loadMockupSourceImage({ image: sourceImage, artwork: sourceArtwork }),
      needsTote ? loadTotePlate() : undefined,
    ])
      .then(([img, plate]) => {
        if (!cancelled) {
          setLoaded(img ? { stamp: sourceStamp, image: img, plate } : null);
          setErrorMsg(null);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setLoaded(null);
          setErrorMsg(err instanceof Error ? err.message : "上游画面加载失败");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [sourceImage, sourceArtwork, sourceStamp, needsTote]);

  // Render instant client-side previews (single scene immediately, or all 6 in grid mode)
  useEffect(() => {
    // A new preview invalidates both the pending quote and any in-flight edit.
    abortRef.current?.abort();
    abortRef.current = null;
    setChecking(false);
    setRefining(false);
    if (node.disabled) return;
    if (!sourceImg) {
      setPreviewMap({});
      return;
    }
    if (mockup.viewMode === "grid") {
      const next: Partial<Record<MockupSceneId, string>> = {};
      for (const scene of MOCKUP_SCENES) {
        const canvas = renderMockupCanvas(sourceImg, {
          totePlate: loaded?.plate,
          sceneId: scene.id,
          fitMode: mockup.fitMode,
          lighting: mockup.lighting,
          width: 480,
          height: 360,
        });
        next[scene.id] = canvas.toDataURL("image/jpeg", 0.88);
      }
      setPreviewMap(next);
    } else {
      const canvas = renderMockupCanvas(sourceImg, {
        totePlate: loaded?.plate,
        sceneId: mockup.sceneId,
        fitMode: mockup.fitMode,
        lighting: mockup.lighting,
        width: 840,
        height: 630,
      });
      const url = canvas.toDataURL("image/jpeg", 0.92);
      setPreviewMap((prev) => ({ ...prev, [mockup.sceneId]: url }));
    }
  }, [sourceImg, loaded?.plate, mockup.sceneId, mockup.fitMode, mockup.lighting, mockup.viewMode, node.disabled]);

  useEffect(() => {
    return () => abortRef.current?.abort();
  }, []);

  const patchMockup = (patch: Partial<MockupState>) => {
    updateNode(node.id, {
      mockup: { ...mockup, ...patch },
      status: "ready",
    });
  };

  const activeScene = getMockupScene(mockup.sceneId);
  const refinedUrl = validRefinement(mockup.sceneId);
  const showingRefined = Boolean(refinedUrl && mockup.preferRefined !== false);
  const displayUrl = sourceImg ? (showingRefined ? refinedUrl : previewMap[mockup.sceneId]) : undefined;

  const handleAiRefine = async () => {
    if (!sourceImg || node.disabled || abortRef.current) return;
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setChecking(true);
    setErrorMsg(null);

    try {
      // Refresh the price and session without changing the saved workspace mode.
      await useCanvasStore.getState().refreshPlatform();
      if (ctrl.signal.aborted) return;
      const { service, serviceError, quality } = useCanvasStore.getState();
      if (!service) throw new Error(serviceError || "暂时无法读取平台报价，请稍后重试");
      const { cost, offer, quality: tier } = quoteMockupEdit(service, quality);
      const accepted = await confirmAction({
        title: `AI 实景 · ${activeScene.label}`,
        description: upstreamVisual?.retained
          ? "使用上游保留稿的当前样机，生成 1 张精修图"
          : "发送当前样机，生成 1 张精修图",
        credits: {
          cost,
          available: service.usage.available,
          onRecharge: openCreditPacks,
          preview: previewMap[mockup.sceneId],
          model: offer.provider + " / " + offer.model,
        },
      });
      if (!accepted || ctrl.signal.aborted) return;

      const client = await loadModelClient();
      if (ctrl.signal.aborted) return;
      const current = useCanvasStore.getState();
      if (!current.service) throw new Error(current.serviceError || "平台连接中断，请重试");
      const latest = quoteMockupEdit(current.service, current.quality);
      if (latest.shortfall)
        return reportCreditShortfall("AI 实景", latest.cost, current.service.usage.available);
      if (
        latest.quality !== tier ||
        latest.cost !== cost ||
        latest.offer.model !== offer.model ||
        latest.offer.provider !== offer.provider ||
        latest.offer.version !== offer.version
      )
        throw new Error("模型或积分报价已变化，请重新确认");

      setChecking(false);
      setRefining(true);
      const baseCanvas = renderMockupCanvas(sourceImg, {
        totePlate: loaded?.plate,
        sceneId: mockup.sceneId,
        fitMode: mockup.fitMode,
        lighting: mockup.lighting,
        width: 1024,
        height: 768,
      });
      const baseDataUrl = baseCanvas.toDataURL("image/jpeg", 0.92);
      const prompt = buildMockupAiPrompt(mockup.sceneId, mockup.lighting);

      const result = await client.generateImageWithAi(
        prompt,
        latest.config,
        baseDataUrl,
        ctrl.signal,
        {
          requireSource: true,
          intent: "photo_edit",
        },
      );

      if (ctrl.signal.aborted) return;

      if (!result.data || result.error) throw new Error(result.error || "AI 实景精修未返回图片");

      patchMockup({
        refinedStamps: { ...mockup.refinedStamps, [mockup.sceneId]: sceneStamp(mockup.sceneId) },
        refinedImages: {
          ...(mockup.refinedImages ?? {}),
          [mockup.sceneId]: result.data,
        },
        preferRefined: true,
      });
      showToast(`已完成「${activeScene.label}」AI 实景精修`);
    } catch (err) {
      if (ctrl.signal.aborted) return;
      const msg = err instanceof Error ? err.message : "AI 实景精修出错";
      setErrorMsg(msg);
      showToast(msg);
    } finally {
      if (abortRef.current === ctrl) {
        abortRef.current = null;
        setChecking(false);
        setRefining(false);
      }
    }
  };

  const handleExport = async () => {
    if (!sourceImg) {
      showToast("请先连接上游画面");
      return;
    }
    setExporting(true);
    try {
      if (mockup.viewMode === "grid") {
        for (let i = 0; i < MOCKUP_SCENES.length; i++) {
          const s = MOCKUP_SCENES[i]!;
          const refined = validRefinement(s.id);
          const url =
            refined && mockup.preferRefined !== false
              ? refined
              : renderMockupCanvas(sourceImg, {
                  totePlate: loaded?.plate,
                  sceneId: s.id,
                  fitMode: mockup.fitMode,
                  lighting: mockup.lighting,
                  width: 1440,
                  height: 1080,
                }).toDataURL("image/png");
          downloadMockupDataUrl(url, `mockup-${s.id}.png`);
          if (i < MOCKUP_SCENES.length - 1) {
            await new Promise((r) => setTimeout(r, 120));
          }
        }
        showToast("已导出全套 6 张实景样机提案图");
      } else {
        const url =
          showingRefined && refinedUrl
            ? refinedUrl
            : renderMockupCanvas(sourceImg, {
                totePlate: loaded?.plate,
                sceneId: mockup.sceneId,
                fitMode: mockup.fitMode,
                lighting: mockup.lighting,
                width: 1600,
                height: 1200,
              }).toDataURL("image/png");
        downloadMockupDataUrl(url, `mockup-${mockup.sceneId}.png`);
        showToast(`已导出「${activeScene.label}」高清 PNG`);
      }
    } finally {
      setExporting(false);
    }
  };

  const actions = useRef({ handleExport, handleAiRefine, handleCancelRefine });
  useLayoutEffect(() => {
    actions.current = { handleExport, handleAiRefine, handleCancelRefine };
  });
  const previewError = errorMsg || input?.message || (!input ? "未连接画稿" : undefined);
  useLayoutEffect(() => registerMockupPreview(node.id, {
    url: displayUrl,
    error: previewError,
    busy: checking || refining || exporting,
    refining,
    exportImage: () => void actions.current.handleExport(),
    refine: () => void actions.current.handleAiRefine(),
    stop: () => actions.current.handleCancelRefine(),
  }), [node.id, displayUrl, previewError, checking, refining, exporting]);

  return (
    <NodeFrame node={node} selected={Boolean(selected)} subtitle={sourceLabel} disableEditDialog hideQuickExtend>
      <div className="flex flex-col gap-2.5 px-3 pb-3 pt-0.5">
        {/* Main Stage */}
        <div className="relative aspect-[4/3] w-full overflow-hidden rounded-[18px] border border-node-border/70 bg-node-dock">
          {!upstreamVisual ? (
            <div className="flex h-full w-full flex-col items-center justify-center gap-2 px-6 text-center">
              <div className="grid size-10 place-items-center rounded-xl border border-line bg-surface-2 text-muted">
                <Square className="h-4 w-4" />
              </div>
              <div className="text-xs font-medium text-ink-2">
                {input?.message ?? "等待上游画稿连入"}
              </div>
              {!input && (
                <div className="text-[11px] leading-relaxed text-muted">
                  连入有效画稿即可预览
                </div>
              )}
            </div>
          ) : mockup.viewMode === "grid" ? (
            <div className="grid h-full w-full grid-cols-3 grid-rows-2 gap-1.5 bg-canvas/80 p-1.5">
              {MOCKUP_SCENES.map((scene) => {
                const isRefined = Boolean(
                  validRefinement(scene.id) && mockup.preferRefined !== false,
                );
                const thumb = sourceImg ? (isRefined ? validRefinement(scene.id) : previewMap[scene.id]) : undefined;
                return (
                  <button
                    key={scene.id}
                    type="button"
                    onClick={() => patchMockup({ sceneId: scene.id, viewMode: "single" })}
                    className={`nodrag nopan group relative overflow-hidden rounded-lg border transition ${
                      mockup.sceneId === scene.id
                        ? "border-primary/70 ring-1 ring-primary/30"
                        : "border-line hover:border-line-strong"
                    }`}
                  >
                    {thumb ? (
                      <img
                        src={thumb}
                        alt={scene.label}
                        className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]"
                        draggable={false}
                      />
                    ) : (
                      <div className="h-full w-full animate-pulse bg-surface-2" />
                    )}
                    <span className="pointer-events-none absolute bottom-1 left-1 rounded bg-black/70 px-1.5 py-0.5 text-[9.5px] font-medium text-white/90 backdrop-blur-sm">
                      {scene.short}
                      {isRefined ? " · AI" : ""}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : (
            <>
              {displayUrl ? (
                <img
                  src={displayUrl}
                  alt={activeScene.label}
                  className="h-full w-full object-cover"
                  draggable={false}
                />
              ) : (
                <div className="grid h-full w-full place-items-center bg-surface-2">
                  <Loader2 className="h-5 w-5 animate-spin text-muted" />
                </div>
              )}

              {/* Refining overlay — matches GenerateNode's ShapeFlipLoader + running shimmer + progress bar */}
              {refining && (
                <div className="altera-node-running absolute inset-0 z-10 flex flex-col justify-between bg-surface/92 p-3.5 backdrop-blur-md">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex min-w-0 items-center gap-1.5 text-[12.5px] font-medium text-ink">
                      <Sparkles className="h-3.5 w-3.5 shrink-0 animate-pulse text-ink" />
                      <span className="truncate">正在融合「{activeScene.label}」</span>
                      {elapsedSec > 0 && (
                        <span className="shrink-0 font-mono text-[11px] font-normal tabular-nums text-muted">
                          {elapsedSec}s
                        </span>
                      )}
                    </span>
                    <button
                      type="button"
                      onClick={handleCancelRefine}
                      className="nodrag nopan inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border border-line bg-well px-2.5 text-[11px] text-ink-2 transition hover:border-line-strong hover:text-ink"
                    >
                      <Square className="h-2.5 w-2.5" />
                      停止
                    </button>
                  </div>

                  <div className="flex flex-1 flex-col items-center justify-center gap-3 text-muted">
                    <ShapeFlipLoader variant={0} size="md" />
                    <span className="relative z-10 text-[12px] text-ink-2">
                      正在生成 AI 实景光影…
                    </span>
                  </div>

                  <div className="h-1 w-full overflow-hidden rounded-full bg-well">
                    <div className="altera-progress-indeterminate h-full w-2/5 rounded-full bg-primary" />
                  </div>
                </div>
              )}

              {/* Top-left version switch when AI refined result exists */}
              {refinedUrl && !refining && (
                <div className="nodrag nopan absolute top-2 left-2 flex items-center gap-0.5 rounded-lg border border-white/15 bg-black/65 p-0.5 text-[10px] backdrop-blur-md">
                  <button
                    type="button"
                    onClick={() => patchMockup({ preferRefined: false })}
                    className={`rounded-md px-2 py-0.5 font-medium transition ${
                      !showingRefined ? "bg-white text-black" : "text-white/80 hover:text-white"
                    }`}
                  >
                    实时贴图
                  </button>
                  <button
                    type="button"
                    onClick={() => patchMockup({ preferRefined: true })}
                    className={`rounded-md px-2 py-0.5 font-medium transition ${
                      showingRefined ? "bg-white text-black" : "text-white/80 hover:text-white"
                    }`}
                  >
                    AI 实景
                  </button>
                </div>
              )}
            </>
          )}

          {/* Top-right single / 6-scene proposal overview toggle */}
          {upstreamVisual && (
            <button
              type="button"
              onClick={() =>
                patchMockup({ viewMode: mockup.viewMode === "grid" ? "single" : "grid" })
              }
              title={mockup.viewMode === "grid" ? "切换单景大图" : "查看 6 场景提案全览"}
              className="nodrag nopan absolute top-2 right-2 inline-flex h-7 items-center gap-1 rounded-lg border border-white/15 bg-black/65 px-2 text-[10.5px] font-medium text-white/90 backdrop-blur-md transition hover:bg-black/80"
            >
              <Grid2x2 className="h-3 w-3" />
              {mockup.viewMode === "grid" ? "返回单景" : "6 场景全览"}
            </button>
          )}
        </div>

        {/* Error banner (transparent error reporting, never silently swallowed) */}
        {errorMsg && (
          <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-2.5 py-1.5 text-[11px] text-red-300">
            {errorMsg}
          </div>
        )}

        {/* Scene selector pills */}
        <div className="nodrag nopan grid grid-cols-6 gap-1">
          {MOCKUP_SCENES.map((scene) => {
            const active = mockup.sceneId === scene.id && mockup.viewMode === "single";
            return (
              <button
                key={scene.id}
                type="button"
                onClick={() => patchMockup({ sceneId: scene.id, viewMode: "single" })}
                className={`truncate rounded-[12px] px-1.5 py-1.5 text-[11px] font-medium transition ${
                  active
                    ? "bg-primary font-semibold text-primary-foreground"
                    : "bg-node-chip text-node-ink-2 hover:bg-node-chip-hover hover:text-node-ink"
                }`}
              >
                {scene.short}
              </button>
            );
          })}
        </div>

        {/* 墨岩 Recessed Control Bar: Fit + Lighting + Export + AI Refine */}
        <div className="nodrag nopan flex items-center justify-between gap-2 rounded-[16px] bg-node-dock p-1.5">
          <div className="flex items-center gap-1.5">
            {/* Fit mode toggle */}
            <button
              type="button"
              onClick={() =>
                patchMockup({
                  fitMode: (mockup.fitMode === "cover" ? "contain" : "cover") as MockupFitMode,
                })
              }
              title={
                mockup.fitMode === "cover"
                  ? "当前：铺满裁切（点击切换适配）"
                  : "当前：完整适配（点击切换铺满）"
              }
              className="inline-flex h-8 items-center gap-1 rounded-[12px] bg-node-btn px-2.5 text-[11px] text-node-ink-2 transition hover:bg-node-btn-hover hover:text-node-ink"
            >
              {mockup.fitMode === "cover" ? (
                <Maximize2 className="h-3 w-3" />
              ) : (
                <Minimize2 className="h-3 w-3" />
              )}
              {mockup.fitMode === "cover" ? "铺满" : "适配"}
            </button>

            {/* Lighting preset cycle */}
            <button
              type="button"
              onClick={() => {
                const idx = MOCKUP_LIGHTING_PRESETS.findIndex((p) => p.id === mockup.lighting);
                const next = MOCKUP_LIGHTING_PRESETS[(idx + 1) % MOCKUP_LIGHTING_PRESETS.length]!;
                patchMockup({ lighting: next.id as MockupLightingId });
              }}
              title="切换环境光影"
              className="inline-flex h-8 items-center gap-1 rounded-[12px] bg-node-btn px-2.5 text-[11px] text-node-ink-2 transition hover:bg-node-btn-hover hover:text-node-ink"
            >
              <Sun className="h-3 w-3" />
              {MOCKUP_LIGHTING_PRESETS.find((p) => p.id === mockup.lighting)?.label ?? "自然柔光"}
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            {/* Export PNG */}
            <button
              type="button"
              disabled={!sourceImg || node.disabled || exporting}
              onClick={() => void handleExport()}
              className="inline-flex h-8 items-center gap-1 rounded-[12px] bg-node-btn px-2.5 text-[11px] font-medium text-node-ink transition hover:bg-node-btn-hover disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5" />
              {mockup.viewMode === "grid" ? "导出全套" : "导出"}
            </button>

            {/* Optional AI photorealistic refinement */}
            {mockup.viewMode === "single" && (
              <button
                type="button"
                disabled={!sourceImg || node.disabled || checking || refining}
                onClick={() => void handleAiRefine()}
                title="使用平台默认模型精修当前样机，发送前确认积分"
                className="inline-flex h-8 items-center gap-1 rounded-[12px] bg-primary px-3 text-[11px] font-semibold text-primary-foreground transition hover:opacity-90 disabled:opacity-40"
              >
                {checking || refining ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                AI 实景
                {aiEditUnits !== undefined ? (
                  <span className="ml-0.5 opacity-75">· {aiEditUnits}积分</span>
                ) : null}
              </button>
            )}
          </div>
        </div>
      </div>
    </NodeFrame>
  );
});
