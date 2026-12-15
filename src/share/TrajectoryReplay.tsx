import { useEffect, useState } from "react";
import { resolveTrajectorySteps } from "../core/forkTrajectory.ts";
import type { ShareRecipe, TrajectoryStep } from "../core/shareContract.ts";

const STAGE_META: Record<
  TrajectoryStep["stage"],
  { title: string; subtitle: string; badge: string }
> = {
  reference: {
    title: "拆解参考基因",
    subtitle: "不直接照搬原图，而是锁定要借鉴的视觉维度",
    badge: "输入拆解",
  },
  palette: {
    title: "建立色彩骨架",
    subtitle: "确立主色与层级关系，保证多方向探索不跑偏",
    badge: "配色策略",
  },
  mood: {
    title: "锚定情绪氛围",
    subtitle: "用克制的氛围关键词约束整体气质与光影",
    badge: "情绪定调",
  },
  diverge: {
    title: "多方向并行发散",
    subtitle: "在统一画幅与骨架下同时拉开差异，横向比稿",
    badge: "发散探索",
  },
  converge: {
    title: "取舍与组合收敛",
    subtitle: "保留最稳的版式骨架，借用更有张力的配色方案",
    badge: "收敛决策",
  },
};

const DIM_LABELS: Record<string, string> = {
  palette: "配色",
  composition: "构图",
  texture: "材质",
  mood: "氛围",
};

const LAYOUT_LABELS: Record<string, string> = {
  hero: "大图沉浸",
  ticket: "票面分区",
  split: "杂志分栏",
  grid: "模块网格",
};

const AXIS_LABELS: Record<string, string> = {
  smart: "综合发散",
  composition: "聚焦构图变化",
  palette: "聚焦配色变化",
  texture: "聚焦材质变化",
  style: "聚焦风格变化",
  concept: "聚焦创意概念",
};

export function TrajectoryReplay({ recipe }: { recipe: ShareRecipe }) {
  const steps = resolveTrajectorySteps(recipe);
  const [activeIdx, setActiveIdx] = useState(0);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => {
      setActiveIdx((prev) => {
        if (prev + 1 >= steps.length) {
          setPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, 1700);
    return () => clearInterval(timer);
  }, [playing, steps.length]);

  const current = steps[activeIdx] ?? steps[0];
  if (!current) return null;
  const meta = STAGE_META[current.stage];

  return (
    <section
      aria-label="设计思考轨迹"
      className="mb-8 rounded-2xl border border-line bg-surface p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="text-xs font-medium tracking-wide text-[#c4b5fd]">
            灵感思维轨迹 · {steps.length} 步发散过程
          </span>
          <h2 className="mt-1 text-base font-semibold text-ink">
            不只是结果——看看原作者是如何一步步发散与取舍的
          </h2>
        </div>
        <button
          type="button"
          onClick={() => {
            if (playing) {
              setPlaying(false);
            } else {
              if (activeIdx >= steps.length - 1) setActiveIdx(0);
              setPlaying(true);
            }
          }}
          className="rounded-xl border border-line-strong px-3.5 py-2 text-xs font-medium text-ink transition hover:bg-fill-hover"
        >
          {playing ? "暂停回放" : "播放思考过程"}
        </button>
      </div>

      {/* Stepper */}
      <ol className="mt-4 flex flex-wrap gap-2">
        {steps.map((step, i) => {
          const itemMeta = STAGE_META[step.stage];
          const isActive = i === activeIdx;
          const isPassed = i < activeIdx;
          return (
            <li key={`${step.stage}-${i}`}>
              <button
                type="button"
                onClick={() => {
                  setPlaying(false);
                  setActiveIdx(i);
                }}
                className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs transition ${
                  isActive
                    ? "border-[#8b74ff] bg-[#8b74ff]/15 font-medium text-ink"
                    : isPassed
                      ? "border-line-strong bg-well text-ink-2 hover:text-ink"
                      : "border-line bg-transparent text-muted hover:border-line-strong hover:text-ink-2"
                }`}
              >
                <span className="font-mono text-[10.5px] opacity-80">0{i + 1}</span>
                <span>{itemMeta.title}</span>
              </button>
            </li>
          );
        })}
      </ol>

      {/* Active Step Detail Card */}
      <div
        key={`${current.stage}-${activeIdx}`}
        className="altera-fade-in mt-4 rounded-xl border border-line/80 bg-well/70 p-4"
      >
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-md bg-[#8b74ff]/20 px-2 py-0.5 text-[11px] font-medium text-[#c4b5fd]">
            Step {activeIdx + 1} · {meta.badge}
          </span>
          <strong className="text-sm text-ink">{meta.title}</strong>
        </div>
        <p className="mt-1.5 text-xs leading-relaxed text-ink-2">{meta.subtitle}</p>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          {current.dimensions?.map((d) => (
            <span
              key={d}
              className="rounded-full border border-line bg-surface px-2.5 py-1 text-[11px] text-ink-2"
            >
              借鉴维度：{DIM_LABELS[d] ?? d}
            </span>
          ))}

          {current.colors && current.colors.length > 0 && (
            <div className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 py-1">
              <span className="text-[11px] text-muted">色板</span>
              {current.colors.map((hex) => (
                <span
                  key={hex}
                  title={hex}
                  className="h-4 w-4 rounded-full border border-white/15"
                  style={{ backgroundColor: hex }}
                />
              ))}
            </div>
          )}

          {current.moods?.map((m) => (
            <span
              key={m}
              className="rounded-full border border-line bg-surface px-2.5 py-1 text-[11px] text-ink-2"
            >
              氛围：{m}
            </span>
          ))}

          {current.ratio && (
            <span className="rounded-full border border-line bg-surface px-2.5 py-1 text-[11px] text-ink-2">
              画幅：{current.ratio}
            </span>
          )}

          {current.directionCount && (
            <span className="rounded-full border border-line bg-surface px-2.5 py-1 text-[11px] text-ink-2">
              并行发散：{current.directionCount} 个方向
            </span>
          )}

          {current.exploreDimension && (
            <span className="rounded-full border border-line bg-surface px-2.5 py-1 text-[11px] text-ink-2">
              {AXIS_LABELS[current.exploreDimension] ?? current.exploreDimension}
            </span>
          )}

          {current.layouts?.map((l) => (
            <span
              key={l}
              className="rounded-full border border-line bg-surface px-2.5 py-1 text-[11px] text-ink-2"
            >
              骨架：{LAYOUT_LABELS[l] ?? l}
            </span>
          ))}

          {current.borrowedFrom && current.keptFrom && (
            <span className="rounded-full border border-[#8b74ff]/40 bg-[#8b74ff]/15 px-3 py-1 text-[11px] font-medium text-[#c4b5fd]">
              决策：借方向 {current.borrowedFrom} 配色 · 留方向 {current.keptFrom} 版式
            </span>
          )}
        </div>
      </div>
    </section>
  );
}
