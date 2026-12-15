import * as RadixTooltip from "@radix-ui/react-tooltip";
import { ReactFlowProvider, useReactFlow } from "@xyflow/react";
import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { getAuthSession, onAuthChange, signOutAuth, type AuthUser } from "@core/auth.ts";
import {
  createProject,
  deleteProject,
  duplicateProject,
  listProjects,
  updateProjectMeta,
  type ProjectMeta,
  type ProjectTemplate,
} from "@core/projects.ts";
import { CanvasViewport } from "@/canvas/CanvasViewport.tsx";
import { AuthPage } from "@/components/auth/AuthPage.tsx";
import { BottomDock } from "@/components/chrome/BottomDock.tsx";
import { LeftRail } from "@/components/chrome/LeftRail.tsx";
import { ImageApproval, MixPanel, ReviewDialog } from "@/components/chrome/CanvasPanels.tsx";
import { Topbar } from "@/components/chrome/Topbar.tsx";
import { ErrorBoundary } from "@/components/ui/ErrorBoundary.tsx";
import { WorkspaceHome } from "@/components/workspace/WorkspaceHome.tsx";
import { watchPageLifecycle } from "@/store/autosave.ts";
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
  user,
  onBackToWorkspace,
  onOpenAuth,
  onSignOut,
}: {
  projectId: string;
  projectFallbackName?: string;
  user: AuthUser | null;
  onBackToWorkspace: () => void;
  onOpenAuth: () => void;
  onSignOut: () => void;
}) {
  const { fitView } = useReactFlow();
  const imageEdit = useCanvasStore((s) => s.imageEdit);
  const editing = useCanvasStore((s) => s.editingNodeId !== null);
  const settingsOpen = useCanvasStore((s) => s.settingsOpen);
  const hydrated = useCanvasStore((s) => s.hydrated);
  const saveError = useCanvasStore((s) => s.saveError);
  const undo = useCanvasStore((s) => s.undo);
  const redo = useCanvasStore((s) => s.redo);
  const deleteSelected = useCanvasStore((s) => s.deleteSelected);
  const setToolMode = useCanvasStore((s) => s.setToolMode);
  const focusPromptBar = useCanvasStore((s) => s.focusPromptBar);
  const openProject = useCanvasStore((s) => s.openProject);
  const toast = useCanvasStore((s) => s.toast);
  const toastAction = useCanvasStore((s) => s.toastAction);

  useEffect(() => {
    void openProject(projectId, projectFallbackName);
  }, [openProject, projectId, projectFallbackName]);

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
    void fitView({ padding: 0.22, maxZoom: 1, duration: 240 });
  }, [fitView]);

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
      } else if (e.ctrlKey || e.metaKey || e.altKey) return;
      else if (e.key === "Backspace" || e.key === "Delete") {
        deleteSelected();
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

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [undo, redo, deleteSelected, handleFit, setToolMode, focusPromptBar]);

  if (!hydrated)
    return (
      <div role="status" className="grid h-screen place-content-center bg-canvas text-ink">
        {saveError || "正在恢复画布…"}
        {saveError && (
          <button onClick={() => void openProject(projectId, projectFallbackName)}>重试恢复</button>
        )}
      </div>
    );

  return (
    <div className="h-screen w-screen overflow-hidden bg-canvas text-ink">
      <Topbar
        onFit={handleFit}
        onBackToWorkspace={onBackToWorkspace}
        user={user}
        onOpenAuth={onOpenAuth}
        onSignOut={onSignOut}
      />
      <LeftRail />
      <CanvasViewport />
      <BottomDock onFit={handleFit} />
      <Suspense fallback={null}>
        {imageEdit && <PrecisionEditor session={imageEdit} />}
        {editing && <NodeEditDialog />}
        {settingsOpen && <ModelSettingsDialog />}
      </Suspense>

      <MixPanel />
      <ImageApproval />
      <ReviewDialog />
      {saveError && (
        <div role="alert" className="fixed top-14 left-4 z-50 bg-surface p-2 text-rose-400">
          {saveError}
          <button className="ml-3 text-ink underline" onClick={() => void workspaceSave.retry()}>
            重试保存
          </button>
        </div>
      )}
      {toast && (
        <div
          role="status"
          className="altera-toast-enter fixed top-[66px] left-1/2 z-[80] flex -translate-x-1/2 items-center gap-2.5 rounded-full border border-accent-bright/40 bg-[#222634]/95 px-4 py-2 text-xs font-medium text-ink shadow-2xl backdrop-blur-xl"
        >
          <span>{toast}</span>
          {toastAction && (
            <button
              type="button"
              onClick={toastAction.onClick}
              className="rounded-full bg-[#eeeeec] px-2.5 py-0.5 text-[11.5px] font-medium text-[#141413] transition hover:opacity-90"
            >
              {toastAction.label}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

type AppRoute =
  | { view: "workspace" }
  | { view: "auth" }
  | { view: "canvas"; projectId: string };

function parseHashRoute(): AppRoute {
  if (typeof window === "undefined") return { view: "workspace" };
  const hash = window.location.hash.replace(/^#/, "");
  if (hash === "/login" || hash === "/auth") return { view: "auth" };
  const match = hash.match(/^\/project\/([^/?#]+)/);
  if (match?.[1]) return { view: "canvas", projectId: decodeURIComponent(match[1]) };
  return { view: "workspace" };
}

function writeHashRoute(route: AppRoute) {
  if (typeof window === "undefined") return;
  const target =
    route.view === "auth"
      ? "#/login"
      : route.view === "canvas"
        ? `#/project/${encodeURIComponent(route.projectId)}`
        : "#/";
  if (window.location.hash !== target) {
    window.location.hash = target;
  }
}

export function App() {
  const [route, setRoute] = useState<AppRoute>(() => parseHashRoute());
  const [projects, setProjects] = useState<ProjectMeta[]>(() => listProjects());
  const [user, setUser] = useState<AuthUser | null>(null);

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
      navigate({ view: "canvas", projectId });
    },
    [navigate],
  );

  const handleCreateProject = useCallback(
    async (name: string, template: ProjectTemplate) => {
      const { meta, projects: next } = await createProject(name, template);
      setProjects(next);
      navigate({ view: "canvas", projectId: meta.id });
    },
    [navigate],
  );

  const handleRenameProject = useCallback((id: string, name: string) => {
    setProjects(updateProjectMeta(id, { name, updatedAt: Date.now() }));
    if (useCanvasStore.getState().projectId === id) {
      useCanvasStore.getState().setProjectName(name);
    }
  }, []);

  const handleDuplicateProject = useCallback(async (id: string) => {
    const res = await duplicateProject(id);
    if (res) setProjects(res.projects);
  }, []);

  const handleDeleteProject = useCallback(async (id: string) => {
    const next = await deleteProject(id);
    setProjects(next);
  }, []);

  const handleBackToWorkspace = useCallback(() => {
    void workspaceSave.flush().catch(() => undefined);
    navigate({ view: "workspace" });
  }, [navigate]);

  const handleSignOut = useCallback(async () => {
    await signOutAuth();
    setUser(null);
  }, []);

  const activeMeta =
    route.view === "canvas" ? projects.find((p) => p.id === route.projectId) : undefined;

  return (
    <ErrorBoundary>
      <RadixTooltip.Provider>
        {route.view === "auth" ? (
          <AuthPage
            onSuccess={(signedInUser) => {
              setUser(signedInUser);
              navigate({ view: "workspace" });
            }}
            onContinueLocal={() => navigate({ view: "workspace" })}
          />
        ) : route.view === "workspace" ? (
          <WorkspaceHome
            projects={projects}
            user={user}
            onOpenProject={handleOpenProject}
            onCreateProject={handleCreateProject}
            onRenameProject={handleRenameProject}
            onDuplicateProject={handleDuplicateProject}
            onDeleteProject={handleDeleteProject}
            onOpenAuth={() => navigate({ view: "auth" })}
            onSignOut={handleSignOut}
          />
        ) : (
          <ReactFlowProvider>
            <WorkspaceShell
              projectId={route.projectId}
              projectFallbackName={activeMeta?.name}
              user={user}
              onBackToWorkspace={handleBackToWorkspace}
              onOpenAuth={() => navigate({ view: "auth" })}
              onSignOut={() => void handleSignOut()}
            />
          </ReactFlowProvider>
        )}
      </RadixTooltip.Provider>
    </ErrorBoundary>
  );
}
