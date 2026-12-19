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

export function compatibleDownstream(fromKind: Kind): Kind[] {
  const candidates: Kind[] = [...CORE_KINDS, ...AUX_KINDS];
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
