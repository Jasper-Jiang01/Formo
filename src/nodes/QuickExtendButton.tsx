import { Plus } from "lucide-react";
import {
  AnimatePresence,
  m,
  useMotionTemplate,
  useMotionValue,
  useSpring,
  useTransform,
} from "motion/react";
import { useEffect, useRef, useState, type MouseEvent } from "react";

interface QuickExtendButtonProps {
  onClick: () => void;
  title: string;
  /** Controls visibility on non-moodboard nodes (hover/selected reveal) */
  visible?: boolean;
  /** Awakened by hovering a wire connected to this node */
  awakened?: boolean;
  /** Horizontal offset class; defaults to standard NodeFrame position beside the right socket */
  offsetClassName?: string;
  /** Moodboard cyan-ring variant */
  accentRing?: boolean;
}

const DRAG_CONNECT_THRESHOLD = 4;
const MAGNET_SPRING = { stiffness: 420, damping: 24, mass: 0.55 } as const;
const POP_SPRING = { type: "spring", stiffness: 460, damping: 24, mass: 0.65 } as const;

/**
 * Interactive quick-extend (+) control beside a node's output socket:
 * - Zero-rerender physics spring magnetic attraction + parallax plus icon
 * - Cursor-tracking radial specular sheen & dual-wave cyan pulse rings when hovered or wire-awakened
 * - Smooth 90deg spring rotation + tactile press compression
 * - Quick click triggers quick-extend; press-and-drag initiates a native React Flow connection wire
 */
export function QuickExtendButton({
  onClick,
  title,
  visible = true,
  awakened = false,
  offsetClassName = "-right-14",
  accentRing = false,
}: QuickExtendButtonProps) {
  const zoneRef = useRef<HTMLDivElement>(null);
  const draggedRef = useRef(false);
  const cleanupDragRef = useRef<(() => void) | null>(null);
  const [hovered, setHovered] = useState(false);
  const [pressed, setPressed] = useState(false);

  const rawX = useMotionValue(0);
  const rawY = useMotionValue(0);
  const glowX = useMotionValue(50);
  const glowY = useMotionValue(50);

  const springX = useSpring(rawX, MAGNET_SPRING);
  const springY = useSpring(rawY, MAGNET_SPRING);
  const iconX = useTransform(springX, (v) => v * 0.38);
  const iconY = useTransform(springY, (v) => v * 0.38);
  const sheenBg = useMotionTemplate`radial-gradient(circle at ${glowX}% ${glowY}%, rgba(255,255,255,0.36), transparent 65%)`;

  useEffect(() => {
    return () => {
      cleanupDragRef.current?.();
      cleanupDragRef.current = null;
    };
  }, []);

  const resetMagnet = () => {
    rawX.set(0);
    rawY.set(0);
    glowX.set(50);
    glowY.set(50);
  };

  const handleMouseMove = (e: MouseEvent<HTMLDivElement>) => {
    const rect = zoneRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return;
    const relX = (e.clientX - rect.left) / rect.width;
    const relY = (e.clientY - rect.top) / rect.height;
    const nx = Math.max(-1, Math.min(1, (relX - 0.5) * 2));
    const ny = Math.max(-1, Math.min(1, (relY - 0.5) * 2));
    rawX.set(nx * 6);
    rawY.set(ny * 6);
    glowX.set(Math.round(relX * 100));
    glowY.set(Math.round(relY * 100));
  };

  const handleMouseEnter = () => {
    setHovered(true);
  };

  const handleMouseLeave = () => {
    setHovered(false);
    setPressed(false);
    resetMagnet();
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
      resetMagnet();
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

  const activePulse = hovered || awakened;
  const targetScale = pressed ? 0.9 : hovered ? 1.14 : awakened ? 1.1 : visible ? 1 : 0.72;

  return (
    <div
      ref={zoneRef}
      onMouseEnter={handleMouseEnter}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      className={`nodrag nopan pointer-events-none absolute top-1/2 ${offsetClassName} z-10 flex h-10 w-10 -translate-y-1/2 items-center justify-center transition-opacity duration-200 ${
        visible || awakened
          ? "opacity-100"
          : "opacity-0 group-hover:opacity-100"
      }`}
    >
      {/* Dual-wave pulse rings while hovered or awakened by a connected wire */}
      <AnimatePresence>
        {activePulse && (
          <m.span
            key="pulse-rings"
            aria-hidden="true"
            style={{ x: springX, y: springY }}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="pointer-events-none absolute grid h-9 w-9 place-items-center"
          >
            <m.span
              className="absolute h-9 w-9 rounded-full border border-node-selected/70"
              initial={{ scale: 1, opacity: 0.75 }}
              animate={{ scale: 1.85, opacity: 0 }}
              transition={{ duration: 1.15, repeat: Infinity, ease: [0.22, 1, 0.36, 1] }}
            />
            <m.span
              className="absolute h-9 w-9 rounded-full border border-node-selected/45"
              initial={{ scale: 1, opacity: 0.55 }}
              animate={{ scale: 1.85, opacity: 0 }}
              transition={{
                duration: 1.15,
                delay: 0.42,
                repeat: Infinity,
                ease: [0.22, 1, 0.36, 1],
              }}
            />
          </m.span>
        )}
      </AnimatePresence>

      <m.button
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
        animate={{ scale: targetScale }}
        transition={POP_SPRING}
        style={{
          x: springX,
          y: springY,
          backgroundImage: hovered ? sheenBg : undefined,
        }}
        className={`relative grid h-9 w-9 cursor-grab place-items-center overflow-hidden rounded-full border shadow-md transition-[background-color,border-color,color,box-shadow] duration-200 active:cursor-grabbing ${
          visible || awakened
            ? "pointer-events-auto"
            : "pointer-events-none group-hover:pointer-events-auto"
        } ${
          hovered
            ? "border-node-selected bg-node-selected text-[#121217] shadow-[0_0_18px_-2px_color-mix(in_srgb,var(--al-node-border-selected)_65%,transparent)]"
            : awakened
              ? "border-node-selected bg-node-bg text-node-accent shadow-[0_0_16px_-2px_color-mix(in_srgb,var(--al-node-border-selected)_55%,transparent)]"
              : accentRing
                ? "border-node-selected bg-node-bg text-node-ink"
                : "border-node-border bg-node-bg text-node-ink-2"
        }`}
      >
        <m.span
          style={{ x: iconX, y: iconY }}
          animate={{
            rotate: hovered || awakened ? 90 : 0,
            opacity: hovered ? 0 : 1,
            scale: hovered ? 0.5 : 1,
          }}
          transition={POP_SPRING}
          className="grid place-items-center"
        >
          <Plus className="h-[18px] w-[18px] stroke-[2.25]" />
        </m.span>
      </m.button>

      {/* Spring-sliding micro-label hint on hover */}
      <AnimatePresence>
        {hovered && (
          <m.span
            key="hint-pill"
            aria-hidden="true"
            initial={{ opacity: 0, x: -6, scale: 0.94 }}
            animate={{ opacity: 1, x: 0, scale: 1 }}
            exit={{ opacity: 0, x: -4, scale: 0.96 }}
            transition={{ type: "spring", stiffness: 520, damping: 30, mass: 0.6 }}
            className="altera-glass pointer-events-none absolute left-[calc(100%+4px)] top-1/2 -translate-y-1/2 whitespace-nowrap rounded-lg border border-line-strong px-2 py-1 text-[11px] font-medium text-ink"
          >
            {title}
            <span className="ml-1.5 text-muted">· 拖拽连线</span>
          </m.span>
        )}
      </AnimatePresence>
    </div>
  );
}
