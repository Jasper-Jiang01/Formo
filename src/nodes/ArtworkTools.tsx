import { Blend, Dices, Frame, Orbit } from "lucide-react";
import { useDesktopCanvas } from "@/canvas/useDesktopCanvas.ts";
import type { CanvasNode } from "@core/types.ts";
import { useCanvasStore } from "@/store/canvasStore.ts";

const tools = [
  ["mutation", Dices, "生成变体"],
  ["material", Orbit, "换材质"],
  ["mix", Blend, "加入混搭"],
  ["mockup", Frame, "制作样机"],
] as const;

export function ArtworkTools({ node, image }: { node: CanvasNode; image: boolean }) {
  const desktop = useDesktopCanvas();
  const create = useCanvasStore((state) => state.createFromSources);
  if (!desktop || node.disabled || node.status === "running" || (node.stale && !node.editLink?.retainedDirection)) return null;
  return (
    <>
      {tools.map(([kind, Icon, label]) => {
        if ((kind === "material" && !image) || (kind === "mix" && node.kind === "mix") ||
            (kind === "mutation" && node.kind === "generate")) return null;
        return (
          <button key={kind} type="button" title={label} aria-label={label}
            className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-ink-2 hover:bg-fill-hover hover:text-ink"
            onClick={() => create(kind, [node.id])}>
            <Icon size={15}/>{kind === "mockup" && "样机"}
          </button>
        );
      })}
    </>
  );
}
