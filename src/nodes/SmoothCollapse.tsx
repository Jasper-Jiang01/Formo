import { AnimatePresence, m } from "motion/react";
import type { ReactNode } from "react";

const EXPAND_TRANSITION = {
  duration: 0.24,
  ease: [0.22, 1, 0.36, 1] as const,
};

/**
 * Smooth height + opacity expand/collapse wrapper for node panels/footers
 * revealed on click or selection. Uses `flow-root` inside so child vertical
 * margins never collapse when `overflow` transitions to `visible`.
 */
export function SmoothCollapse({
  open,
  children,
  className,
}: {
  open: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <AnimatePresence initial={false}>
      {open && (
        <m.div
          key="collapse-body"
          initial={{ height: 0, opacity: 0, overflow: "hidden" }}
          animate={{
            height: "auto",
            opacity: 1,
            transitionEnd: { overflow: "visible" },
          }}
          exit={{ height: 0, opacity: 0, overflow: "hidden" }}
          transition={EXPAND_TRANSITION}
          className={className}
        >
          <div className="flow-root">{children}</div>
        </m.div>
      )}
    </AnimatePresence>
  );
}
