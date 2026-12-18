import { useState } from "react";
import { useCanvasStore } from "@/store/canvasStore.ts";
import { contentNodes } from "@/store/positions.ts";
import { AssistantPanel } from "./AssistantPanel.tsx";
import { CanvasControls } from "./CanvasControls.tsx";

interface BottomDockProps {
  starting?: boolean;
  onFit: () => void;
}

export function BottomDock({ onFit, starting = false }: BottomDockProps) {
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
