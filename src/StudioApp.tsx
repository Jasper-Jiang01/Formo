import * as RadixTooltip from "@radix-ui/react-tooltip";
import { domAnimation, LazyMotion, MotionConfig } from "motion/react";
import { storedWorkspaceOwner, workspaceOwner } from "@core/workspaceScope.ts";
import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import {
  hasOidcCallbackParams,
  getAuthSession,
  isAuthConfigured,
  onAuthChange,
  signOutAuth,
  type AuthUser,
} from "@core/auth.ts";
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
import type { CanvasEdge, CanvasNode } from "@core/types.ts";
import { buildIsolatedDemoFocusState } from "@core/focusMode.ts";
import { AlteraLogoLoader } from "@/components/ui/AlteraLogoLoader.tsx";
import { ConfirmDialogHost } from "@/components/ui/ConfirmDialog.tsx";

const AuthPage = lazy(() =>
  import("@/components/auth/AuthPage.tsx").then((m) => ({ default: m.AuthPage })),
);
const WorkspaceHome = lazy(() =>
  import("@/components/workspace/WorkspaceHome.tsx").then((m) => ({ default: m.WorkspaceHome })),
);
const FocusWorkspace = lazy(() =>
  import("@/components/workspace/FocusWorkspace.tsx").then((m) => ({ default: m.FocusWorkspace })),
);
const CanvasWorkspace = lazy(() =>
  import("@/canvas/WorkspaceShell.tsx").then((m) => ({ default: m.CanvasWorkspace })),
);

export type StudioRoute =
  | { view: "workspace" }
  | { view: "focus"; demo?: boolean }
  | { view: "auth" }
  | { view: "canvas"; projectId: string }
  | { view: "fork"; shareId: string };

export function parseStudioHashRoute(): StudioRoute | null {
  if (typeof window === "undefined") return null;
  if (hasOidcCallbackParams()) return { view: "auth" };
  const hash = window.location.hash.replace(/^#/, "");
  if (hash === "/login" || hash === "/auth") return { view: "auth" };
  if (hash === "/workspace" || hash === "/studio" || hash === "/app") return { view: "workspace" };
  if (hash === "/focus") return { view: "focus" };
  if (hash === "/demo") return { view: "focus", demo: true };
  const forkMatch = hash.match(/^\/fork\/([a-f0-9]{32})/i);
  if (forkMatch?.[1]) return { view: "fork", shareId: forkMatch[1] };
  const match = hash.match(/^\/project\/([^/?#]+)/);
  if (match?.[1]) return { view: "canvas", projectId: decodeURIComponent(match[1]) };
  return null;
}

function writeStudioHashRoute(route: StudioRoute) {
  if (typeof window === "undefined") return;
  const target =
    route.view === "workspace"
      ? "#/workspace"
      : route.view === "auth"
        ? "#/login"
        : route.view === "focus"
          ? route.demo
            ? "#/demo"
            : "#/focus"
          : route.view === "canvas"
            ? `#/project/${encodeURIComponent(route.projectId)}`
            : `#/fork/${route.shareId}`;
  if (window.location.hash !== target) {
    window.location.hash = target;
  }
}

export function StudioApp({ initialRoute }: { initialRoute: StudioRoute }) {
  const [route, setRoute] = useState<StudioRoute>(initialRoute);
  const [startId, setStartId] = useState<string | null>(null);
  const dismissStart = useCallback(() => setStartId(null), []);
  useEffect(() => {
    if (route.view !== "canvas") dismissStart();
  }, [route.view, dismissStart]);

  const authRequired = isAuthConfigured();
  const [projects, setProjects] = useState<ProjectMeta[]>(() => listProjects());
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authChecked, setAuthChecked] = useState<boolean>(
    () => !authRequired || hasOidcCallbackParams(),
  );
  const [forkError, setForkError] = useState("");
  const [focusDemoPreset, setFocusDemoPreset] = useState<HeroRemixPreset | undefined>(() =>
    initialRoute.view === "focus" && initialRoute.demo
      ? { colorId: "sunset", layoutId: "editorial" }
      : undefined,
  );
  const [pendingFocusNodeId, setPendingFocusNodeId] = useState<number | null>(null);

  useEffect(() => {
    setRoute(initialRoute);
    if (initialRoute.view === "workspace") setProjects(listProjects());
    if (initialRoute.view === "focus" && initialRoute.demo) {
      setFocusDemoPreset((prev) => prev ?? { colorId: "sunset", layoutId: "editorial" });
    }
  }, [initialRoute]);

  useEffect(() => {
    if (route.view !== "fork") return;
    let cancelled = false;
    setForkError("");
    const controller = new AbortController();
    void Promise.all([import("@core/shareApi.ts"), import("@core/forkTrajectory.ts")])
      .then(async ([{ loadShare }, { buildWorkspaceFromShare }]) => {
        const example = await loadShare(route.shareId, controller.signal);
        if (cancelled) return;
        const { nodes, edges } = buildWorkspaceFromShare(example.recipe);
        const accent = example.recipe.directions[0]?.accent || "#6247EF";
        let name = "Fork 灵感思路";
        try {
          const key = "altera_fork_name_" + route.shareId;
          name = sessionStorage.getItem(key)?.trim().slice(0, 64) || name;
          sessionStorage.removeItem(key);
        } catch {
          // Direct fork links also work without session storage.
        }
        const { meta, projects: next } = await createProjectFromGraph(name, nodes, edges, accent);
        if (cancelled) return;
        setProjects(next);
        writeStudioHashRoute({ view: "canvas", projectId: meta.id });
        setRoute({ view: "canvas", projectId: meta.id });
        const { useCanvasStore } = await import("@/store/canvasStore.ts");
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
    let switching = false;
    const syncAccount = (nextUser: AuthUser | null) => {
      if (switching) return;
      if (storedWorkspaceOwner() !== workspaceOwner) {
        switching = true;
        // Recreate the store and undo stack only after saving in the old namespace.
        void import("@/store/canvasStore.ts").then(async ({ workspaceSave, checkpointCurrentWorkspace }) => {
          await workspaceSave.retry();
          if (workspaceSave.isDirty() && !checkpointCurrentWorkspace()) {
            switching = false;
            return; // The canvas shows the failure and the unload guard stays active.
          }
          window.history.replaceState(null, "", nextUser ? "#/workspace" : "#/login");
          window.location.reload();
        });
        return;
      }
      setUser(nextUser);
      setAuthChecked(true);
      const currentRoute = parseStudioHashRoute();
      if (nextUser && currentRoute?.view === "auth") {
        const next: StudioRoute = { view: "workspace" };
        writeStudioHashRoute(next);
        setRoute(next);
      } else if (
        !nextUser &&
        authRequired &&
        currentRoute?.view !== "auth" &&
        !(currentRoute?.view === "focus" && currentRoute.demo)
      ) {
        const next: StudioRoute = { view: "auth" };
        writeStudioHashRoute(next);
        setRoute(next);
      }
    };
    if (!hasOidcCallbackParams()) void getAuthSession().then(syncAccount);
    return onAuthChange(syncAccount);
  }, [authRequired]);

  const navigate = useCallback((next: StudioRoute) => {
    writeStudioHashRoute(next);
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
      setStartId(template === "blank" ? meta.id : null);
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
    void import("@/store/canvasStore.ts")
      .then(({ useCanvasStore }) => {
        if (useCanvasStore.getState().projectId === id) {
          useCanvasStore.getState().setProjectName(clean);
        }
      })
      .catch(() => undefined);
    void renameProject(id, clean)
      .then(setProjects)
      .catch(() => undefined);
  }, []);

  const handleDuplicateProject = useCallback(
    async (id: string): Promise<DuplicateProjectResult | null> => {
      let liveWorkspace: PersistedWorkspace | undefined;
      try {
        const { useCanvasStore, workspaceSave } = await import("@/store/canvasStore.ts");
        const st = useCanvasStore.getState();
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
      } catch {
        // Store not loaded yet; duplicate directly from IndexedDB.
      }
      const res = await duplicateProject(id, liveWorkspace);
      if (res) setProjects(res.projects);
      return res;
    },
    [],
  );

  const handleDeleteProject = useCallback(async (id: string) => {
    try {
      const { useCanvasStore, workspaceSave } = await import("@/store/canvasStore.ts");
      await workspaceSave.flush().catch(() => undefined);
      if (useCanvasStore.getState().projectId === id) {
        useCanvasStore.setState({ hydrated: false });
      }
    } catch {
      // Store not loaded yet.
    }
    const next = await deleteProject(id);
    setProjects(next);
  }, []);

  const handleBackToWorkspace = useCallback(() => {
    void import("@/store/canvasStore.ts").then(async ({ workspaceSave }) => {
      await workspaceSave.retry();
      if (!workspaceSave.isDirty()) navigate({ view: "workspace" });
    });
  }, [navigate]);

  const handleSignOut = useCallback(async () => {
    await signOutAuth();
    setUser(null);
    if (authRequired) {
      writeStudioHashRoute({ view: "auth" });
      setRoute({ view: "auth" });
    }
  }, [authRequired]);

  const activeMeta =
    route.view === "canvas" ? projects.find((p) => p.id === route.projectId) : undefined;
  const isGuestDemo = route.view === "focus" && Boolean(route.demo);
  const mustLogin = authRequired && !user && !isGuestDemo;
  const goLanding = useCallback(() => {
    if (typeof window !== "undefined") {
      window.location.hash = "";
    }
  }, []);

  return (
    <>
      <MotionConfig reducedMotion="user">
        <LazyMotion features={domAnimation}>
          <RadixTooltip.Provider>
            {authRequired && !authChecked ? (
              <AlteraLogoLoader title="正在校验登录状态" subtitle="请稍候…" />
            ) : mustLogin || route.view === "auth" ? (
              <Suspense fallback={<AlteraLogoLoader title="账号登录" subtitle="正在加载登录页…" />}>
                <AuthPage
                  onSuccess={(signedInUser) => {
                    setUser(signedInUser);
                    setAuthChecked(true);
                    navigate({ view: "workspace" });
                  }}
                  onContinueLocal={authRequired ? goLanding : () => navigate({ view: "workspace" })}
                />
              </Suspense>
            ) : route.view === "fork" ? (
              <AlteraLogoLoader
                title="正在 Fork 灵感思考轨迹"
                subtitle="自动脱敏原图与私密文案，正在构建可复用节点骨架…"
                error={forkError || null}
                onRetry={() => navigate({ view: "workspace" })}
                retryLabel="返回工作台"
              />
            ) : route.view === "focus" ? (
              <Suspense
                fallback={
                  <AlteraLogoLoader title="聚焦混搭模式" subtitle="正在准备 3 步快速混搭…" />
                }
              >
                <FocusWorkspace
                  key={route.demo ? "demo" : "focus"}
                  user={user}
                  demoSession={
                    route.demo ? buildIsolatedDemoFocusState(focusDemoPreset) : undefined
                  }
                  onBack={() => (authRequired && !user ? goLanding() : navigate({ view: "workspace" }))}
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
              <Suspense
                fallback={<AlteraLogoLoader title="设计工作台" subtitle="正在准备项目列表…" />}
              >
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
              <Suspense
                fallback={
                  <AlteraLogoLoader
                    title={activeMeta?.name || "正在打开画布"}
                    subtitle="正在加载节点画布引擎…"
                  />
                }
              >
                <CanvasWorkspace
                  showStart={startId === route.projectId}
                  onDismissStart={dismissStart}
                  projectId={route.projectId}
                  projectFallbackName={activeMeta?.name}
                  focusNodeId={pendingFocusNodeId}
                  user={user}
                  onBackToWorkspace={handleBackToWorkspace}
                  onOpenFocusMode={() => handleOpenFocusMode()}
                  onOpenAuth={() => navigate({ view: "auth" })}
                  onSignOut={() => void handleSignOut()}
                />
              </Suspense>
            )}
          </RadixTooltip.Provider>
        </LazyMotion>
      </MotionConfig>
      <ConfirmDialogHost />
    </>
  );
}
