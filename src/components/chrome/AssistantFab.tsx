import {
  AnimatePresence,
  m,
  useMotionTemplate,
  useMotionValue,
  useSpring,
  useTransform,
} from "motion/react";
import { ChevronDown, Sparkles } from "lucide-react";
import { useState, type MouseEvent } from "react";
import { Tooltip } from "@/components/ui/Tooltip.tsx";

interface AssistantFabProps {
  open: boolean;
  running: boolean;
  onToggle: () => void;
}

const MAGNET_SPRING = { stiffness: 360, damping: 22, mass: 0.5 } as const;

export function AssistantFab({ open, running, onToggle }: AssistantFabProps) {
  const [hovered, setHovered] = useState(false);

  const rawX = useMotionValue(0);
  const rawY = useMotionValue(0);
  const glowX = useMotionValue(50);
  const glowY = useMotionValue(50);

  const springX = useSpring(rawX, MAGNET_SPRING);
  const springY = useSpring(rawY, MAGNET_SPRING);
  const iconX = useTransform(springX, (v) => v * 0.45);
  const iconY = useTransform(springY, (v) => v * 0.45);
  const sheenBg = useMotionTemplate`radial-gradient(circle 28px at ${glowX}% ${glowY}%, rgba(255, 255, 255, 0.24), transparent 75%)`;

  const handleMouseMove = (e: MouseEvent<HTMLButtonElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
    rawX.set(Math.max(-1, Math.min(1, nx)) * 3.5);
    rawY.set(Math.max(-1, Math.min(1, ny)) * 3.5);
    glowX.set(((e.clientX - rect.left) / rect.width) * 100);
    glowY.set(((e.clientY - rect.top) / rect.height) * 100);
  };

  const handleMouseLeave = () => {
    setHovered(false);
    rawX.set(0);
    rawY.set(0);
    glowX.set(50);
    glowY.set(50);
  };

  return (
    <Tooltip label={open ? "收起 AI 创意助手 (⌘/)" : "打开 AI 创意助手 (⌘/)"} side="top">
      <div className="relative flex items-center justify-center">
        {/* Soft breathing halo ring on hover (or while running) */}
        <AnimatePresence>
          {((hovered && !open) || running) && (
            <m.span
              aria-hidden="true"
              initial={{ scale: 0.92, opacity: 0 }}
              animate={{ scale: [0.96, 1.44], opacity: [0.42, 0] }}
              exit={{ opacity: 0, transition: { duration: 0.16 } }}
              transition={{ duration: 1.35, repeat: Infinity, ease: "easeOut" }}
              className={`pointer-events-none absolute inset-0 rounded-full border ${
                running ? "border-jade/60" : "border-accent-bright/45"
              }`}
            />
          )}
        </AnimatePresence>

        <m.button
          type="button"
          onClick={onToggle}
          onMouseEnter={() => setHovered(true)}
          onMouseMove={handleMouseMove}
          onMouseLeave={handleMouseLeave}
          aria-label={open ? "收起 AI 创意助手" : "打开 AI 创意助手"}
          aria-expanded={open}
          style={{ x: springX, y: springY }}
          whileHover={{ scale: 1.07 }}
          whileTap={{ scale: 0.91 }}
          transition={{ type: "spring", stiffness: 440, damping: 24, mass: 0.6 }}
          className={`relative grid h-11 w-11 place-items-center overflow-hidden rounded-full border shadow-lg transition-colors duration-200 ${
            open
              ? "border-primary bg-primary text-primary-foreground shadow-xl"
              : "altera-glass border-line-strong text-ink hover:border-accent-bright/80 hover:bg-surface-2 hover:shadow-xl"
          }`}
        >
          {/* Cursor-tracking specular sheen */}
          <m.span
            aria-hidden="true"
            style={{ background: sheenBg }}
            animate={{ opacity: hovered && !open ? 1 : 0 }}
            transition={{ duration: 0.2 }}
            className="pointer-events-none absolute inset-0 rounded-full"
          />

          {/* Parallax animated icon with open/close morph */}
          <m.span
            style={{ x: iconX, y: iconY }}
            className="relative grid place-items-center"
          >
            <AnimatePresence mode="wait" initial={false}>
              {open ? (
                <m.span
                  key="close-icon"
                  initial={{ rotate: -90, scale: 0.65, opacity: 0 }}
                  animate={{ rotate: 0, scale: 1, opacity: 1 }}
                  exit={{ rotate: 90, scale: 0.65, opacity: 0 }}
                  transition={{ type: "spring", stiffness: 460, damping: 26 }}
                  className="grid place-items-center"
                >
                  <ChevronDown className="h-4.5 w-4.5" />
                </m.span>
              ) : (
                <m.span
                  key="sparkle-icon"
                  initial={{ rotate: 60, scale: 0.65, opacity: 0 }}
                  animate={
                    hovered
                      ? {
                          rotate: [0, -14, 10, 0],
                          scale: [1, 1.16, 1.06, 1.1],
                          opacity: 1,
                        }
                      : { rotate: 0, scale: 1, opacity: 1 }
                  }
                  exit={{ rotate: -60, scale: 0.65, opacity: 0 }}
                  transition={
                    hovered
                      ? { duration: 0.55, ease: [0.22, 1, 0.36, 1] }
                      : { type: "spring", stiffness: 460, damping: 26 }
                  }
                  className="relative grid place-items-center"
                >
                  <Sparkles className="h-4.5 w-4.5" />
                  {/* Subtle twinkle dot on hover */}
                  <m.span
                    aria-hidden="true"
                    animate={
                      hovered
                        ? { scale: [0, 1.15, 0], opacity: [0, 1, 0] }
                        : { scale: 0, opacity: 0 }
                    }
                    transition={{
                      duration: 0.9,
                      repeat: hovered ? Infinity : 0,
                      repeatDelay: 0.25,
                      ease: "easeInOut",
                    }}
                    className="pointer-events-none absolute -top-1 -right-1 h-1.5 w-1.5 rounded-full bg-accent-bright"
                  />
                </m.span>
              )}
            </AnimatePresence>
          </m.span>

          {/* Active running status dot */}
          {running && (
            <span
              aria-hidden="true"
              className="absolute top-1.5 right-1.5 h-2 w-2 animate-pulse rounded-full bg-jade ring-2 ring-surface"
            />
          )}
        </m.button>
      </div>
    </Tooltip>
  );
}
