import { HelpCircle, Lock, Sparkles, Star } from "lucide-react";
import { NODE_META } from "@core/graph.ts";
import type { Kind } from "@core/types.ts";

export const NODE_ICON_SRC: Partial<Record<Kind, string>> = {
  asset: "/node-icons/reference.png",
  brief: "/node-icons/brief.png",
  style: "/node-icons/moodboard.png",
  generate: "/node-icons/explore.png",
  palette: "/node-icons/palette.png",
  mix: "/node-icons/mix.png",
  edit: "/node-icons/edit.png",
};

interface NodeDetailInfo {
  subtitle: string;
  description: string;
  hint: string;
}

const NODE_DETAILS: Partial<Record<Kind, NodeDetailInfo>> = {
  asset: {
    subtitle: "上传与拆解单张视觉参考",
    description:
      "拖入任意参考图或图标，自动提取 OKLab 5 色阶色板与画面基因。可设为「作为主图」直接入稿，或设为「整图参考」只借用配色与构图。",
    hint: "点击添加「参考」节点 · 可连入 情绪板 / 配色 / 探索",
  },
  brief: {
    subtitle: "编写需求与锁定必留信息",
    description:
      "用一句话描述目标画面或拖入 MD / PDF / TXT 文档。支持 AI 整理与润色，并可锁定标题、时间地点或关键词，确保后续发散绝不跑偏。",
    hint: "点击添加「需求」节点 · 连入「探索」即可按意图发散",
  },
  style: {
    subtitle: "收纳 1–4 张图形成容器情绪板",
    description:
      "将多张风格参考聚合在同一画框内，逐张标注借用维度（配色 / 构图 / 质感 / 氛围），整组连线即可把统一视觉气质注入探索。",
    hint: "点击添加「情绪板」节点 · 支持拖入多图并自由调整融合强度",
  },
  generate: {
    subtitle: "多方向发散与跨版混搭核心",
    description:
      "读取所有已连线的参考、需求、色板与情绪板，一次产出 2–4 个差异化方案（A/B/C）。支持纯视觉无字与版式海报双模式，以及单版重试和子分支发散。",
    hint: "点击添加「探索」节点 · 支持借 A 的配色 + 留 B 的版式",
  },
  palette: {
    subtitle: "可跨分支复用的独立色板资产",
    description:
      "自由增删与精调色块、设主色、锁定品牌色。支持「AI 配色」按提示词保留主色并更换其余色系，随时一键应用到下游探索或编辑稿。",
    hint: "点击添加「配色」节点 · 支持 OKLCH 和谐色与色板库",
  },
  edit: {
    subtitle: "局部精修与高清交付副本",
    description:
      "承接探索节点或参考图生成独立精修稿，支持点选标题、副标题、按钮与底色单独改字换色，保留版本记录并导出 2× PNG 或可编辑 SVG。",
    hint: "点击添加「编辑」节点 · 不影响上游探索原稿",
  },
  mix: {
    subtitle: "跨方向按维度显式合成新稿",
    description:
      "最多连入 4 个上游来源（探索 / 配色 / 参考 / 编辑），分别挑选版式、配色、画面与文案来源，实时合成带血缘标注的新稿并支持继续下游精修。",
    hint: "点击添加「混搭」节点 · 借 A 配色 + 留 B 版式 + 换 C 画面",
  },
  series: {
    subtitle: "一张定稿延展整套联动视觉系列",
    description:
      "连入混搭、编辑或探索节点，即时生成主海报（3:4）、社媒方图（1:1）、活动横幅（16:9）、竖版快拍（9:16），支持改字同步与单张锁定。",
    hint: "点击添加「延展」节点 · 从一张灵感，到一整套设计",
  },
  model3d: {
    subtitle: "3D 白模机位与棚拍布光控制",
    description:
      "导入 .glb/.obj 白模或选用内置 6 款高频产品白模，自由旋转锁定相机视角与棚拍光向；连入「探索」配合情绪板与色板，稳定产出同机位商业渲染图。",
    hint: "点击添加「3D」节点 · 锁定 3D 轮廓与视角再上材质",
  },
};

function MiniNodePreview({ kind }: { kind: Kind }) {
  if (kind === "brief") {
    return (
      <div className="w-[228px] rounded-xl border border-line-strong bg-surface p-3 shadow-xl">
        <div className="mb-1.5 flex items-center gap-1.5 text-[10px] text-muted">
          <span className="h-1.5 w-1.5 rounded-full bg-[#3b82f6]" />
          <span>需求 · 活动视觉</span>
        </div>
        <div className="text-[11px] leading-relaxed text-ink">
          给夜间观星活动设计一张报名海报，保留深邃月夜氛围，按钮写立即报名。
        </div>
        <div className="mt-2.5 flex flex-wrap gap-1">
          <span className="inline-flex items-center gap-1 rounded-md border border-accent/35 bg-accent/15 px-1.5 py-0.5 text-[9.5px] text-accent-bright">
            <Lock className="h-2.5 w-2.5" />
            月球漫游
          </span>
          <span className="inline-flex items-center gap-1 rounded-md border border-accent/35 bg-accent/15 px-1.5 py-0.5 text-[9.5px] text-accent-bright">
            <Lock className="h-2.5 w-2.5" />
            立即报名
          </span>
        </div>
      </div>
    );
  }

  if (kind === "asset") {
    return (
      <div className="w-[216px] overflow-hidden rounded-xl border border-line-strong bg-surface shadow-xl">
        <div className="h-24 w-full bg-gradient-to-br from-[#1d2554] via-[#4d3dc7] to-[#9b8bff] p-2.5">
          <span className="inline-block rounded-md bg-black/45 px-1.5 py-0.5 text-[9.5px] text-white/90 backdrop-blur-sm">
            作为主图
          </span>
        </div>
        <div className="flex items-center gap-1.5 p-2">
          <div className="flex h-4 flex-1 overflow-hidden rounded">
            {["#0D1229", "#24306B", "#6247EF", "#A594FF", "#EEF0FF"].map((c) => (
              <span key={c} className="flex-1" style={{ background: c }} />
            ))}
          </div>
          <span className="rounded border border-line bg-surface-2 px-1.5 py-0.5 text-[9px] text-ink-2">
            提取色板
          </span>
        </div>
      </div>
    );
  }

  if (kind === "style") {
    return (
      <div className="w-[228px] rounded-xl border border-line-strong bg-surface p-2.5 shadow-xl">
        <div className="mb-2 flex items-center justify-between text-[10px] text-muted">
          <span>星夜票集 · 3 张参考</span>
          <span className="text-accent-bright">适中融合</span>
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          <div className="h-14 rounded-lg bg-gradient-to-br from-[#172048] to-[#6247EF]" />
          <div className="h-14 rounded-lg bg-gradient-to-br from-[#233b38] to-[#14B8A6]" />
          <div className="h-14 rounded-lg bg-gradient-to-br from-[#3d231a] to-[#FF7749]" />
        </div>
        <div className="mt-2 flex gap-1">
          {["暗调氛围", "高对比", "玻璃质感"].map((t) => (
            <span
              key={t}
              className="rounded-full border border-line bg-well px-1.5 py-0.5 text-[9px] text-ink-2"
            >
              {t}
            </span>
          ))}
        </div>
      </div>
    );
  }

  if (kind === "palette") {
    return (
      <div className="w-[232px] rounded-xl border border-line-strong bg-surface p-2.5 shadow-xl">
        <div className="flex h-14 overflow-hidden rounded-lg border border-line">
          {[
            { hex: "#0D1229", lock: false },
            { hex: "#24306B", lock: false },
            { hex: "#6247EF", lock: true },
            { hex: "#14B8A6", lock: false },
            { hex: "#FFF1DA", lock: false },
          ].map((c) => (
            <div
              key={c.hex}
              className="flex flex-1 flex-col items-center justify-center"
              style={{ background: c.hex }}
            >
              {c.lock && <Star className="h-3 w-3 text-white" />}
            </div>
          ))}
        </div>
        <div className="mt-2 flex items-center justify-between text-[9.5px] text-muted">
          <span>5 色 · 已锁定主色</span>
          <span className="inline-flex items-center gap-0.5 rounded-md bg-primary px-1.5 py-0.5 font-medium text-primary-foreground">
            应用到画稿
          </span>
        </div>
      </div>
    );
  }

  if (kind === "mix") {
    return (
      <div className="w-[228px] rounded-xl border border-line-strong bg-surface p-2.5 shadow-xl">
        <div className="mb-1.5 flex items-center justify-between text-[9.5px] text-ink">
          <span>借 A 配色 · 留 B 版式</span>
          <span className="rounded bg-white/12 px-1.5 py-0.5 text-[9px] text-white">混搭</span>
        </div>
        <div className="grid grid-cols-2 gap-1.5 text-[9.5px] text-ink-2">
          <div className="rounded-md border border-line bg-surface-2 px-2 py-1">版式 · B 票面秩序</div>
          <div className="rounded-md border border-line bg-surface-2 px-2 py-1">配色 · A 氛围沉浸</div>
          <div className="rounded-md border border-line bg-surface-2 px-2 py-1">画面 · 月夜摄影</div>
          <div className="rounded-md border border-line bg-surface-2 px-2 py-1">文案 · B 票面秩序</div>
        </div>
      </div>
    );
  }

  if (kind === "edit") {
    return (
      <div className="w-[204px] rounded-xl border border-line-strong bg-surface p-2.5 shadow-xl">
        <div className="relative h-24 rounded-lg bg-gradient-to-b from-[#171d3d] to-[#0b0e1f] p-2.5">
          <div className="inline-block rounded border border-dashed border-[#31d1e9] px-1.5 py-0.5 text-[11px] font-semibold text-white">
            月球漫游
          </div>
          <div className="mt-1 text-[9px] text-white/60">12 月 19 日 · 佘山天文台</div>
          <div className="mt-3 h-4 w-full rounded-full bg-[#6247EF] text-center text-[9px] leading-4 font-medium text-white">
            立即报名
          </div>
        </div>
        <div className="mt-1.5 flex items-center justify-between text-[9.5px] text-muted">
          <span>已选中 · 主标题</span>
          <span className="text-jade">v2</span>
        </div>
      </div>
    );
  }

  // generate (default)
  return (
    <div className="w-[244px] rounded-xl border border-line-strong bg-surface p-2.5 shadow-xl">
      <div className="mb-2 flex items-center justify-between text-[9.5px] text-muted">
        <span className="inline-flex items-center gap-1 text-ink-2">
          <Sparkles className="h-2.5 w-2.5 text-accent-bright" />
          3 个差异方向
        </span>
        <span>A · B · C</span>
      </div>
      <div className="grid grid-cols-3 gap-1.5">
        {[
          { label: "A", bg: "from-[#172048] to-[#6247EF]" },
          { label: "B", bg: "from-[#2f1e18] to-[#FF7749]" },
          { label: "C", bg: "from-[#122b27] to-[#14B8A6]" },
        ].map((item) => (
          <div
            key={item.label}
            className={`relative h-20 rounded-lg bg-gradient-to-br ${item.bg} p-1.5`}
          >
            <span className="inline-grid h-4 w-4 place-items-center rounded bg-black/50 text-[8.5px] font-semibold text-white">
              {item.label}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function NodePreviewCard({ kind }: { kind: Kind }) {
  const meta = NODE_META[kind];
  const detail = NODE_DETAILS[kind];
  const iconSrc = NODE_ICON_SRC[kind];
  if (!detail) return null;

  return (
    <div
      key={kind}
      className="altera-glass altera-panel-enter pointer-events-none fixed top-1/2 left-[368px] z-30 hidden w-[328px] -translate-y-1/2 rounded-2xl border border-line p-5 text-ink md:block"
    >
      {/* Header */}
      <div className="flex items-center gap-3">
        {iconSrc ? (
          <img
            src={iconSrc}
            alt={meta.label}
            draggable={false}
            className="h-10 w-10 shrink-0 rounded-xl object-contain shadow-sm"
          />
        ) : (
          <span
            className="grid h-10 w-10 shrink-0 place-items-center rounded-xl text-sm font-semibold"
            style={{
              background: `color-mix(in srgb, ${meta.color} 18%, transparent)`,
              color: meta.color,
            }}
          >
            {meta.label.slice(0, 1)}
          </span>
        )}
        <div className="min-w-0">
          <div className="text-[15px] font-semibold tracking-tight text-ink">{meta.label}</div>
          <div className="truncate text-[12px] text-muted">{detail.subtitle}</div>
        </div>
      </div>

      {/* Rich Description */}
      <p className="mt-3.5 text-[12.5px] leading-[1.65] text-ink-2">{detail.description}</p>

      {/* Node Preview Canvas Stage */}
      <div className="mt-4">
        <div className="mb-2 text-[11.5px] font-medium text-muted">节点预览</div>
        <div className="altera-grid flex h-[176px] items-center justify-center overflow-hidden rounded-2xl border border-line p-3">
          <MiniNodePreview kind={kind} />
        </div>
      </div>

      {/* Bottom Tip */}
      <div className="mt-3.5 flex items-center gap-1.5 text-[11.5px] text-muted">
        <HelpCircle className="h-3.5 w-3.5 shrink-0 opacity-75" />
        <span className="truncate">{detail.hint}</span>
      </div>
    </div>
  );
}
