import { Check, Plus, Shuffle, Sparkles } from "lucide-react";
import { useEffect, useRef, useState, type PointerEvent } from "react";
import { photos } from "./websiteImages";

// Normalized to the same 100 × 100 coordinate system as the node positions in CSS.
const horizontal = [
  "M23 26 C30 26 26 50 36 50",
  "M23 74 C30 74 26 50 36 50",
  "M36 50 C48 50 42 26 52 26",
  "M36 50 C48 50 42 74 52 74",
  "M36 50 H75",
];
const vertical = [
  "M29 22 C29 37 50 30 50 46",
  "M71 22 C71 37 50 30 50 46",
  "M50 46 C50 57 17 49 17 66",
  "M50 46 C50 57 83 49 83 66",
  "M50 46 V65",
];

function Connections({ snow, hoveredOut }: { snow: boolean; hoveredOut: number | null }) {
  return (
    <>
      {[horizontal, vertical].map((paths, orientation) => (
        <svg
          key={paths[0]}
          className={orientation === 0 ? "port-wide" : "port-mobile"}
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          {paths.map((d, index) => {
            const isOffline = index === 1 && !snow;
            const isOutBranch = index >= 2;
            const outIdx = index - 2;
            const isFocused =
              hoveredOut !== null &&
              !isOffline &&
              (index < 2 || outIdx === hoveredOut);
            const isDimmed =
              hoveredOut !== null && isOutBranch && outIdx !== hoveredOut;
            const cls = [
              isOffline ? "offline" : "",
              isFocused ? "branch-focus" : "",
              isDimmed ? "branch-dim" : "",
            ]
              .filter(Boolean)
              .join(" ");

            return (
              <g key={d} className={cls || undefined}>
                <path d={d} />
                <path
                  className="ambient-lit"
                  pathLength="1"
                  d={d}
                  style={{ animationDelay: (index < 2 ? index * 360 : 1200 + (index - 2) * 180) + "ms" }}
                />
                <path
                  className="lit"
                  pathLength="1"
                  d={d}
                  style={{ animationDelay: (index < 2 ? 90 : 480 + (index - 2) * 70) + "ms" }}
                />
              </g>
            );
          })}
        </svg>
      ))}
    </>
  );
}

const layouts = { print: "画册", disc: "唱片", photo: "摄影" };
type Layout = keyof typeof layouts;
type Arrangement = [Layout, Layout, Layout];

export function Inspiration() {
  const [moon, setMoon] = useState(false);
  const [snow, setSnow] = useState(true);
  const [order, setOrder] = useState<Arrangement>(["print", "disc", "photo"]);
  const [alternate, setAlternate] = useState(false);
  const [hoveredOut, setHoveredOut] = useState<number | null>(null);
  const [userInteracted, setUserInteracted] = useState(false);
  const [inView, setInView] = useState(false);
  const [stageHovered, setStageHovered] = useState(false);
  const [shuffleTick, setShuffleTick] = useState(0);

  const stageRef = useRef<HTMLDivElement>(null);
  const fieldRef = useRef<HTMLDivElement>(null);
  const stepRef = useRef(0);

  const subject = moon ? photos.moon : photos.flower;
  const image = snow ? (moon ? photos.moonrise : photos.bloom) : subject;
  // Replay the light trails and covers without remounting any focused controls.
  const scene = [image, ...order, alternate].join("-");

  function remix() {
    setOrder(([a, b, c]) => [b, c, a]);
    setAlternate((value) => !value);
  }

  // Observe visibility so the auto-cycle demo only plays while on screen.
  useEffect(() => {
    const el = stageRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      (entries) => {
        setInView(Boolean(entries[0]?.isIntersecting));
      },
      { threshold: 0.35 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  // Gentle auto-cycle story: every 3.8s demonstrate subject swap -> remix -> background toggle.
  // Stops immediately once the visitor clicks any control, and pauses while hovering.
  useEffect(() => {
    if (!inView || userInteracted || stageHovered) return;
    if (
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }
    const timer = window.setInterval(() => {
      const step = stepRef.current % 4;
      stepRef.current += 1;
      if (step === 0) {
        setMoon((v) => !v);
        setShuffleTick((t) => t + 1);
      } else if (step === 1) {
        setOrder(([a, b, c]) => [b, c, a]);
        setAlternate((v) => !v);
      } else if (step === 2) {
        setMoon((v) => !v);
        setShuffleTick((t) => t + 1);
      } else {
        setOrder(([a, b, c]) => [b, c, a]);
        setAlternate((v) => !v);
      }
    }, 3800);
    return () => window.clearInterval(timer);
  }, [inView, userInteracted, stageHovered]);

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const el = fieldRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const nx = ((e.clientX - rect.left) / Math.max(1, rect.width) - 0.5) * 2;
    const ny = ((e.clientY - rect.top) / Math.max(1, rect.height) - 0.5) * 2;
    el.style.setProperty("--px", nx.toFixed(3));
    el.style.setProperty("--py", ny.toFixed(3));
  };

  const handlePointerLeave = () => {
    setStageHovered(false);
    setHoveredOut(null);
    const el = fieldRef.current;
    if (el) {
      el.style.setProperty("--px", "0");
      el.style.setProperty("--py", "0");
    }
  };

  return (
    <div ref={stageRef} className="remix-stage" role="group" aria-label="灵感混搭">
      <div
        ref={fieldRef}
        className={`flow-field${hoveredOut !== null ? " has-branch-focus" : ""}`}
        onPointerEnter={() => setStageHovered(true)}
        onPointerMove={handlePointerMove}
        onPointerLeave={handlePointerLeave}
      >
        <Connections key={scene} snow={snow} hoveredOut={hoveredOut} />
        <button
          className="source-node input-one"
          type="button"
          onClick={() => {
            setUserInteracted(true);
            setMoon((value) => !value);
            setShuffleTick((t) => t + 1);
          }}
          aria-label="换主体"
        >
          <img key={subject} className="subject-img" alt={moon ? "月球" : "花卉"} src={subject} draggable={false} />
          <span>
            换主体
            <Shuffle key={shuffleTick} className="shuffle-icon" aria-hidden="true" />
          </span>
        </button>
        <button
          className="source-node input-two"
          type="button"
          aria-pressed={snow}
          onClick={() => {
            setUserInteracted(true);
            setSnow((value) => !value);
          }}
        >
          <img alt="" src={photos.mountain} draggable={false} />
          <span>雪山背景{snow ? <Check aria-hidden="true" /> : <Plus aria-hidden="true" />}</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setUserInteracted(true);
            remix();
          }}
          className="mix-node"
          data-pulse={scene}
        >
          <Sparkles key={scene} aria-hidden="true" />
          混搭
        </button>
        {order.map((layout, index) => {
          const isFocused = hoveredOut === index;
          const isDimmed = hoveredOut !== null && hoveredOut !== index;
          const cover = (
            <span
              key={scene}
              aria-hidden="true"
              className={"node-cover cover-" + layout}
              data-alt={alternate || undefined}
              data-lunar={moon || undefined}
            >
              <img draggable={false} alt="" src={image} />
              <b>{moon ? "Luna" : "Bloom"}</b>
              <small>{moon ? "LUNAR WALK" : "ALPINE FLORA"}</small>
              <i>05.16</i>
              <em className="layout-pill">{layouts[layout]}</em>
            </span>
          );
          if (index === 2)
            return (
              <div
                key="result"
                className={`out-node selected${isFocused ? " is-focused" : ""}${isDimmed ? " is-dimmed" : ""}`}
                aria-live="polite"
                onPointerEnter={() => setHoveredOut(2)}
                onPointerLeave={() => setHoveredOut(null)}
              >
                {cover}
                <span className="sr-only">
                  {moon ? "月球" : "花卉"}
                  {snow ? "与雪山" : ""}，{layouts[layout]}海报
                </span>
              </div>
            );
          const first = index === 0;
          return (
            <button
              type="button"
              key={first ? "top" : "bottom"}
              className={`out-node ${first ? "small-0" : "small-1"}${isFocused ? " is-focused" : ""}${isDimmed ? " is-dimmed" : ""}`}
              aria-label={"放大" + layouts[layout] + "方案"}
              onPointerEnter={() => setHoveredOut(index)}
              onPointerLeave={() => setHoveredOut(null)}
              onClick={() => {
                setUserInteracted(true);
                setOrder(([a, b, c]) => (first ? [c, b, a] : [a, c, b]));
              }}
            >
              {cover}
            </button>
          );
        })}
      </div>
    </div>
  );
}
