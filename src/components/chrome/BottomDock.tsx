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
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [assistantDocked, setAssistantDocked] = useState(false);
  const running = useCanvasStore((s) =>
    contentNodes(s.nodes).some((n) => n.status === "running"),
  );

  return (
    <>
      {!starting && (
        <CanvasControls
          onFit={onFit}
          revealed={revealed}
          assistantOpen={assistantOpen}
          assistantDocked={assistantDocked}
          assistantRunning={running}
          onToggleAssistant={() => setAssistantOpen((v) => !v)}
        />
      )}
      <AssistantPanel
        open={assistantOpen}
        docked={assistantDocked}
        onOpenChange={setAssistantOpen}
        onDockedChange={setAssistantDocked}
      />
    </>
  );
}
