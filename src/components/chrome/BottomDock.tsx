import { CanvasActions } from "./CanvasActions.tsx";
import { useDesktopCanvas } from "@/canvas/useDesktopCanvas.ts";
import { useState } from "react";
import { useCanvasStore } from "@/store/canvasStore.ts";
import { contentNodes } from "@/store/positions.ts";
import { AssistantPanel } from "./AssistantPanel.tsx";
import { CanvasControls } from "./CanvasControls.tsx";

interface BottomDockProps {
  starting?: boolean;
  revealed?: boolean;
  onFit: () => void;
}

export function BottomDock({ onFit, starting = false, revealed = true }: BottomDockProps) {
  const desktop = useDesktopCanvas();
  const projectId = useCanvasStore((s) => s.projectId);
  const focusAssistant = useCanvasStore((s) => s.focusPromptBar);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [assistantDocked, setAssistantDocked] = useState(false);
  const running = useCanvasStore((s) =>
    contentNodes(s.nodes).some((n) => n.status === "running"),
  );

  return (
    <>
      <CanvasControls
        starting={starting}
        onFit={onFit}
        revealed={revealed}
        assistantOpen={assistantOpen}
        assistantDocked={assistantDocked}
        assistantRunning={running}
        onToggleAssistant={assistantOpen ? () => setAssistantOpen(false) : focusAssistant}
      />
      {desktop && !starting && revealed && !assistantOpen && <CanvasActions />}
      <AssistantPanel
        key={projectId}
        open={assistantOpen}
        docked={assistantDocked}
        onOpenChange={setAssistantOpen}
        onDockedChange={setAssistantDocked}
      />
    </>
  );
}
