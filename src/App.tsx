import * as RadixTooltip from "@radix-ui/react-tooltip";
import { ReactFlowProvider, useReactFlow } from "@xyflow/react";
import { lazy, Suspense, useCallback, useEffect } from "react";
import { CanvasViewport } from "@/canvas/CanvasViewport.tsx";
import { BottomDock } from "@/components/chrome/BottomDock.tsx";
import { LeftRail } from "@/components/chrome/LeftRail.tsx";
import { ImageApproval, MixPanel, ReviewDialog } from "@/components/chrome/CanvasPanels.tsx";
import { Topbar } from "@/components/chrome/Topbar.tsx";
import { ErrorBoundary } from "@/components/ui/ErrorBoundary.tsx";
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

function WorkspaceShell() {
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
  const hydrateFromStorage = useCanvasStore((s) => s.hydrateFromStorage);
  const toast = useCanvasStore((s) => s.toast);
  const toastAction = useCanvasStore((s) => s.toastAction);

  useEffect(() => {
    void hydrateFromStorage();
  }, [hydrateFromStorage]);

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
        {saveError && <button onClick={() => void hydrateFromStorage()}>重试恢复</button>}
      </div>
    );

  return (
    <div className="h-screen w-screen overflow-hidden bg-canvas text-ink">
      <Topbar onFit={handleFit} />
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
          className="fixed top-[66px] left-1/2 z-[80] flex -translate-x-1/2 items-center gap-2.5 rounded-full border border-accent-bright/40 bg-[#222634]/95 px-4 py-2 text-xs font-medium text-ink shadow-2xl backdrop-blur-xl"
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

export function App() {
  return (
    <ErrorBoundary>
      <RadixTooltip.Provider>
        <ReactFlowProvider>
          <WorkspaceShell />
        </ReactFlowProvider>
      </RadixTooltip.Provider>
    </ErrorBoundary>
  );
}
