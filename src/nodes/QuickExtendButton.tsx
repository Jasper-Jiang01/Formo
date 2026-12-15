import { Plus } from "lucide-react";
import { useEffect, useRef, useState, type MouseEvent } from "react";

interface QuickExtendButtonProps {
  onClick: () => void;
  title: string;
  /** Controls visibility on non-moodboard nodes (hover/selected reveal) */
  visible?: boolean;
  /** Horizontal offset class; defaults to standard NodeFrame position beside the right socket */
  offsetClassName?: string;
  /** Moodboard cyan-ring variant */
  accentRing?: boolean;
}

const DRAG_CONNECT_THRESHOLD = 4;

/**
 * Interactive quick-extend (+) control beside a node's output socket:
 * - Magnetic cursor attraction on the button + parallax offset on the plus icon
 * - Cursor-tracking radial specular sheen & subtle cyan pulse ring on hover
 * - Smooth 90deg spring rotation on hover + tactile press compression
 * - Quick click triggers quick-extend; press-and-drag initiates a native React Flow connection wire
 * - Sliding action hint pill to the right on hover
 */
export function QuickExtendButton({
  onClick,
  title,
  visible = true,
  offsetClassName = "-right-14",
  accentRing = false,
}: QuickExtendButtonProps) {
  const zoneRef = useRef<HTMLDivElement>(null);
  const draggedRef = useRef(false);
  const cleanupDragRef = useRef<(() => void) | null>(null);
  const [hovered, setHovered] = useState(false);
  const [pressed, setPressed] = useState(false);
  const [offset, setOffset] = useState({ x: 0, y: 0, glowX: 50, glowY: 50 });

  useEffect(() => {
    return () => {
      cleanupDragRef.current?.();
      cleanupDragRef.current = null;
    };
  }, []);

  const handleMouseMove = (e: MouseEvent<HTMLDivElement>) => {
    const rect = zoneRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return;
    const relX = (e.clientX - rect.left) / rect.width;
    const relY = (e.clientY - rect.top) / rect.height;
    const nx = Math.max(-1, Math.min(1, (relX - 0.5) * 2));
    const ny = Math.max(-1, Math.min(1, (relY - 0.5) * 2));
    setOffset({
      x: Number((nx * 5).toFixed(2)),
      y: Number((ny * 5).toFixed(2)),
      glowX: Math.round(relX * 100),
      glowY: Math.round(relY * 100),
    });
  };

  const handleMouseEnter = () => {
    setHovered(true);
  };

  const handleMouseLeave = () => {
    setHovered(false);
    setPressed(false);
    setOffset({ x: 0, y: 0, glowX: 50, glowY: 50 });
  };

  const handleButtonMouseDown = (e: MouseEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    setPressed(true);
    draggedRef.current = false;

    const startX = e.clientX;
    const startY = e.clientY;

    const cleanup = () => {
      window.removeEventListener("mousemove", onWindowMove);
      window.removeEventListener("mouseup", onWindowUp);
      cleanupDragRef.current = null;
    };

    const onWindowMove = (ev: globalThis.MouseEvent) => {
      const dist = Math.hypot(ev.clientX - startX, ev.clientY - startY);
      if (dist < DRAG_CONNECT_THRESHOLD) return;

      draggedRef.current = true;
      setPressed(false);
      setHovered(false);
      setOffset({ x: 0, y: 0, glowX: 50, glowY: 50 });
      cleanup();

      const sourceHandle = zoneRef.current
        ?.closest(".react-flow__node")
        ?.querySelector(".react-flow__handle.source") as HTMLElement | null;
      if (!sourceHandle) return;

      sourceHandle.dispatchEvent(
        new MouseEvent("mousedown", {
          bubbles: true,
          cancelable: true,
          view: window,
          clientX: ev.clientX,
          clientY: ev.clientY,
          button: 0,
          buttons: 1,
        }),
      );
      document.dispatchEvent(
        new MouseEvent("mousemove", {
          bubbles: true,
          cancelable: true,
          view: window,
          clientX: ev.clientX,
          clientY: ev.clientY,
          buttons: 1,
        }),
      );
    };

    const onWindowUp = () => {
      setPressed(false);
      cleanup();
    };

    cleanupDragRef.current?.();
    cleanupDragRef.current = cleanup;
    window.addEventListener("mousemove", onWindowMove);
    window.addEventListener("mouseup", onWindowUp);
  };

  const scale = pressed ? 0.92 : hovered ? 1.14 : visible ? 1 : 0.75;

  return (
    <div
      ref={zoneRef}
      onMouseEnter={handleMouseEnter}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      className={`nodrag nopan absolute top-1/2 ${offsetClassName} z-20 flex h-14 w-14 -translate-y-1/2 items-center justify-center transition-opacity duration-200 ${
        visible ? "pointer-events-auto opacity-100" : "pointer-events-none opacity-0 group-hover:pointer-events-auto group-hover:opacity-100"
      }`}
    >
      {/* Expanding subtle pulse ring while hovered */}
      {hovered && (
        <span
          aria-hidden="true"
          style={{ transform: `translate3d(${offset.x}px, ${offset.y}px, 0)` }}
          className="pointer-events-none absolute grid h-9 w-9 place-items-center"
        >
          <span className="altera-plus-ring h-9 w-9 rounded-full border border-accent-bright/65" />
        </span>
      )}

      <button
        type="button"
        onMouseDown={handleButtonMouseDown}
        onClick={(e) => {
          e.stopPropagation();
          setPressed(false);
          if (draggedRef.current) {
            draggedRef.current = false;
            return;
          }
          onClick();
        }}
        title={`${title}（拖拽可连线）`}
        aria-label={title}
        style={{
          transform: `translate3d(${offset.x}px, ${offset.y}px, 0) scale(${scale})`,
          transition: hovered
            ? "transform 110ms cubic-bezier(0.22, 1, 0.36, 1), background-color 180ms ease, border-color 180ms ease, color 180ms ease, box-shadow 200ms ease"
            : "transform 340ms var(--ease-spring), background-color 180ms ease, border-color 180ms ease, color 180ms ease, box-shadow 200ms ease",
          backgroundImage: hovered
            ? `radial-gradient(circle at ${offset.glowX}% ${offset.glowY}%, rgba(255,255,255,0.34), transparent 65%)`
            : undefined,
        }}
        className={`relative grid h-9 w-9 cursor-grab place-items-center overflow-hidden rounded-full border shadow-md active:cursor-grabbing ${
          hovered
            ? "border-accent-bright bg-accent text-white shadow-[0_0_18px_-2px_color-mix(in_srgb,var(--al-accent-bright)_65%,transparent)]"
            : accentRing
              ? "border-[#31d1e9] bg-[#191918] text-ink"
              : "border-line-strong bg-surface text-muted"
        }`}
      >
        <span
          style={{
            transform: `translate3d(${(offset.x * 0.35).toFixed(2)}px, ${(offset.y * 0.35).toFixed(2)}px, 0) rotate(${hovered ? 90 : 0}deg)`,
            transition: "transform 280ms var(--ease-spring)",
          }}
          className="grid place-items-center"
        >
          <Plus className="h-[18px] w-[18px] stroke-[2.25]" />
        </span>
      </button>

      {/* Sliding micro-label hint on hover */}
      <span
        aria-hidden="true"
        className={`altera-glass pointer-events-none absolute left-[calc(100%+4px)] top-1/2 -translate-y-1/2 whitespace-nowrap rounded-lg border border-line-strong px-2 py-1 text-[11px] font-medium text-ink transition-all duration-200 ease-[var(--ease-ui)] ${
          hovered
            ? "translate-x-0 opacity-100"
            : "-translate-x-1.5 opacity-0"
        }`}
      >
        {title}
        <span className="ml-1.5 text-muted">· 拖拽连线</span>
      </span>
    </div>
  );
}
