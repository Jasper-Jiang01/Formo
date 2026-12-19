import { m } from "motion/react";
import { useReactFlow, useViewport } from "@xyflow/react";
import {
  Aperture, ArrowUpRight, Hand, Image, Layers, LayoutGrid, Maximize2,
  Minus, MousePointer2, Orbit, Palette, Plus, Type,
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

function StartViewport({ onFit, revealed }: { onFit: () => void; revealed: boolean }) {
  const { x, y, zoom } = useViewport();
  const { zoomIn, zoomOut, zoomTo } = useReactFlow();
  const duration = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 230;
  return (
    <>
      <div
        className="start-grid"
        style={{
          backgroundPosition: `${x}px ${y}px`,
          backgroundSize: `${1920 * zoom}px ${1180 * zoom}px`,
        }}
      />
      <m.div
        initial={{ y: 64, opacity: 0 }}
        animate={revealed ? { y: 0, opacity: 1 } : { y: 64, opacity: 0 }}
        transition={{ duration: 0.52, delay: 0.12, ease: [0.22, 1, 0.36, 1] }}
        className="start-zoom"
        role="group"
        aria-label="画布缩放"
      >
        <button type="button" onClick={onFit} aria-label="适应视野" title="适应视野 F">
          <Maximize2 size={18} />
        </button>
        <button type="button" onClick={() => void zoomOut({ duration })} aria-label="缩小">
          <Minus size={18} />
        </button>
        <button type="button" onClick={() => void zoomTo(1, { duration })} title="重置缩放">
          {Math.round(zoom * 100)}%
        </button>
        <button type="button" onClick={() => void zoomIn({ duration })} aria-label="放大">
          <Plus size={18} />
        </button>
      </m.div>
    </>
  );
}

interface CanvasStartProps {
  onDismiss: () => void;
  onFit: () => void;
  revealed?: boolean;
}

export function CanvasStart({ onDismiss, onFit, revealed = true }: CanvasStartProps) {
  const input = useRef<HTMLInputElement>(null);
  const nodeCount = useCanvasStore((s) => s.nodes.length);
  const initialNodeCount = useRef(nodeCount);
  const tool = useCanvasStore((s) => s.toolMode);
  const setTool = useCanvasStore((s) => s.setToolMode);
  const add = useCanvasStore((s) => s.addNode);
  const toggleDrawer = useCanvasStore((s) => s.toggleDrawer);
  const tab = useCanvasStore((s) => s.drawerOpen && s.drawerTab);

  useEffect(() => {
    if (nodeCount !== initialNodeCount.current) onDismiss();
  }, [nodeCount, onDismiss]);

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
  const tools = [
    { label: "添加节点", Icon: Plus, run: () => toggleDrawer(tab !== "nodes", "nodes") },
    { label: "选择模式", Icon: MousePointer2, run: () => setTool("select"), active: tool === "select" },
    { label: "抓手模式", Icon: Hand, run: () => setTool("pan"), active: tool === "pan" },
    { label: "添加需求", Icon: Type, run: writeBrief },
    { label: "导入参考图", Icon: Image, run: upload },
    { label: "添加情绪板", Icon: Layers, run: () => add("style") },
    { label: "添加配色", Icon: Palette, run: () => add("palette") },
    { label: "模板库", Icon: LayoutGrid, run: templates, active: tab === "techniques" },
  ];
  const actions = [
    { Preview: ReferencePreview, title: "添加参考图", description: "上传图片，拆解设计特征", run: upload },
    { Preview: BriefPreview, title: "写下需求", description: "从一句话开始探索", run: writeBrief },
    { Preview: TemplatePreview, title: "使用模板", description: "选择预设的节点组合", run: templates },
  ];

  return (
    <div className="canvas-start" data-revealed={revealed ? "true" : "false"}>
      <StartViewport onFit={onFit} revealed={revealed} />
      <input
        ref={input}
        hidden
        type="file"
        multiple
        accept="image/*"
        onChange={(event) => {
          const files = Array.from(event.currentTarget.files ?? []);
          event.currentTarget.value = "";
          if (files.length) void useCanvasStore.getState().importImages(files, { x: 80, y: 400 });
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
        <p>选择一个起点，或双击画布添加节点。</p>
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
      </section>
    </div>
  );
}
