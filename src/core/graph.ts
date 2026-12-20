export {
  inputs,
  inputLimit,
  connection,
  downstream,
  template,
} from "../features/exploration/graph.ts";
export type { Kind } from "../features/exploration/graph.ts";

import { inputs, type Kind } from "../features/exploration/graph.ts";
import { listNodePlugins, NODE_REGISTRY } from "./nodeRegistry.ts";

export const CORE_KINDS: Kind[] = listNodePlugins("core").map((p) => p.kind);
export const AUX_KINDS: Kind[] = listNodePlugins("aux").map((p) => p.kind);
export const GENE_KINDS = new Set<Kind>(
  listNodePlugins()
    .filter((p) => p.isGene)
    .map((p) => p.kind),
);

// Blank-canvas menus share an order. Editing starts from a source card or wire.
export type AddEntry = Kind | "inspiration";
export const ADD_GROUPS: { title: string; items: AddEntry[] }[] = [
  { title: "常用", items: ["asset", "style", "brief", "palette", "generate", "mix"] },
  { title: "灵感玩法", items: ["inspiration", "mutation"] },
  { title: "设计资产", items: ["dna"] },
  { title: "3D 与材质", items: ["model3d", "material"] },
  { title: "应用与交付", items: ["mockup"] },
];
export function addEntryMeta(entry: AddEntry) {
  return entry === "inspiration"
    ? { label: "灵感随机", tip: "随机组合五个创作条件，锁定喜欢的部分再摇一次", color: "var(--al-accent)" }
    : NODE_META[entry];
}

// Desktop starts with inputs and creation. Image operations live beside their sources.
export const DESKTOP_ADD_GROUPS: typeof ADD_GROUPS = [
  { title: "创作素材", items: ["asset", "brief", "style", "palette"] },
  { title: "创意生成", items: ["generate", "mix"] },
];
export const DESKTOP_TOOLS: AddEntry[] = ["model3d", "mockup"];
export const DESKTOP_ACTIONS: AddEntry[] = ["inspiration", "mutation", "material", "dna"];
const desktopCopy: Partial<Record<AddEntry, [string, string]>> = {
  asset: ["主图", "放入要保留或修改的主体"],
  brief: ["设计需求", "描述想法，锁定必须保留的信息"],
  style: ["参考", "借用图片的配色、构图或质感"],
  palette: ["配色", "创建色板，锁定品牌色并跨稿复用"],
  generate: ["探索", "从素材和需求出发，生成多个方向"],
  mix: ["混搭", "挑选不同方案的画面、颜色和版式，合成一稿"],
  inspiration: ["随机灵感", "生成一组可锁定、可修改的设计需求"],
  mutation: ["生成变体", "从一张原稿试出三种变化，固定喜欢的效果"],
  material: ["换材质", "替换主体或选区的质感，保留原图"],
  dna: ["提取风格", "从参考图提取可单独复用的特征"],
  model3d: ["3D 模型", "导入或选用白模，调整机位与布光"],
  mockup: ["样机", "把设计稿放入实景，预览并导出提案"],
};
export function entryCopy(entry: AddEntry, desktop: boolean) {
  const copy = desktop && desktopCopy[entry];
  return copy ? { label: copy[0], tip: copy[1] } : addEntryMeta(entry);
}

export function compatibleDownstream(fromKind: Kind): Kind[] {
  const priority: Partial<Record<Kind, Kind[]>> = {
    asset: ["generate", "style", "palette", "dna", "edit", "mutation", "material"],
    generate: ["generate", "mix", "edit", "mockup", "mutation"],
    edit: ["generate", "mix", "mockup"],
    mix: ["generate", "edit", "mockup"],
  };
  const candidates = Array.from(new Set([...(priority[fromKind] ?? []), ...CORE_KINDS, ...AUX_KINDS]));
  return candidates.filter((target) => {
    if (target === fromKind && target !== "generate" && target !== "mutation") return false;
    return inputs[target].includes(fromKind);
  });
}

export interface NodeMeta {
  label: string;
  color: string;
  tip: string;
  group: "core" | "aux" | "legacy";
}

export const NODE_META: Record<Kind, NodeMeta> = Object.fromEntries(
  Object.values(NODE_REGISTRY).map((plugin) => [
    plugin.kind,
    {
      label: plugin.label,
      color: plugin.color,
      tip: plugin.tip,
      group: plugin.group,
    },
  ]),
) as Record<Kind, NodeMeta>;
