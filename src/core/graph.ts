export {
  inputs,
  inputLimit,
  connection,
  downstream,
  template,
} from "../features/exploration/graph.ts";
export type { Kind } from "../features/exploration/graph.ts";

import { inputs, type Kind } from "../features/exploration/graph.ts";

export const CORE_KINDS: Kind[] = ["asset", "brief", "style", "generate"];
export const AUX_KINDS: Kind[] = ["palette", "edit"];
export const GENE_KINDS = new Set<Kind>(["palette", "style"]);

export function compatibleDownstream(fromKind: Kind): Kind[] {
  const candidates: Kind[] = [...CORE_KINDS, ...AUX_KINDS];
  return candidates.filter((target) => {
    if (target === fromKind && target !== "generate") return false;
    return inputs[target].includes(fromKind);
  });
}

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
    tip: "容器型参考组，直接收纳 1–4 张图提炼风格",
    group: "core",
  },
  generate: {
    label: "探索",
    color: "#8b74ff",
    tip: "内置画幅与骨架锁定，产出 3 张可独立操作的方向卡",
    group: "core",
  },
  palette: {
    label: "配色",
    color: "#f472b6",
    tip: "可跨分支复用的色板资产块，支持主色锁定",
    group: "aux",
  },
  layout: {
    label: "排版",
    color: "#f59e0b",
    tip: "兼容旧画布的独立排版节点（新版已内置于探索）",
    group: "legacy",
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
