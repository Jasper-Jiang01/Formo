import * as RadixTooltip from "@radix-ui/react-tooltip";
import { useCallback, useEffect } from "react";
import { CanvasViewport } from "@/canvas/CanvasViewport.tsx";
import { BottomDock } from "@/components/chrome/BottomDock.tsx";
import { LeftRail } from "@/components/chrome/LeftRail.tsx";
import { ModelSettingsDialog } from "@/components/chrome/ModelSettingsDialog.tsx";
import { Topbar } from "@/components/chrome/Topbar.tsx";
import { NodeEditDialog } from "@/components/nodes/NodeEditDialog.tsx";
import { useCanvasStore } from "@/store/canvasStore.ts";

export function App() {
  const fitView = useCanvasStore((s) => s.fitView);
  const undo = useCanvasStore((s) => s.undo);
  const redo = useCanvasStore((s) => s.redo);
  const deleteSelected = useCanvasStore((s) => s.deleteSelected);
  const toast = useCanvasStore((s) => s.toast);

  const handleFit = useCallback(() => {
    fitView(window.innerWidth, window.innerHeight);
  }, [fitView]);

  useEffect(() => {
    handleFit();
  }, [handleFit]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest("input,textarea")) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if (e.key === "Backspace" || e.key === "Delete") {
        deleteSelected();
      } else if (e.key.toLowerCase() === "f") {
        handleFit();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [undo, redo, deleteSelected, handleFit]);

  return (
    <RadixTooltip.Provider>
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
    </RadixTooltip.Provider>
  );
}
