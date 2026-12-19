import type { CanvasEdge, CanvasNode } from "./types.ts";
import { fingerprintParts, imageFingerprint } from "./inputSignature.ts";

export const MATERIALS = [
  {
    id: "chrome",
    name: "液态银",
    finish: "mirror-polished liquid silver chrome with sweeping dark and bright studio reflections",
  },
  {
    id: "gold",
    name: "拉丝金",
    finish: "satin champagne gold with fine directional brushed metal grain",
  },
  {
    id: "glass",
    name: "冰玻璃",
    finish: "translucent aqua glass with thick refractive edges and crisp caustics",
  },
  {
    id: "ceramic",
    name: "青瓷",
    finish: "pale celadon porcelain under a smooth glossy fired glaze",
  },
  {
    id: "plush",
    name: "绒毛",
    finish: "soft dusty rose plush with short, fine directional fibers and a fuzzy silhouette",
  },
  {
    id: "wood",
    name: "胡桃木",
    finish: "carved warm walnut with curved growth rings, fine pores and a satin finish",
  },
] as const;

export type MaterialId = (typeof MATERIALS)[number]["id"];
export interface MaterialSettings {
  preset: MaterialId;
  strength: number;
  keepColor: boolean;
  subjectOnly: boolean;
}

export const DEFAULT_MATERIAL: MaterialSettings = {
  preset: "chrome",
  strength: 85,
  keepColor: false,
  subjectOnly: false,
};

export function materialSettings(settings?: Partial<MaterialSettings>): MaterialSettings {
  const strength = settings?.strength;
  return {
    preset: MATERIALS.find((item) => item.id === settings?.preset)?.id ?? DEFAULT_MATERIAL.preset,
    strength:
      typeof strength === "number" && Number.isFinite(strength)
        ? Math.max(1, Math.min(100, Math.round(strength)))
        : DEFAULT_MATERIAL.strength,
    keepColor: settings?.keepColor === true,
    subjectOnly: settings?.subjectOnly === true,
  };
}

export function materialPrompt(settings: MaterialSettings) {
  const item = MATERIALS.find((m) => m.id === settings.preset)!;
  return [
    "Edit the supplied image. Re-render surface material only.",
    settings.subjectOnly
      ? "Only treat the main foreground object. Keep the background unchanged."
      : "Treat all visible surfaces consistently across the image.",
    "New material: " + item.finish + ".",
    settings.keepColor
      ? "Retain each original hue, overriding the material's default tint."
      : "Use the material's natural color.",
    "Material strength " +
      settings.strength +
      "/100. Preserve silhouette, geometry, composition, camera, light direction and all existing markings.",
    "Do not add any text, logos, labels, frames, watermarks or objects.",
  ].join(" ");
}

export function materialInput(node: CanvasNode, source?: CanvasNode) {
  if (
    !source ||
    source.disabled ||
    source.stale ||
    source.status === "running" ||
    source.status === "error"
  )
    return undefined;
  const direction =
    source.kind === "generate"
      ? node.upstreamDirectionLabel
        ? source.directions?.find((d) => d.label === node.upstreamDirectionLabel)
        : source.directions?.find((d) => d.artwork?.image && !d.error)
      : undefined;
  const image =
    source.kind === "generate"
      ? direction?.artwork?.image
      : source.kind === "edit" || source.kind === "mix"
        ? (source.artwork?.image ?? source.image)
        : source.image;
  if (!image || direction?.error) return undefined;
  const settings = materialSettings(node.materialSettings);
  const sourceStamp = fingerprintParts([
    source.id,
    direction?.label,
    direction?.version,
    imageFingerprint(image),
  ]);
  const mask =
    settings.subjectOnly && node.materialSelection?.sourceStamp === sourceStamp
      ? node.materialSelection.image
      : undefined;
  const stamp = fingerprintParts([
    sourceStamp,
    settings.preset,
    settings.strength,
    settings.keepColor,
    settings.subjectOnly,
    imageFingerprint(mask),
  ]);
  return { image, stamp, sourceStamp, mask, label: direction?.label };
}

export function materialSource(nodes: CanvasNode[], edges: CanvasEdge[], id: number) {
  const incoming = edges.filter((edge) => edge.to === id);
  return incoming.length === 1 ? nodes.find((n) => n.id === incoming[0]!.from) : undefined;
}

// Only a committed result acts as a main image. Never forward its source, old pixels or a draft.
export function materialAsset(node: CanvasNode): CanvasNode {
  if (node.kind !== "material") return node;
  const { materialSelection: _selection, ...committed } = node;
  if (node.stale || !node.image || !node.materialResult) return { ...committed, image: undefined };
  return { ...committed, kind: "asset", role: "作为主图" };
}

export function syncMaterialInputs(nodes: CanvasNode[], edges: CanvasEdge[]) {
  if (!nodes.some((n) => n.kind === "material" && n.image)) return nodes;
  const invalid = new Set<number>();
  let changed = false;
  const synced = nodes.map((n) => {
    if (n.kind !== "material" || !n.image) return n;
    const input = materialInput(n, materialSource(nodes, edges, n.id));
    const stale = !input || input.stamp !== n.materialResult?.stamp;
    const expected = stale ? "stale" : "ready";
    const inconsistent = (n.status === "ready" || n.status === "stale") && n.status !== expected;
    if (stale === !!n.stale && !inconsistent) return n;
    // A pending job validates its input again before publishing any result.
    if (stale) invalid.add(n.id);
    changed = true;
    if (n.status === "running") return { ...n, stale };
    return { ...n, stale, status: stale ? ("stale" as const) : ("ready" as const) };
  });
  if (!changed) return nodes;
  const children = new Set(edges.filter((e) => invalid.has(e.from)).map((e) => e.to));
  return synced.map((n) =>
    n.kind === "generate" && children.has(n.id)
      ? { ...n, stale: true, status: "stale" as const }
      : n,
  );
}
