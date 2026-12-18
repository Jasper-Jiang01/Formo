import * as RadixTooltip from "@radix-ui/react-tooltip";
import { ReactFlowProvider, useReactFlow } from "@xyflow/react";
import { AnimatePresence, domAnimation, LazyMotion, m, MotionConfig } from "motion/react";
import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { getAuthSession, onAuthChange, signOutAuth, type AuthUser } from "@core/auth.ts";
import {
  createProject,
  createProjectFromGraph,
  deleteProject,
  duplicateProject,
  listProjects,
  renameProject,
  updateProjectMeta,
  type DuplicateProjectResult,
  type HeroRemixPreset,
  type ProjectMeta,
  type ProjectTemplate,
} from "@core/projects.ts";
import { settledNodes, type PersistedWorkspace } from "@core/persistence.ts";
import { buildWorkspaceFromShare } from "@core/forkTrajectory.ts";
import type { CanvasEdge, CanvasNode } from "@core/types.ts";
import { buildIsolatedDemoFocusState } from "@core/focusMode.ts";
import { loadShare } from "@core/shareApi.ts";
import { CanvasViewport } from "@/canvas/CanvasViewport.tsx";
import { BottomDock } from "@/components/chrome/BottomDock.tsx";
import { LeftRail } from "@/components/chrome/LeftRail.tsx";
import { ImageApproval, MixPanel, ReviewDialog } from "@/components/chrome/CanvasPanels.tsx";
import { Topbar } from "@/components/chrome/Topbar.tsx";
import { AlteraLogoLoader } from "@/components/ui/AlteraLogoLoader.tsx";
import { ConfirmDialogHost } from "@/components/ui/ConfirmDialog.tsx";
import { ErrorBoundary } from "@/components/ui/ErrorBoundary.tsx";
import { watchPageLifecycle } from "@/store/autosave.ts";
import { computeSafeFitViewport } from "@/store/graphHelpers.ts";

const PROJECT_LAUNCH_MIN_MS = 680;

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

// Non-canvas screens are split out of the main bundle.
const AuthPage = lazy(() =>
  import("@/components/auth/AuthPage.tsx").then((m) => ({ default: m.AuthPage })),
);
const WorkspaceHome = lazy(() =>
  import("@/components/workspace/WorkspaceHome.tsx").then((m) => ({ default: m.WorkspaceHome })),
);
const FocusWorkspace = lazy(() =>
  import("@/components/workspace/FocusWorkspace.tsx").then((m) => ({ default: m.FocusWorkspace })),
);
import { useCanvasStore, workspaceSave } from "@/store/canvasStore.ts";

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

function WorkspaceShell({
  projectId,
  projectFallbackName,
  focusNodeId,
  user,
  onBackToWorkspace,
  onOpenFocusMode,
  onOpenAuth,
  onSignOut,
}: {
  projectId: string;
  projectFallbackName?: string;
  focusNodeId?: number | null;
  user: AuthUser | null;
  onBackToWorkspace: () => void;
  onOpenFocusMode: () => void;
  onOpenAuth: () => void;
  onSignOut: () => void;
}) {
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
    if (!hydrated) return;
    const frame = requestAnimationFrame(() => runSafeFit(180));
    // Re-fit once after React Flow measures full card heights (e.g. 3-col generate + mix card)
    const settleTimer = window.setTimeout(() => runSafeFit(200), 180);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(settleTimer);
    };
  }, [hydrated, projectId, runSafeFit]);

  // Results replace the short input card after initial layout. Fit once, then preserve user pan/zoom.
  const hasResult = useCanvasStore((s) =>
    s.nodes.some((n) => n.kind === "generate" && Boolean(n.directions?.length)));
  const [fittedProject, setFittedProject] = useState<string | null>(null);
  useEffect(() => {
    if (!hydrated || storeProjectId !== projectId || !hasResult || fittedProject === projectId) return;
    const timer = window.setTimeout(() => {
      runSafeFit(180);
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

  useEffect(() => watchPageLifecycle(workspaceSave), []);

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
    runSafeFit(240);
  }, [runSafeFit]);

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
    window.addEventListener("copy", onCopy);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("copy", onCopy);
    };
  }, [undo, redo, deleteSelected, handleFit, setToolMode, focusPromptBar]);

  const isReady = hydrated && storeProjectId === projectId;
  const showLaunchLoader = !isReady || launchHolding;
  const loaderTitle = projectFallbackName || (isReady ? projectName : undefined) || "正在打开项目";

  useEffect(() => {
    if (typeof document === "undefined") return;
    if (isReady && projectName) {
      document.title = "FORMO - AI探索工作台";
    }
  }, [isReady, projectName]);

  return (
    <div className="h-screen w-screen overflow-hidden bg-canvas text-ink">
      {isReady && (
        <>
          <Topbar
            onFit={handleFit}
            onBackToWorkspace={onBackToWorkspace}
            user={user}
            onOpenAuth={onOpenAuth}
            onSignOut={onSignOut}
          />
          {/* 1.7 Mobile narrow-screen canvas strategy (< 768px) */}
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
                  const target =
                    st.nodes.slice().reverse().find((n) => n.artwork || n.directions?.length);
                  if (target) void st.exportNodeImage(target.id, "png");
                  else st.showToast("当前画布还没有可导出的稿件");
                }}
                className="rounded-lg border border-line-strong bg-surface-2 px-2.5 py-1 text-[11px] text-ink"
              >
                导出当前稿
              </button>
            </div>
          </div>
          <LeftRail />
          <CanvasViewport />
          <BottomDock onFit={handleFit} />
          <Suspense fallback={null}>
            {imageEdit && <PrecisionEditor session={imageEdit} />}
            {editing && <NodeEditDialog />}
            {settingsOpen && <ModelSettingsDialog />}
          </Suspense>

          <MixPanel />
          <ImageApproval onOpenAuth={onOpenAuth} />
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
                className="fixed top-[66px] left-1/2 z-[80] flex -translate-x-1/2 items-center gap-2.5 rounded-full border border-accent-bright/40 bg-[#222634]/95 px-4 py-2 text-xs font-medium text-ink shadow-2xl backdrop-blur-xl"
              >
                <span>{toast}</span>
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

type AppRoute =
  | { view: "workspace" }
  | { view: "focus"; demo?: boolean }
  | { view: "auth" }
  | { view: "canvas"; projectId: string }
  | { view: "fork"; shareId: string };

function parseHashRoute(): AppRoute {
  if (typeof window === "undefined") return { view: "workspace" };
  const hash = window.location.hash.replace(/^#/, "");
  if (hash === "/login" || hash === "/auth") return { view: "auth" };
  if (hash === "/focus") return { view: "focus" };
  if (hash === "/demo") return { view: "focus", demo: true };
  const forkMatch = hash.match(/^\/fork\/([a-f0-9]{32})/i);
  if (forkMatch?.[1]) return { view: "fork", shareId: forkMatch[1] };
  const match = hash.match(/^\/project\/([^/?#]+)/);
  if (match?.[1]) return { view: "canvas", projectId: decodeURIComponent(match[1]) };
  return { view: "workspace" };
}

function writeHashRoute(route: AppRoute) {
  if (typeof window === "undefined") return;
  const target =
    route.view === "auth"
      ? "#/login"
      : route.view === "focus"
        ? route.demo
          ? "#/demo"
          : "#/focus"
        : route.view === "canvas"
          ? `#/project/${encodeURIComponent(route.projectId)}`
          : route.view === "fork"
            ? `#/fork/${route.shareId}`
            : "#/";
  if (window.location.hash !== target) {
    window.location.hash = target;
  }
}

export function App() {
  const [route, setRoute] = useState<AppRoute>(() => parseHashRoute());
  const [projects, setProjects] = useState<ProjectMeta[]>(() => listProjects());
  const [user, setUser] = useState<AuthUser | null>(null);
  const [forkError, setForkError] = useState("");
  const [focusDemoPreset, setFocusDemoPreset] = useState<HeroRemixPreset | undefined>(undefined);
  const [pendingFocusNodeId, setPendingFocusNodeId] = useState<number | null>(null);

  useEffect(() => {
    if (route.view !== "fork") return;
    let cancelled = false;
    setForkError("");
    const controller = new AbortController();
    void loadShare(route.shareId, controller.signal)
      .then(async (example) => {
        if (cancelled) return;
        const { nodes, edges } = buildWorkspaceFromShare(example.recipe);
        const accent = example.recipe.directions[0]?.accent || "#6247EF";
        const { meta, projects: next } = await createProjectFromGraph(
          "Fork 灵感思路",
          nodes,
          edges,
          accent,
        );
        if (cancelled) return;
        setProjects(next);
        writeHashRoute({ view: "canvas", projectId: meta.id });
        setRoute({ view: "canvas", projectId: meta.id });
        useCanvasStore
          .getState()
          .showToast("已 Fork 原作者的发散思路！替换你的需求或拖入参考图即可开跑");
      })
      .catch((err) => {
        if (!cancelled) {
          setForkError(err instanceof Error ? err.message : "无法读取分享的灵感思路");
        }
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [route]);

  useEffect(() => {
    void getAuthSession().then(setUser);
    return onAuthChange((nextUser) => {
      setUser(nextUser);
      if (nextUser && parseHashRoute().view === "auth") {
        const next: AppRoute = { view: "workspace" };
        writeHashRoute(next);
        setRoute(next);
      }
    });
  }, []);

  useEffect(() => {
    const onHashChange = () => {
      setRoute(parseHashRoute());
      setProjects(listProjects());
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  const navigate = useCallback((next: AppRoute) => {
    writeHashRoute(next);
    setRoute(next);
    if (next.view === "workspace") setProjects(listProjects());
  }, []);

  const handleOpenProject = useCallback(
    (projectId: string) => {
      setPendingFocusNodeId(null);
      navigate({ view: "canvas", projectId });
    },
    [navigate],
  );

  const handleOpenFocusMode = useCallback(
    (demoPreset?: HeroRemixPreset) => {
      setFocusDemoPreset(demoPreset);
      navigate({ view: "focus", demo: Boolean(demoPreset) });
    },
    [navigate],
  );

  const handleCreateProject = useCallback(
    async (name: string, template: ProjectTemplate, remixPreset?: HeroRemixPreset) => {
      const { meta, projects: next } = await createProject(name, template, remixPreset);
      setProjects(next);
      navigate({ view: "canvas", projectId: meta.id });
    },
    [navigate],
  );

  const handleCreateFromGraph = useCallback(
    async (name: string, nodes: CanvasNode[], edges: CanvasEdge[], accent?: string) => {
      const { meta, projects: next } = await createProjectFromGraph(name, nodes, edges, accent);
      setProjects(next);
      navigate({ view: "canvas", projectId: meta.id });
    },
    [navigate],
  );

  const handleRenameProject = useCallback((id: string, name: string) => {
    const clean = name.trim();
    if (!clean) return;
    setProjects(updateProjectMeta(id, { name: clean, updatedAt: Date.now() }));
    if (useCanvasStore.getState().projectId === id) {
      useCanvasStore.getState().setProjectName(clean);
    }
    void renameProject(id, clean).then(setProjects).catch(() => undefined);
  }, []);

  const handleDuplicateProject = useCallback(
    async (id: string): Promise<DuplicateProjectResult | null> => {
      const st = useCanvasStore.getState();
      let liveWorkspace: PersistedWorkspace | undefined;
      if (st.hydrated && st.projectId === id) {
        liveWorkspace = {
          schema: "altera.workspace.v1",
          graphVersion: 2,
          projectName: st.projectName,
          nodes: settledNodes(st.nodes),
          edges: st.edges,
          groups: st.groups,
          collections: st.collections,
          techniques: st.techniques,
          savedAt: Date.now(),
        };
        workspaceSave.changed(true);
        await workspaceSave.flush().catch(() => undefined);
      }
      const res = await duplicateProject(id, liveWorkspace);
      if (res) setProjects(res.projects);
      return res;
    },
    [],
  );

  const handleDeleteProject = useCallback(async (id: string) => {
    const next = await deleteProject(id);
    setProjects(next);
  }, []);

  const handleBackToWorkspace = useCallback(() => {
    const st = useCanvasStore.getState();
    if (st.hydrated && st.projectId) {
      updateProjectMeta(st.projectId, {
        name: st.projectName,
        nodeCount: st.nodes.length,
        updatedAt: Date.now(),
      });
      workspaceSave.changed(true);
    }
    void workspaceSave
      .flush()
      .catch(() => undefined)
      .finally(() => {
        setProjects(listProjects());
      });
    navigate({ view: "workspace" });
  }, [navigate]);

  const handleSignOut = useCallback(async () => {
    await signOutAuth();
    setUser(null);
  }, []);

  const activeMeta =
    route.view === "canvas" ? projects.find((p) => p.id === route.projectId) : undefined;

  return (
    <>
      <ErrorBoundary>
        <MotionConfig reducedMotion="user">
          <LazyMotion features={domAnimation}>
            <RadixTooltip.Provider>
              {route.view === "fork" ? (
                <AlteraLogoLoader
                  title="正在 Fork 灵感思考轨迹"
                  subtitle="自动脱敏原图与私密文案，正在构建可复用节点骨架…"
                  error={forkError || null}
                  onRetry={() => navigate({ view: "workspace" })}
                  retryLabel="返回工作台"
                />
              ) : route.view === "auth" ? (
                <Suspense fallback={<AlteraLogoLoader title="账号登录" subtitle="正在加载登录页…" />}>
                  <AuthPage
                    onSuccess={(signedInUser) => {
                      setUser(signedInUser);
                      navigate({ view: "workspace" });
                    }}
                    onContinueLocal={() => navigate({ view: "workspace" })}
                  />
                </Suspense>
              ) : route.view === "focus" ? (
                <Suspense fallback={<AlteraLogoLoader title="聚焦混搭模式" subtitle="正在准备 3 步快速混搭…" />}>
                  <FocusWorkspace
                    key={route.demo ? "demo" : "focus"}
                    user={user}
                    demoSession={
                      route.demo ? buildIsolatedDemoFocusState(focusDemoPreset) : undefined
                    }
                    onBack={() => navigate({ view: "workspace" })}
                    onOpenAuth={() => navigate({ view: "auth" })}
                    onOpenInCanvas={async ({ name, nodes, edges, focusNodeId, accent }) => {
                      const { meta, projects: next } = await createProjectFromGraph(
                        name,
                        nodes,
                        edges,
                        accent,
                      );
                      setProjects(next);
                      setPendingFocusNodeId(focusNodeId);
                      navigate({ view: "canvas", projectId: meta.id });
                    }}
                  />
                </Suspense>
              ) : route.view === "workspace" ? (
                <Suspense fallback={<AlteraLogoLoader title="设计工作台" subtitle="正在准备项目列表…" />}>
                  <WorkspaceHome
                    projects={projects}
                    user={user}
                    onOpenProject={handleOpenProject}
                    onOpenFocusMode={handleOpenFocusMode}
                    onCreateProject={handleCreateProject}
                    onCreateFromGraph={handleCreateFromGraph}
                    onRenameProject={handleRenameProject}
                    onDuplicateProject={handleDuplicateProject}
                    onDeleteProject={handleDeleteProject}
                    onOpenAuth={() => navigate({ view: "auth" })}
                    onSignOut={handleSignOut}
                  />
                </Suspense>
              ) : (
                <ReactFlowProvider>
                  <WorkspaceShell
                    projectId={route.projectId}
                    projectFallbackName={activeMeta?.name}
                    focusNodeId={pendingFocusNodeId}
                    user={user}
                    onBackToWorkspace={handleBackToWorkspace}
                    onOpenFocusMode={() => handleOpenFocusMode()}
                    onOpenAuth={() => navigate({ view: "auth" })}
                    onSignOut={() => void handleSignOut()}
                  />
                </ReactFlowProvider>
              )}
            </RadixTooltip.Provider>
          </LazyMotion>
        </MotionConfig>
      </ErrorBoundary>
      <ConfirmDialogHost />
    </>
  );
}
