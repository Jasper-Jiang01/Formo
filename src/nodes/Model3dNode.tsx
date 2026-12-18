import {
  Box,
  Check,
  ChevronDown,
  Download,
  Grid2x2,
  Loader2,
  Lock,
  Orbit,
  RotateCcw,
  Sparkles,
  Sun,
  Upload,
} from "lucide-react";
import { memo, useEffect, useRef, useState } from "react";
import {
  createDefaultModel3dState,
  MODEL3D_LIGHTING_PRESETS,
  MODEL3D_PRESETS,
  type Model3dBackdropId,
  type Model3dLightingId,
  type Model3dPresetId,
  type Model3dState,
} from "@core/model3d.ts";
import type { Model3dSheetResult, Model3dViewportHandle } from "@core/model3dRenderer.ts";
import { NodeFrame } from "@/nodes/NodeFrame.tsx";
import type { AlteraNodeProps } from "@/nodes/types.ts";
import { useCanvasStore } from "@/store/canvasStore.ts";

export const Model3dNode = memo(function Model3dNode({ data, selected }: AlteraNodeProps) {
  const { node } = data;
  const updateNode = useCanvasStore((s) => s.updateNode);
  const addNodeConnected = useCanvasStore((s) => s.addNodeConnected);
  const showToast = useCanvasStore((s) => s.showToast);

  const fallbackStateRef = useRef<Model3dState | null>(null);
  if (!fallbackStateRef.current) fallbackStateRef.current = createDefaultModel3dState("bottle");
  const modelState: Model3dState = node.model3d ?? fallbackStateRef.current;
  const [editing3d, setEditing3d] = useState(false);
  const [loading3d, setLoading3d] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [uploadedFile, setUploadedFile] = useState<File | undefined>(undefined);
  const [sheetResult, setSheetResult] = useState<Model3dSheetResult | null>(null);
  const viewportHostRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<Model3dViewportHandle | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const hasNodeImage = Boolean(node.image);

  // Auto-generate initial clay snapshot once for newly created 3D nodes (reuses shared offscreen WebGLRenderer)
  useEffect(() => {
    if (hasNodeImage) return;
    let unmounted = false;
    setLoading3d(true);
    void import("@core/model3dRenderer.ts")
      .then((m) => (unmounted ? undefined : m.renderModel3dSnapshot(modelState)))
      .then((snap) => {
        if (!unmounted && snap) {
          setLoading3d(false);
          useCanvasStore.getState().updateNode(node.id, { image: snap, role: "作为主图" });
        }
      })
      .catch(() => {
        if (!unmounted) showToast("无法渲染白模，请检查浏览器的 WebGL 支持");
      })
      .finally(() => {
        if (!unmounted) setLoading3d(false);
      });
    return () => {
      unmounted = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [node.id, hasNodeImage]);

  // Mount interactive Three.js viewport ONLY while user is adjusting camera/lighting
  useEffect(() => {
    if (!editing3d || !viewportHostRef.current) return;
    let cancelled = false;
    setLoading3d(true);
    void import("@core/model3dRenderer.ts")
      .then((m) => m.mountModel3dViewport(viewportHostRef.current!, modelState, uploadedFile))
      .then((handle) => {
        if (cancelled) {
          handle.dispose();
          return;
        }
        handleRef.current = handle;
      })
      .catch((err) => {
        if (!cancelled) {
          showToast(err instanceof Error ? err.message : "3D 视口初始化失败");
          setEditing3d(false);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading3d(false);
      });

    return () => {
      cancelled = true;
      handleRef.current?.dispose();
      handleRef.current = null;
    };
    // Intentionally only remount when toggling interactive mode or loading a new file
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing3d, uploadedFile]);

  const commitSnapshotFromViewport = (nextPatch?: Partial<Model3dState>, nextName?: string) => {
    const h = handleRef.current;
    if (!h) {
      setEditing3d(false);
      return;
    }
    const cam = h.getCameraState();
    const snap = h.captureSnapshot(640);
    const nextState: Model3dState = {
      ...modelState,
      ...cam,
      ...nextPatch,
    };
    updateNode(
      node.id,
      {
        image: snap,
        role: "作为主图",
        ...(nextName ? { name: nextName } : {}),
        model3d: nextState,
      },
      "已锁定 3D 白模机位与布光",
    );
    setEditing3d(false);
  };

  const handleSelectPreset = async (presetId: Model3dPresetId) => {
    const presetMeta = MODEL3D_PRESETS.find((p) => p.id === presetId);
    const nextState: Model3dState = {
      ...modelState,
      source: "preset",
      presetId,
      fileName: undefined,
    };
    setUploadedFile(undefined);
    setSheetResult(null);
    setPickerOpen(false);

    if (editing3d && handleRef.current) {
      handleRef.current.setPreset(presetId);
      updateNode(node.id, {
        name: presetMeta?.label ?? "3D 白模",
        model3d: nextState,
      });
      return;
    }

    setLoading3d(true);
    try {
      const { renderModel3dSnapshot } = await import("@core/model3dRenderer.ts");
      const snap = await renderModel3dSnapshot(nextState);
      updateNode(
        node.id,
        {
          name: presetMeta?.label ?? "3D 白模",
          image: snap,
          role: "作为主图",
          model3d: nextState,
        },
        `已切换白模为「${presetMeta?.label ?? presetId}」`,
      );
    } catch {
      showToast("切换白模失败，请重试");
    } finally {
      setLoading3d(false);
    }
  };

  const handleUploadFile = async (file: File | undefined) => {
    if (!file) return;
    const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
    if (!["glb", "gltf", "obj"].includes(ext)) {
      showToast("目前支持导入 .glb、.gltf 或 .obj 格式的 3D 白模");
      return;
    }
    setUploadedFile(file);
    setSheetResult(null);
    setPickerOpen(false);
    const nextState: Model3dState = {
      ...modelState,
      source: "upload",
      fileName: file.name,
    };
    if (editing3d && handleRef.current) {
      setLoading3d(true);
      try {
        await handleRef.current.loadFile(file);
        const snap = handleRef.current.captureSnapshot(640);
        updateNode(
          node.id,
          { name: file.name, image: snap, role: "作为主图", model3d: nextState },
          `已导入 3D 白模「${file.name}」`,
        );
      } catch (err) {
        showToast(err instanceof Error ? err.message : "3D 模型解析失败");
      } finally {
        setLoading3d(false);
      }
      return;
    }

    setLoading3d(true);
    try {
      const { renderModel3dSnapshot } = await import("@core/model3dRenderer.ts");
      const snap = await renderModel3dSnapshot(nextState, file);
      updateNode(
        node.id,
        { name: file.name, image: snap, role: "作为主图", model3d: nextState },
        `已导入 3D 白模「${file.name}」，可点击调整视角`,
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : "3D 模型解析失败");
    } finally {
      setLoading3d(false);
    }
  };

  const activeModelLabel =
    modelState.source === "upload" && modelState.fileName
      ? modelState.fileName
      : (MODEL3D_PRESETS.find((p) => p.id === modelState.presetId)?.label ?? "护肤滴管瓶");

  const handleChangeLighting = async (lighting: Model3dLightingId) => {
    setSheetResult(null);
    const nextState: Model3dState = { ...modelState, lighting };
    if (editing3d && handleRef.current) {
      handleRef.current.setLighting(lighting);
      updateNode(node.id, { model3d: nextState });
      return;
    }
    setLoading3d(true);
    try {
      const { renderModel3dSnapshot } = await import("@core/model3dRenderer.ts");
      const snap = await renderModel3dSnapshot(nextState, uploadedFile);
      updateNode(node.id, { image: snap, model3d: nextState });
    } catch {
      showToast("白模预览更新失败，请重试");
    } finally {
      setLoading3d(false);
    }
  };

  const handleToggleBackdrop = async () => {
    setSheetResult(null);
    const backdrop: Model3dBackdropId = modelState.backdrop === "dark" ? "light" : "dark";
    const nextState: Model3dState = { ...modelState, backdrop };
    if (editing3d && handleRef.current) {
      handleRef.current.setBackdrop(backdrop);
      updateNode(node.id, { model3d: nextState });
      return;
    }
    setLoading3d(true);
    try {
      const { renderModel3dSnapshot } = await import("@core/model3dRenderer.ts");
      const snap = await renderModel3dSnapshot(nextState, uploadedFile);
      updateNode(node.id, { image: snap, model3d: nextState });
    } catch {
      showToast("白模预览更新失败，请重试");
    } finally {
      setLoading3d(false);
    }
  };

  const handleCaptureSheet = async () => {
    setLoading3d(true);
    try {
      const { renderModel3dSheet } = await import("@core/model3dRenderer.ts");
      const res = await renderModel3dSheet(modelState, uploadedFile, 480);
      setSheetResult(res);
      showToast("已生成 4 视角环拍（正面 / 45° / 侧面 / 俯拍 · 0 积分）");
    } catch {
      showToast("4 视角环拍失败，请重试");
    } finally {
      setLoading3d(false);
    }
  };

  const handleDownloadSheet = () => {
    if (!sheetResult) return;
    const a = document.createElement("a");
    a.href = sheetResult.sheetDataUrl;
    a.download = `${(node.name || "3d-model").replace(/[^\w\u4e00-\u9fa5-]+/g, "-")}-4views.png`;
    a.click();
  };

  const handlePickSheetView = (view: Model3dSheetResult["views"][number]) => {
    const nextState: Model3dState = {
      ...modelState,
      cameraPos: view.cameraPos,
      cameraTarget: [0, 0, 0],
    };
    setEditing3d(false);
    updateNode(
      node.id,
      { image: view.image, role: "作为主图", model3d: nextState },
      `已切换至「${view.label}」锁定机位`,
    );
  };

  const activeLightingLabel =
    MODEL3D_LIGHTING_PRESETS.find((l) => l.id === modelState.lighting)?.label ?? "柔和棚拍";

  const toolbarActions = (
    <>
      <button
        type="button"
        onClick={() => {
          if (editing3d) commitSnapshotFromViewport();
          else setEditing3d(true);
        }}
        className={`inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 transition ${
          editing3d
            ? "bg-white/12 font-medium text-ink"
            : "text-ink-2 hover:bg-white/[0.08] hover:text-ink"
        }`}
      >
        {editing3d ? (
          <Check className="h-3.5 w-3.5 text-emerald-400" />
        ) : (
          <Orbit className="h-3.5 w-3.5" />
        )}
        {editing3d ? "锁定机位" : "调机位"}
      </button>
      <button
        type="button"
        onClick={() => void handleCaptureSheet()}
        className="inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-ink-2 transition hover:bg-white/[0.08] hover:text-ink"
      >
        <Grid2x2 className="h-3.5 w-3.5" />4 视角
      </button>
      <span className="mx-0.5 h-3.5 w-px bg-white/15" />
      <button
        type="button"
        onClick={() => {
          const idx = MODEL3D_LIGHTING_PRESETS.findIndex((l) => l.id === modelState.lighting);
          const next = MODEL3D_LIGHTING_PRESETS[(idx + 1) % MODEL3D_LIGHTING_PRESETS.length]!;
          void handleChangeLighting(next.id);
        }}
        title="切换棚拍布光方向"
        className="inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-ink-2 transition hover:bg-white/[0.08] hover:text-ink"
      >
        <Sun className="h-3.5 w-3.5" />
        {activeLightingLabel}
      </button>
      <button
        type="button"
        onClick={() => void handleToggleBackdrop()}
        title="切换暗底/亮底"
        className="inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-ink-2 transition hover:bg-white/[0.08] hover:text-ink"
      >
        {modelState.backdrop === "dark" ? "暗底" : "亮底"}
      </button>
      <span className="mx-0.5 h-3.5 w-px bg-white/15" />
      <button
        type="button"
        onClick={() => fileInputRef.current?.click()}
        className="inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-ink-2 transition hover:bg-white/[0.08] hover:text-ink"
      >
        <Upload className="h-3.5 w-3.5" />
        导入
      </button>
      <button
        type="button"
        onClick={() =>
          addNodeConnected(node.id, "generate", node.x + (node.width || 340) + 72, node.y)
        }
        className="inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 font-medium text-sky-300 transition hover:bg-sky-400/12 hover:text-sky-200"
      >
        <Sparkles className="h-3.5 w-3.5" />
        探索
      </button>
    </>
  );

  return (
    <NodeFrame
      node={node}
      selected={Boolean(selected)}
      subtitle={activeModelLabel}
      toolbarActions={toolbarActions}
      details={
        !editing3d
          ? () => (
              <div className="grid gap-7 md:grid-cols-[4fr_5fr]">
                <div>
                  <div className="grid h-80 place-items-center overflow-hidden rounded-xl bg-well">
                    {node.image ? (
                      <img
                        className="h-80 w-full object-contain"
                        src={node.image}
                        alt={activeModelLabel}
                      />
                    ) : (
                      <p className="text-muted">
                        {loading3d ? "白模渲染中…" : "未能渲染预览，请检查 WebGL 支持"}
                      </p>
                    )}
                  </div>
                  <button
                    className="studio-action mt-4 w-full"
                    type="button"
                    disabled={loading3d}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    导入 GLB / GLTF / OBJ
                  </button>
                </div>
                <fieldset disabled={loading3d} className="min-w-0 space-y-5">
                  <label className="block">
                    白模
                    <select
                      className="mt-2 block w-full rounded-xl border border-line bg-well p-3"
                      value={modelState.source === "upload" ? "" : modelState.presetId}
                      onChange={(e) => void handleSelectPreset(e.target.value as Model3dPresetId)}
                    >
                      {modelState.source === "upload" && (
                        <option disabled value="">
                          {activeModelLabel}
                        </option>
                      )}
                      {MODEL3D_PRESETS.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <div>
                    <h3 className="mb-2">机位</h3>
                    {sheetResult ? (
                      <div className="grid grid-cols-4 gap-2">
                        {sheetResult.views.map((view) => (
                          <button
                            key={view.label}
                            type="button"
                            className="rounded-xl border border-line bg-well p-2 hover:border-ink"
                            onClick={() => handlePickSheetView(view)}
                          >
                            <img src={view.image} alt="" className="mb-1 w-full rounded-lg" />
                            {view.label}
                          </button>
                        ))}
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void handleCaptureSheet()}
                        className="studio-action w-full"
                      >
                        预览正面、45°、侧面与俯拍
                      </button>
                    )}
                  </div>
                  <div>
                    <h3 className="mb-2">棚拍布光</h3>
                    <div className="grid grid-cols-2 gap-2">
                      {MODEL3D_LIGHTING_PRESETS.map((l) => (
                        <button
                          key={l.id}
                          type="button"
                          className="rounded-xl border border-line bg-well p-3 aria-pressed:border-ink aria-pressed:bg-fill-selected"
                          aria-pressed={modelState.lighting === l.id}
                          onClick={() => void handleChangeLighting(l.id)}
                        >
                          {l.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="studio-action w-full"
                    onClick={() => void handleToggleBackdrop()}
                  >
                    {modelState.backdrop === "dark" ? "切换到亮底" : "切换到暗底"}
                  </button>
                </fieldset>
              </div>
            )
          : undefined
      }
      disableEditDialog
      widthOverride={Math.max(node.width || 320, 320)}
      onQuickExtend={() =>
        addNodeConnected(node.id, "generate", node.x + (node.width || 320) + 72, node.y)
      }
      quickExtendTitle="连入探索节点渲染材质与风格"
    >
      <input
        ref={fileInputRef}
        type="file"
        accept=".glb,.gltf,.obj"
        className="hidden"
        onChange={(e) => {
          void handleUploadFile(e.target.files?.[0]);
          e.currentTarget.value = "";
        }}
      />

      <div className="p-[5px]">
        {/* 3D Viewport (active WebGL) or Lightweight Static Clay Snapshot (Figma 208:13236) */}
        <div
          onClick={() => {
            if (!editing3d) setEditing3d(true);
          }}
          className={`group/m3d relative h-[232px] w-full overflow-hidden rounded-[12px] bg-gradient-to-b from-[#4c4c4c] to-[#262626] ${
            editing3d ? "nodrag nopan ring-1 ring-ink/60" : "cursor-pointer"
          }`}
        >
          {editing3d ? (
            <div
              ref={viewportHostRef}
              className="h-full w-full cursor-grab active:cursor-grabbing"
            />
          ) : node.image ? (
            <img
              src={node.image}
              alt={node.name || "3D 白模视角"}
              draggable={false}
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 text-muted">
              <Box className="h-6 w-6" />
              <span className="text-[11px]">正在渲染白模…</span>
            </div>
          )}

          {loading3d && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/45 backdrop-blur-[1px]">
              <Loader2 className="h-5 w-5 animate-spin text-white" />
            </div>
          )}

          {editing3d && (
            <div className="nodrag nopan absolute right-2 bottom-2 flex items-center gap-1.5">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleRef.current?.resetCamera();
                }}
                title="重置相机角度"
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-black/70 text-white/85 backdrop-blur-xs transition hover:bg-black/90 hover:text-white"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>

        {/* Figma Compact Bottom Bar: Angle/Model | Lighting | Lock (208:13240) */}
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className="nodrag nopan mt-1 flex h-[40px] items-center justify-between gap-2 px-2"
        >
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setPickerOpen((v) => !v)}
              title="切换 3D 白模预设"
              className="inline-flex min-w-0 items-center gap-1.5 text-[13px] text-ink transition hover:opacity-80"
            >
              <Orbit className="h-4 w-4 shrink-0 text-ink-2" />
              <span className="max-w-[64px] truncate">{editing3d ? "调角中" : "正面"}</span>
              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted" />
            </button>

            <span className="h-3.5 w-px shrink-0 bg-white/20" />

            <button
              type="button"
              onClick={() => {
                const idx = MODEL3D_LIGHTING_PRESETS.findIndex((l) => l.id === modelState.lighting);
                const next = MODEL3D_LIGHTING_PRESETS[(idx + 1) % MODEL3D_LIGHTING_PRESETS.length];
                if (next) void handleChangeLighting(next.id);
              }}
              title="点击切换布光方案"
              className="inline-flex min-w-0 items-center gap-1.5 text-[13px] text-ink transition hover:opacity-80"
            >
              <Sun className="h-4 w-4 shrink-0 text-ink-2" />
              <span className="max-w-[74px] truncate">{activeLightingLabel}</span>
              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted" />
            </button>
          </div>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              if (editing3d) commitSnapshotFromViewport();
              else setEditing3d(true);
            }}
            className={`inline-flex h-[28px] shrink-0 items-center gap-1.5 rounded-[10px] px-2.5 text-[12px] font-medium transition ${
              editing3d
                ? "bg-primary text-primary-foreground hover:opacity-90"
                : "bg-surface-2 text-ink hover:bg-fill-hover"
            }`}
          >
            {editing3d ? (
              <Check className="h-3.5 w-3.5" />
            ) : (
              <Lock className="h-3.5 w-3.5 text-ink-2" />
            )}
            {editing3d ? "完成" : "锁定"}
          </button>
        </div>

        {/* Expanded Preset Picker / Turntable Sheet */}
        {(pickerOpen || sheetResult) && (
          <div className="nodrag nopan mt-1.5 space-y-2 px-1.5 pb-1.5">
            {pickerOpen && (
              <div className="space-y-1.5 rounded-[12px] border border-line bg-well/80 p-1.5">
                <div className="grid grid-cols-3 gap-1">
                  {MODEL3D_PRESETS.map((preset) => {
                    const active =
                      modelState.source === "preset" && modelState.presetId === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => void handleSelectPreset(preset.id)}
                        className={`truncate rounded-lg px-2 py-1 text-left text-[11px] transition ${
                          active
                            ? "bg-white/[0.14] font-medium text-ink"
                            : "text-ink-2 hover:bg-white/[0.06] hover:text-ink"
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-line-strong py-1.5 text-[11px] text-ink-2 transition hover:text-ink"
                >
                  <Upload className="h-3 w-3" />
                  上传本地 .glb / .obj 白模
                </button>
              </div>
            )}

            {sheetResult && (
              <div className="space-y-1.5 rounded-xl border border-line/80 bg-well/70 p-2">
                <div className="flex items-center justify-between text-[10.5px]">
                  <span className="font-medium text-ink-2">4 视角环拍</span>
                  <button
                    type="button"
                    onClick={handleDownloadSheet}
                    className="inline-flex items-center gap-1 text-[10px] text-sky-300 hover:underline"
                  >
                    <Download className="h-2.5 w-2.5" />
                    下载拼图
                  </button>
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {sheetResult.views.map((view) => (
                    <button
                      key={view.label}
                      type="button"
                      onClick={() => handlePickSheetView(view)}
                      className="group flex flex-col items-center gap-1 rounded-lg border border-line bg-surface p-1 transition hover:border-sky-400/60"
                    >
                      <img
                        src={view.image}
                        alt={view.label}
                        className="aspect-square w-full rounded object-cover"
                      />
                      <span className="text-[9.5px] text-ink-2 group-hover:text-ink">
                        {view.label}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </NodeFrame>
  );
});
