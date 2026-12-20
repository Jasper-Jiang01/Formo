import { useDesktopCanvas } from "@/canvas/useDesktopCanvas.ts";
import { useViewport } from "@xyflow/react";
import {
  Aperture, ArrowUpRight, Dices, Hand, Image, Layers, LayoutGrid,
  MousePointer2, Orbit, Palette, Plus, Type,
} from "lucide-react";
import { useEffect, useRef } from "react";
import { Tooltip } from "@/components/ui/Tooltip.tsx";
import { useCanvasStore } from "@/store/canvasStore.ts";
import { photos } from "@/website/websiteImages.ts";
import "./canvas-start.css";

function ReferencePreview() {
  return (
    <span className="start-preview start-photos" aria-hidden="true">
      <img src={photos.mountain} alt="" draggable={false} />
      <img src={photos.flower} alt="" draggable={false} />
    </span>
  );
}

function BriefPreview() {
  return (
    <span className="start-preview start-brief" aria-hidden="true">
      <b>月球漫游</b>
      <small>LUNAR WALK   /   2026</small>
    </span>
  );
}

function TemplatePreview() {
  return (
    <span className="start-preview start-posters" aria-hidden="true">
      <span className="start-poster start-live">
        <img src={photos.bloom} alt="" draggable={false} />
        <small>FORMO / LIVE</small>
        <ArrowUpRight />
        <span>OPEN DAY</span>
        <b>展览计划</b>
        <strong>周六 14:00　/　城市展厅</strong>
      </span>
      <span className="start-poster start-invite">
        <b>展览计划</b>
        <Orbit />
        <small>OPEN DAY / 2026</small>
        <img src={photos.bloom} alt="" draggable={false} />
        <strong>14:00</strong>
        <span>周六<br />城市展厅</span>
      </span>
      <span className="start-poster start-day">
        <strong>OPEN<br />DAY</strong>
        <ArrowUpRight />
        <img src={photos.flower} alt="" draggable={false} />
        <b>展览计划</b>
        <small>周六　14:00　/　城市展厅</small>
        <Aperture />
      </span>
    </span>
  );
}

function StartViewport() {
  const { x, y, zoom } = useViewport();
  return (
    <div
      className="start-grid"
      style={{
        backgroundPosition: `${x}px ${y}px`,
        backgroundSize: `${1920 * zoom}px ${1180 * zoom}px`,
      }}
    />
  );
}

interface CanvasStartProps {
  onDismiss: () => void;
  revealed?: boolean;
}

export function CanvasStart({ onDismiss, revealed = true }: CanvasStartProps) {
  const desktop = useDesktopCanvas();
  const input = useRef<HTMLInputElement>(null);
  const nodeCount = useCanvasStore((s) => s.nodes.length);
  const initialNodeCount = useRef(nodeCount);
  const addedNode = useCanvasStore((s) => desktop || s.lastAddedNode?.assistant ? s.lastAddedNode : null);
  const initialAddedNode = useRef(addedNode);
  const tool = useCanvasStore((s) => s.toolMode);
  const setTool = useCanvasStore((s) => s.setToolMode);
  const add = useCanvasStore((s) => s.addNode);
  const toggleDrawer = useCanvasStore((s) => s.toggleDrawer);
  const tab = useCanvasStore((s) => s.drawerOpen && s.drawerTab);

  useEffect(() => {
    if (nodeCount !== initialNodeCount.current ||
        (addedNode && addedNode !== initialAddedNode.current)) onDismiss();
  }, [nodeCount, addedNode, onDismiss]);

  function writeBrief() {
    const state = useCanvasStore.getState();
    const existingBrief = state.nodes.find((node) => node.kind === "brief");
    const briefId = existingBrief?.id ?? add("brief");
    const latest = useCanvasStore.getState();
    const briefNode = latest.nodes.find((n) => n.id === briefId);
    const hasConnectedGen = latest.edges.some(
      (e) =>
        e.from === briefId &&
        latest.nodes.some((n) => n.id === e.to && n.kind === "generate"),
    );
    if (briefNode && !hasConnectedGen) {
      latest.addNodeConnected(
        briefId,
        "generate",
        briefNode.x + Math.max(briefNode.width || 380, 380) + 96,
        briefNode.y,
      );
    }
    useCanvasStore.getState().selectNode(briefId);
    onDismiss();
  }

  const upload = () => input.current?.click();
  const templates = () => toggleDrawer(tab !== "techniques", "techniques");
  const briefTool = { label: "添加需求", Icon: Type, run: writeBrief };
  const imageTool = { label: "导入主图", Icon: Image, run: upload };
  const tools: { label: string; Icon: typeof Plus; run: () => void; active?: boolean }[] = [
    { label: "添加节点", Icon: Plus, run: () => toggleDrawer(tab !== "nodes", "nodes") },
    { label: "选择模式", Icon: MousePointer2, run: () => setTool("select"), active: tool === "select" },
    { label: "抓手模式", Icon: Hand, run: () => setTool("pan"), active: tool === "pan" },
    ...(desktop ? [imageTool, briefTool] : [briefTool, imageTool]),
    { label: "添加参考", Icon: Layers, run: () => add("style") },
    { label: "添加配色", Icon: Palette, run: () => add("palette") },
    { label: "模板库", Icon: LayoutGrid, run: templates, active: tab === "techniques" },
  ];
  const actions = [
    { Preview: ReferencePreview, title: "添加主图", description: desktop ? "接入图片，尝试不同视觉风格" : "上传图片，拆解设计特征", run: upload },
    { Preview: BriefPreview, title: "写下需求", description: desktop ? "输入主题，比较多种排版" : "从一句话开始探索", run: writeBrief },
    { Preview: TemplatePreview, title: "使用模板", description: desktop ? "沿用配色与风格，换上你的素材" : "选择预设的节点组合", run: templates },
  ];

  return (
    <div className="canvas-start" data-revealed={revealed ? "true" : "false"}>
      <StartViewport />
      <input
        ref={input}
        hidden
        type="file"
        multiple
        accept="image/*"
        onChange={(event) => {
          const files = Array.from(event.currentTarget.files ?? []);
          event.currentTarget.value = "";
          if (files.length) void useCanvasStore.getState().importImages(files, { x: 80, y: 400, startWithImage: desktop });
        }}
      />
      <nav className="start-rail" aria-label="画布工具">
        {tools.map(({ label, Icon, run, active }) => (
          <Tooltip key={label} label={label} side="right">
            <button type="button" aria-label={label} aria-pressed={active} onClick={run}>
              <Icon size={22} strokeWidth={1.7} />
            </button>
          </Tooltip>
        ))}
      </nav>
      <section aria-label="选择创作起点" className="start-options">
        <h1>从哪里开始？</h1>
        <p>{desktop ? "选择一个起点探索设计方向，或双击画布添加节点。" : "选择一个起点，或双击画布添加节点。"}</p>
        <div className="start-cards">
          {actions.map(({ Preview, title, description, run }) => (
            <button key={title} type="button" className="start-card" onClick={run}>
              <Preview />
              <strong>{title}</strong>
              <span className="start-description">{description}</span>
              <ArrowUpRight className="start-arrow" strokeWidth={1.7} />
            </button>
          ))}
        </div>
        {desktop && (
          <button type="button" onClick={() => { add("inspiration", undefined, undefined, true); onDismiss(); }}
            className="pointer-events-auto mx-auto mt-5 flex items-center gap-2 rounded-full border border-line bg-surface px-4 py-2 text-[13px] text-ink-2 transition-colors hover:border-line-strong hover:bg-fill-hover hover:text-ink">
            <Dices size={16} />给我一点灵感
          </button>
        )}
      </section>
    </div>
  );
}
