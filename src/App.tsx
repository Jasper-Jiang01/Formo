import * as RadixTooltip from "@radix-ui/react-tooltip";
import { ReactFlowProvider, useReactFlow } from "@xyflow/react";
import { useCallback, useEffect } from "react";
import { CanvasViewport } from "@/canvas/CanvasViewport.tsx";
import { BottomDock } from "@/components/chrome/BottomDock.tsx";
import { LeftRail } from "@/components/chrome/LeftRail.tsx";
import { ModelSettingsDialog } from "@/components/chrome/ModelSettingsDialog.tsx";
import { Topbar } from "@/components/chrome/Topbar.tsx";
import { NodeEditDialog } from "@/components/nodes/NodeEditDialog.tsx";
import { useCanvasStore } from "@/store/canvasStore.ts";

function WorkspaceShell() {
  const { fitView } = useReactFlow();
  const undo = useCanvasStore((s) => s.undo);
  const redo = useCanvasStore((s) => s.redo);
  const deleteSelected = useCanvasStore((s) => s.deleteSelected);
  const setToolMode = useCanvasStore((s) => s.setToolMode);
  const toast = useCanvasStore((s) => s.toast);

  const handleFit = useCallback(() => {
    void fitView({ padding: 0.16, maxZoom: 1, duration: 240 });
  }, [fitView]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest("input,textarea,[contenteditable='true']")) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if (e.key === "Backspace" || e.key === "Delete") {
        deleteSelected();
      } else if (e.key.toLowerCase() === "f") {
        handleFit();
      } else if (e.key.toLowerCase() === "v") {
        setToolMode("select");
      } else if (e.key.toLowerCase() === "h") {
        setToolMode("pan");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [undo, redo, deleteSelected, handleFit, setToolMode]);

  return (
    <div className="h-screen w-screen overflow-hidden bg-canvas text-ink">
      <Topbar onFit={handleFit} />
      <LeftRail />
      <CanvasViewport />
      <BottomDock onFit={handleFit} />
      <NodeEditDialog />
      <ModelSettingsDialog />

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
    <RadixTooltip.Provider>
      <ReactFlowProvider>
        <WorkspaceShell />
      </ReactFlowProvider>
    </RadixTooltip.Provider>
  );
}
