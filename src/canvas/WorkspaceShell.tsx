import "@xyflow/react/dist/style.css";
import { ReactFlowProvider, useReactFlow } from "@xyflow/react";
import { AnimatePresence, m } from "motion/react";
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { CircleCheck, X } from "lucide-react";
import type { AuthUser } from "@core/auth.ts";
import { CanvasStart } from "@/components/chrome/CanvasStart.tsx";
import { isDesktopCanvas } from "./useDesktopCanvas.ts";
import { CanvasViewport } from "@/canvas/CanvasViewport.tsx";
import { BottomDock } from "@/components/chrome/BottomDock.tsx";
import { LeftRail } from "@/components/chrome/LeftRail.tsx";
import { ImageApproval, MixPanel, ReviewDialog } from "@/components/chrome/CanvasPanels.tsx";
import { WorkflowRunBar } from "@/components/chrome/WorkflowRunBar.tsx";
import { Topbar } from "@/components/chrome/Topbar.tsx";
import { AlteraLogoLoader } from "@/components/ui/AlteraLogoLoader.tsx";
import { watchPageLifecycle } from "@/store/autosave.ts";
import { computeSafeFitViewport } from "@/store/graphHelpers.ts";
import { CreditShortfallHost } from "@/components/ui/CreditDialog.tsx";
import { checkpointCurrentWorkspace, openCreditPacks, useCanvasStore, workspaceSave } from "@/store/canvasStore.ts";

const PROJECT_LAUNCH_MIN_MS = 680;

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

const PrecisionEditor = lazy(() =>
  import("@/components/nodes/PrecisionEditor.tsx").then((m) => ({ default: m.PrecisionEditor })),
);
const NodeEditDialog = lazy(() =>
  import("@/components/nodes/NodeEditDialog.tsx").then((m) => ({ default: m.NodeEditDialog })),
);
const ModelSettingsDialog = lazy(() =>
  import("@/components/chrome/ModelSettingsDialog.tsx").then((m) => ({
    default: m.ModelSettingsDialog,
  })),
);

export interface WorkspaceShellProps {
  projectId: string;
  showStart: boolean;
  onDismissStart: () => void;
  projectFallbackName?: string;
  focusNodeId?: number | null;
  user: AuthUser | null;
  onBackToWorkspace: () => void;
  onOpenFocusMode: () => void;
  onOpenAuth: () => void;
  onSignOut: () => void;
}

function WorkspaceShell({
  projectId,
  showStart,
  onDismissStart,
  projectFallbackName,
  focusNodeId,
  user,
  onBackToWorkspace,
  onOpenFocusMode,
  onOpenAuth,
  onSignOut,
}: WorkspaceShellProps) {
  const { fitView, getNodes, setViewport } = useReactFlow();
  const imageEdit = useCanvasStore((s) => s.imageEdit);
  const editing = useCanvasStore((s) => s.editingNodeId !== null);
  const settingsOpen = useCanvasStore((s) => s.settingsOpen);
  const hydrated = useCanvasStore((s) => s.hydrated);
  const storeProjectId = useCanvasStore((s) => s.projectId);
  const projectName = useCanvasStore((s) => s.projectName);
  const saveError = useCanvasStore((s) => s.saveError);
  const undo = useCanvasStore((s) => s.undo);
  const redo = useCanvasStore((s) => s.redo);
  const deleteSelected = useCanvasStore((s) => s.deleteSelected);
  const setToolMode = useCanvasStore((s) => s.setToolMode);
  const focusPromptBar = useCanvasStore((s) => s.focusPromptBar);
  const openProject = useCanvasStore((s) => s.openProject);
  const toast = useCanvasStore((s) => s.toast);
  const toastAction = useCanvasStore((s) => s.toastAction);
  const [launchHolding, setLaunchHolding] = useState(() => !prefersReducedMotion());

  useEffect(() => {
    void openProject(projectId, projectFallbackName);
  }, [openProject, projectId, projectFallbackName]);

  useEffect(() => {
    if (prefersReducedMotion()) {
      setLaunchHolding(false);
      return;
    }
    setLaunchHolding(true);
    const timer = window.setTimeout(() => setLaunchHolding(false), PROJECT_LAUNCH_MIN_MS);
    return () => window.clearTimeout(timer);
  }, [projectId]);

  const startedHere = useRef(false);
  const runSafeFit = useCallback(
    (duration: number) => {
      const stateNodes = useCanvasStore.getState().nodes;
      if (typeof window === "undefined" || !stateNodes.length) {
        void fitView({ padding: 0.24, maxZoom: 0.95, duration });
        return;
      }
      const measured = new Map<number, { width: number; height: number }>();
      for (const rfNode of getNodes()) {
        const numId = Number(rfNode.id);
        if (!Number.isFinite(numId)) continue;
        const w = rfNode.measured?.width ?? 0;
        const h = rfNode.measured?.height ?? 0;
        if (w > 0 && h > 0) measured.set(numId, { width: w, height: h });
      }
      if (isDesktopCanvas()) {
        for (const el of document.querySelectorAll<HTMLElement>(".react-flow__node[data-id]")) {
          const id = Number(el.dataset.id);
          if (el.offsetWidth && el.offsetHeight && !measured.has(id)) {
            measured.set(id, { width: el.offsetWidth, height: el.offsetHeight });
          }
        }
      }
      const vp = computeSafeFitViewport(
        stateNodes,
        window.innerWidth,
        window.innerHeight,
        measured,
      );
      if (vp) {
        void setViewport(vp, { duration });
        useCanvasStore.getState().setViewportState([vp.x, vp.y], vp.zoom);
      } else {
        void fitView({ padding: 0.24, maxZoom: 0.95, duration });
      }
    },
    [fitView, getNodes, setViewport],
  );

  useEffect(() => {
    if (showStart) startedHere.current = true;
    if (!hydrated || showStart) return;
    const reduced = prefersReducedMotion();
    const frame = requestAnimationFrame(() => runSafeFit(reduced ? 0 : 180));
    const settleTimer = window.setTimeout(() => {
      runSafeFit(reduced ? 0 : 200);
      if (!startedHere.current) return;
      startedHere.current = false;
      // Only focus the chosen starting card once React Flow has measured it.
      if (!isDesktopCanvas() || document.activeElement !== document.body) return;
      const { selectedIds } = useCanvasStore.getState();
      if (selectedIds.length === 1) {
        document.querySelector<HTMLTextAreaElement>(
          `.react-flow__node-brief[data-id="${selectedIds[0]}"] textarea`,
        )?.focus({ preventScroll: true });
      }
    }, 180);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(settleTimer);
    };
  }, [hydrated, projectId, runSafeFit, showStart]);

  const hasResult = useCanvasStore((s) =>
    s.nodes.some((n) => n.kind === "generate" && Boolean(n.directions?.length)),
  );
  const [fittedProject, setFittedProject] = useState<string | null>(null);
  useEffect(() => {
    if (!hydrated || storeProjectId !== projectId || !hasResult || fittedProject === projectId)
      return;
    const timer = window.setTimeout(() => {
      runSafeFit(prefersReducedMotion() ? 0 : 180);
      setFittedProject(projectId);
    }, 110);
    return () => window.clearTimeout(timer);
  }, [hasResult, hydrated, projectId, storeProjectId, fittedProject, runSafeFit]);

  useEffect(() => {
    if (!hydrated || storeProjectId !== projectId || !focusNodeId) return;
    const st = useCanvasStore.getState();
    if (st.nodes.some((n) => n.id === focusNodeId)) {
      st.selectNode(focusNodeId);
    }
  }, [hydrated, storeProjectId, projectId, focusNodeId]);

  useEffect(() => watchPageLifecycle(workspaceSave, checkpointCurrentWorkspace), []);

  // Poll only interrupted matrix cells. Live workers own running nodes, and recovery never POSTs.
  const service = useCanvasStore((s) => s.service);
  const needsRecovery = useCanvasStore((s) => s.nodes.some((n) =>
    n.matrix && n.status !== "running" && Object.values(n.matrix.results).some((r) =>
      r.status === "queued" || r.status === "running")));
  useEffect(() => {
    if (!needsRecovery || !hydrated || storeProjectId !== projectId) return;
    const check = () => {
      const state = useCanvasStore.getState();
      if (state.projectId !== projectId) return;
      for (const node of state.nodes) {
        if (node.matrix && node.status !== "running") void state.reconcileMatrixPendingCells(node.id);
      }
    };
    check();
    if (!service || (service.authRequired && !service.authenticated)) return;
    const timer = window.setInterval(check, 8000);
    return () => window.clearInterval(timer);
  }, [needsRecovery, hydrated, storeProjectId, projectId, service]);

  const refreshPlatform = useCanvasStore((s) => s.refreshPlatform);
  useEffect(() => {
    const refresh = () => void refreshPlatform();
    refresh();
    window.addEventListener("altera-usage", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      window.removeEventListener("altera-usage", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [refreshPlatform]);

  const handleFit = useCallback(() => {
    if (showStart) {
      void setViewport({ x: 0, y: 0, zoom: 1 }, { duration: prefersReducedMotion() ? 0 : 230 });
    } else {
      runSafeFit(240);
    }
  }, [runSafeFit, setViewport, showStart]);

  useEffect(() => {
    let prevModeBeforeSpace: "select" | "pan" | null = null;

    const onKeyDown = (e: KeyboardEvent) => {
      const state = useCanvasStore.getState();
      if (
        !state.hydrated ||
        state.editingNodeId !== null ||
        state.imageEdit ||
        state.settingsOpen ||
        state.approval ||
        document.querySelector('[role="dialog"]') ||
        e.defaultPrevented ||
        e.isComposing
      )
        return;
      if ((e.metaKey || e.ctrlKey) && e.key === "/") {
        e.preventDefault();
        focusPromptBar();
        return;
      }
      if ((e.target as HTMLElement)?.closest("input,textarea,[contenteditable='true']")) return;
      if (e.code === "Space" && (e.target as HTMLElement)?.closest("button")) return;
      if (e.code === "Space" && !e.repeat) {
        e.preventDefault();
        const cur = useCanvasStore.getState().toolMode;
        if (cur !== "pan") {
          prevModeBeforeSpace = cur;
          setToolMode("pan");
        }
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "d") {
        const st = useCanvasStore.getState();
        if (st.selectedIds.length > 0) {
          e.preventDefault();
          if (st.copySelectedNodes()) st.pasteCopiedNodes();
        }
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "g") {
        e.preventDefault();
        const st = useCanvasStore.getState();
        if (e.shiftKey) {
          const targetGroupId =
            st.selectedGroupId ??
            st.groups.find((g) => st.selectedIds.some((id) => g.nodeIds.includes(id)))?.id;
          if (targetGroupId) st.ungroupCanvasGroup(targetGroupId);
        } else if (st.selectedIds.length >= 2) {
          st.createCanvasGroup(st.selectedIds);
        }
      } else if (e.ctrlKey || e.metaKey || e.altKey) return;
      else if (
        e.key === "Backspace" ||
        e.key === "Delete" ||
        e.code === "Backspace" ||
        e.code === "Delete"
      ) {
        const st = useCanvasStore.getState();
        if (st.selectedIds.length > 0 || st.selectedGroupId) {
          e.preventDefault();
          deleteSelected();
        }
      } else if (e.key.toLowerCase() === "f") {
        handleFit();
      } else if (e.key.toLowerCase() === "v") {
        setToolMode("select");
      } else if (e.key.toLowerCase() === "h") {
        setToolMode("pan");
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === "Space" && prevModeBeforeSpace) {
        setToolMode(prevModeBeforeSpace);
        prevModeBeforeSpace = null;
      }
    };

    const onWindowBlur = () => {
      if (prevModeBeforeSpace) {
        setToolMode(prevModeBeforeSpace);
        prevModeBeforeSpace = null;
      }
    };

    const onCopy = (e: ClipboardEvent) => {
      const state = useCanvasStore.getState();
      if (
        !state.hydrated ||
        state.editingNodeId !== null ||
        state.imageEdit ||
        state.settingsOpen ||
        state.approval ||
        document.querySelector('[role="dialog"]') ||
        e.defaultPrevented ||
        (e.target instanceof Element && e.target.closest("input,textarea,[contenteditable='true']"))
      )
        return;
      if (window.getSelection()?.toString().trim()) return;
      if (state.selectedIds.length > 0 && state.copySelectedNodes()) {
        e.preventDefault();
        e.clipboardData?.setData("application/x-altera-nodes", "1");
        e.clipboardData?.setData("text/plain", "");
      }
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onWindowBlur);
    window.addEventListener("copy", onCopy);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onWindowBlur);
      window.removeEventListener("copy", onCopy);
    };
  }, [undo, redo, deleteSelected, handleFit, setToolMode, focusPromptBar]);

  const isReady = hydrated && storeProjectId === projectId;
  const showLaunchLoader = !isReady || launchHolding;
  const loaderTitle = projectFallbackName || (isReady ? projectName : undefined) || "正在打开项目";

  useEffect(() => {
    if (typeof document === "undefined") return;
    if (isReady && projectName) {
      document.title = "Formo · AI 探索工作台";
    }
  }, [isReady, projectName]);

  return (
    <div data-canvas-start={showStart || undefined} className="h-screen w-screen overflow-hidden bg-canvas text-ink">
      {isReady && (
        <>
          <Topbar
            starting={showStart}
            revealed={!showLaunchLoader}
            onFit={handleFit}
            onBackToWorkspace={onBackToWorkspace}
            user={user}
            onOpenAuth={onOpenAuth}
            onSignOut={onSignOut}
          />
          {!showStart && (
            <div className="fixed inset-x-3 top-[64px] z-40 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/35 bg-[#1b1a17]/95 px-3 py-2 text-[11.5px] text-ink shadow-xl backdrop-blur-md md:hidden">
              <span className="text-ink-2">手机窄屏建议用聚焦模式混搭，复杂节点编辑推荐电脑端</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onOpenFocusMode}
                  className="rounded-lg bg-primary px-2.5 py-1 text-[11px] font-medium text-primary-foreground"
                >
                  聚焦模式
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const st = useCanvasStore.getState();
                    const target = st.nodes
                      .slice()
                      .reverse()
                      .find((n) => n.artwork || n.directions?.length);
                    if (target) void st.exportNodeImage(target.id, "png");
                    else st.showToast("当前画布还没有可导出的稿件");
                  }}
                  className="rounded-lg border border-line-strong bg-surface-2 px-2.5 py-1 text-[11px] text-ink"
                >
                  导出当前稿
                </button>
              </div>
            </div>
          )}
          <LeftRail starting={showStart} revealed={!showLaunchLoader} />
          <CanvasViewport starting={showStart}>
            {showStart && (
              <CanvasStart
                onDismiss={onDismissStart}
                revealed={!showLaunchLoader}
              />
            )}
          </CanvasViewport>
          <BottomDock onFit={handleFit} starting={showStart} revealed={!showLaunchLoader} />
          <Suspense fallback={null}>
            {imageEdit && <PrecisionEditor session={imageEdit} />}
            {editing && <NodeEditDialog />}
            {settingsOpen && <ModelSettingsDialog onOpenAuth={onOpenAuth} />}
          </Suspense>

          <MixPanel />
          <WorkflowRunBar />
          <ImageApproval onOpenAuth={onOpenAuth} />
          <CreditShortfallHost onRecharge={openCreditPacks} />
          <ReviewDialog />
          {saveError && (
            <div role="alert" className="fixed top-14 left-4 z-50 bg-surface p-2 text-rose-400">
              {saveError}
              <button
                className="ml-3 text-ink underline"
                onClick={() => void workspaceSave.retry()}
              >
                重试保存
              </button>
            </div>
          )}
          <AnimatePresence>
            {toast && (
              <m.div
                key={toast}
                role="status"
                initial={{ opacity: 0, y: -12, scale: 0.94 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -8, scale: 0.96 }}
                transition={{ type: "spring", stiffness: 520, damping: 32, mass: 0.7 }}
                className="fixed top-[66px] lg:top-auto lg:bottom-[96px] lg:max-w-[46vw] left-1/2 z-[80] flex -translate-x-1/2 items-center gap-2.5 max-w-[92vw] rounded-2xl border border-line-strong bg-surface px-4 py-3 text-sm font-medium text-ink shadow-2xl backdrop-blur-xl"
              >
                {/^已(导出|保存|导入|复制|添加)/.test(toast) && (
                  <CircleCheck className="shrink-0 text-jade" size={18} />
                )}
                <span className="break-all">{toast}</span>
                {toastAction && (
                  <m.button
                    type="button"
                    whileHover={{ scale: 1.04 }}
                    whileTap={{ scale: 0.94 }}
                    onClick={toastAction.onClick}
                    className="rounded-full bg-[#eeeeec] px-2.5 py-0.5 text-[11.5px] font-medium text-[#141413] transition hover:opacity-90"
                  >
                    {toastAction.label}
                  </m.button>
                )}
                <button
                  type="button"
                  aria-label="关闭提示"
                  onClick={() => useCanvasStore.setState({ toast: null, toastAction: null })}
                  className="p-1 text-muted hover:text-ink"
                >
                  <X size={16} />
                </button>
              </m.div>
            )}
          </AnimatePresence>
        </>
      )}

      <AnimatePresence>
        {showLaunchLoader && (
          <AlteraLogoLoader
            key={`launch-${projectId}`}
            overlay
            title={loaderTitle}
            subtitle={isReady ? "画布已就绪，正在展开设计空间…" : "正在恢复画布与设计资产…"}
            error={!isReady ? saveError : null}
            onRetry={() => void openProject(projectId, projectFallbackName)}
            retryLabel="重试恢复"
          />
        )}
      </AnimatePresence>
    </div>
  );
}

export function CanvasWorkspace(props: WorkspaceShellProps) {
  return (
    <ReactFlowProvider>
      <WorkspaceShell {...props} />
    </ReactFlowProvider>
  );
}
