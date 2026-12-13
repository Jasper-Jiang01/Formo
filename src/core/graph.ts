export { inputs, connection, downstream, template } from "../features/exploration/graph.ts";
export type { Kind } from "../features/exploration/graph.ts";

import type { Kind } from "../features/exploration/graph.ts";

export const CORE_KINDS: Kind[] = ["asset", "brief", "style", "generate"];
export const AUX_KINDS: Kind[] = ["palette", "layout", "edit"];
export const GENE_KINDS = new Set<Kind>(["palette", "layout", "style"]);

export interface NodeMeta {
  label: string;
  color: string;
  tip: string;
  group: "core" | "aux" | "legacy";
}

export const NODE_META: Record<Kind, NodeMeta> = {
  asset: {
    label: "参考",
    color: "#14b8a6",
    tip: "拖入单图，一键拆解可借鉴的视觉基因",
    group: "core",
  },
  brief: {
    label: "需求",
    color: "#4d8eff",
    tip: "一句话起步，锁定事实并展开创意切入点",
    group: "core",
  },
  style: {
    label: "情绪板",
    color: "#22d3ee",
    tip: "1–4 张参考打组，提炼可复用风格语言",
    group: "core",
  },
  generate: {
    label: "探索",
    color: "#8b74ff",
    tip: "默认 3 个差异方向，支持单版分支与跨稿混搭",
    group: "core",
  },
  palette: {
    label: "配色",
    color: "#f472b6",
    tip: "提取色阶、锁定主色或手动微调",
    group: "aux",
  },
  layout: {
    label: "排版",
    color: "#f59e0b",
    tip: "构图骨架与画幅比例",
    group: "aux",
  },
  edit: {
    label: "编辑",
    color: "#c084fc",
    tip: "改字换色或局部 AI 修改，保留上游",
    group: "aux",
  },
  export: {
    label: "导出",
    color: "#fb923c",
    tip: "兼容旧画布的导出节点",
    group: "legacy",
  },
};
