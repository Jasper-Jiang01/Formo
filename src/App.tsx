import * as RadixTooltip from "@radix-ui/react-tooltip";
import { ReactFlowProvider, useReactFlow } from "@xyflow/react";
import { lazy, Suspense, useCallback, useEffect } from "react";
import { CanvasViewport } from "@/canvas/CanvasViewport.tsx";
import { BottomDock } from "@/components/chrome/BottomDock.tsx";
import { LeftRail } from "@/components/chrome/LeftRail.tsx";
import { Topbar } from "@/components/chrome/Topbar.tsx";
import { ErrorBoundary } from "@/components/ui/ErrorBoundary.tsx";
import { useCanvasStore } from "@/store/canvasStore.ts";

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
  const crossMix = useCanvasStore((s) => s.crossMix);
  const composeCrossBranchMix = useCanvasStore((s) => s.composeCrossBranchMix);
  const clearCrossMix = useCanvasStore((s) => s.clearCrossMix);
  const toast = useCanvasStore((s) => s.toast);

  useEffect(() => {
    void hydrateFromStorage();
  }, [hydrateFromStorage]);

  const handleFit = useCallback(() => {
    void fitView({ padding: 0.16, maxZoom: 1, duration: 240 });
  }, [fitView]);

  useEffect(() => {
    let prevModeBeforeSpace: "select" | "pan" | null = null;

    const onKeyDown = (e: KeyboardEvent) => {
      const state = useCanvasStore.getState();
      if (
        !state.hydrated ||
        state.editingNodeId !== null ||
        state.settingsOpen ||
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
        {editing && <NodeEditDialog />}
        {settingsOpen && <ModelSettingsDialog />}
      </Suspense>

      {/* Cross-Branch Remix Floating Bar */}
      {crossMix.color && crossMix.layout && crossMix.color.nodeId !== crossMix.layout.nodeId && (
        <div className="altera-glass fixed top-[66px] left-1/2 z-40 flex -translate-x-1/2 items-center gap-2.5 rounded-2xl border border-accent-bright/45 px-3.5 py-2 text-xs text-ink shadow-2xl">
          <span className="text-ink-2">
            跨分支组合：借{" "}
            <strong className="text-accent-bright">
              #{crossMix.color.nodeId}-{crossMix.color.label}
            </strong>{" "}
            配色 + 留{" "}
            <strong className="text-jade">
              #{crossMix.layout.nodeId}-{crossMix.layout.label}
            </strong>{" "}
            版式
          </span>
          <button
            type="button"
            onClick={composeCrossBranchMix}
            className="rounded-xl bg-primary px-3 py-1 font-medium text-primary-foreground transition hover:opacity-90"
          >
            生成组合稿 D
          </button>
          <button
            type="button"
            onClick={clearCrossMix}
            className="rounded-lg px-2 py-1 text-muted transition hover:bg-fill-hover hover:text-ink"
          >
            取消
          </button>
        </div>
      )}

      {saveError && (
        <div role="alert" className="fixed top-14 left-4 z-50 bg-surface p-2 text-rose-400">
          {saveError}
        </div>
      )}
      {toast && (
        <div
          role="status"
          className="pointer-events-none fixed top-[66px] left-1/2 z-50 -translate-x-1/2 rounded-full border border-accent-bright/40 bg-[#222634]/95 px-4 py-2 text-xs font-medium text-ink shadow-2xl backdrop-blur-xl"
        >
          {toast}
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
