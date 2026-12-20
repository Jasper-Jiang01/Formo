import type { CanvasNode, CanvasEdge, ArtworkSpec } from "./types.ts";
import { fingerprintParts, imageFingerprint } from "./inputSignature.ts";
import {
  buildFullLayerColors,
  collectLockedHexes,
  enforceArtworkContrast,
  isHexLocked,
} from "./artworkQuality.ts";
import { hexToOklab, oklabToHex, normalizeHex } from "../features/exploration/colorUtils.ts";
import { variants } from "../features/exploration/posterLayouts.ts";

export const MUTATION_WIDTH = 526;
export const MUTATION_AXES = [
  { bit: 1, label: "配色" },
  { bit: 2, label: "构图" },
  { bit: 4, label: "纹理" },
] as const;
export const MUTATION_LEVELS = ["微调", "适中", "大胆"] as const;

// Each direction has an art direction for the optional model and a reproducible local treatment.
export const CONCEPTS = [
  {
    name: "深海蓝晒",
    palette: ["#080C3E", "#1756C9", "#95E7EB", "#FFF9D9"],
    frame: "推近",
    grain: "银盐",
    hint: "用蓝晒工艺表现轮廓和通透的光",
    idea: "cyanotype botanical print, deep indigo photogram with luminous silhouettes",
  },
  {
    name: "夕阳剪纸",
    palette: ["#361332", "#BD2743", "#FF7947", "#FFEDB4"],
    frame: "错层",
    grain: "纸纹",
    hint: "让纸张层次和剪影投下夕阳般的阴影",
    idea: "a sunset theatre of sculpted paper layers, crisp cut edges and dimensional shadows",
  },
  {
    name: "电光网点",
    palette: ["#151028", "#5923BC", "#F157BA", "#DFFE69"],
    frame: "切片",
    grain: "网点",
    hint: "把主体变成大幅丝网印刷的主角",
    idea: "an electric oversized pop screen print, misregistered comic halftones and neon ink",
  },
  {
    name: "苔原胶片",
    palette: ["#091E22", "#26615B", "#B1BC70", "#F9E9BF"],
    frame: "偏移",
    grain: "银盐",
    hint: "把主体放入晨雾中的苔藓花园",
    idea: "a lush hidden moss garden in morning mist, analog medium-format photography",
  },
  {
    name: "橘红套印",
    palette: ["#250E15", "#F13E20", "#FA9476", "#FFF3DD"],
    frame: "回声",
    grain: "套印",
    hint: "用重复图形演绎复古套印海报",
    idea: "bold Bauhaus exhibition graphics, playful repeating abstract forms in a two-ink risograph",
  },
  {
    name: "月光银幕",
    palette: ["#0B1218", "#4F5769", "#ADB6C7", "#FFF8ED"],
    frame: "分镜",
    grain: "线刻",
    hint: "把月球地貌和银色刻线融入画面",
    idea: "cinematic lunar landscape, surreal negative space, hand-engraved silver details",
  },
  {
    name: "极光透镜",
    palette: ["#0E113D", "#323CAA", "#16CDA0", "#FEF9C2"],
    frame: "切片",
    grain: "套印",
    hint: "让光穿过棱镜，形成极光般的折射",
    idea: "refractive optical prisms and aurora light, experimental kinetic photography",
  },
  {
    name: "铜版旧梦",
    palette: ["#281D1E", "#75463C", "#E3A865", "#FFEEC5"],
    frame: "分镜",
    grain: "线刻",
    hint: "用博物馆图鉴里的铜版画表现主体",
    idea: "a museum specimen in a historic copperplate atlas, delicate engraved hatching",
  },
  {
    name: "薄荷拼贴",
    palette: ["#111D41", "#127985", "#68EBCC", "#FFF3D2"],
    frame: "错层",
    grain: "纸纹",
    hint: "用撕纸和色块拼出独立杂志的质感",
    idea: "playful cut-and-paste zine collage, torn paper relief and tropical color fields",
  },
  {
    name: "莓果幻影",
    palette: ["#290936", "#9B2866", "#FF80A3", "#FFF2DA"],
    frame: "回声",
    grain: "银盐",
    hint: "把漂浮的花瓣与主体做双重曝光",
    idea: "a dreamy double exposure of floating petals and a monumental subject in a pink sky",
  },
  {
    name: "沙丘日照",
    palette: ["#301447", "#9A3356", "#F49A30", "#FFFCC7"],
    frame: "偏移",
    grain: "网点",
    hint: "用巨大的落日和沙丘衬托主体",
    idea: "a sun-drunk desert travel print, sculptural dunes and an immense solar disc",
  },
  {
    name: "午夜霓虹",
    palette: ["#0D082B", "#2229B6", "#01CDFA", "#FFD6EB"],
    frame: "推近",
    grain: "套印",
    hint: "营造雨后夜市的反光和霓虹氛围",
    idea: "neo-noir night market in the rain, glowing neon edges and cinematic reflections",
  },
] as const;

export type MutationSlot = { theme: number; level: number; axes: number; pinned: boolean };
export type MutationState = { round: number; level: number; axes: number; slots: MutationSlot[] };
export type MutationResult = {
  sourceStamp: string;
  pick: MutationSlot;
  method: "local" | "ai";
  warning?: string;
};
const bounded = (n: unknown, min: number, max: number, fallback: number) =>
  typeof n === "number" && Number.isInteger(n) && n >= min && n <= max ? n : fallback;
export function mutationState(state?: Partial<MutationState>): MutationState {
  const axes = bounded(state?.axes, 1, 7, 7),
    level = bounded(state?.level, 0, 2, 1);
  const used = new Set<number>();
  const slots = [0, 1, 2].map((i) => {
    const slot = state?.slots?.[i];
    let theme = bounded(slot?.theme, 0, CONCEPTS.length - 1, i);
    while (used.has(theme)) theme = (theme + 1) % CONCEPTS.length;
    used.add(theme);
    return slot?.pinned
      ? {
          theme,
          pinned: true,
          level: bounded(slot.level, 0, 2, level),
          axes: bounded(slot.axes, 1, 7, axes),
        }
      : { theme, pinned: false, level, axes };
  });
  return { round: bounded(state?.round, 1, 1000000, 1), axes, level, slots };
}

export function rerollMutation(state: MutationState, only?: number): MutationState {
  if (!state.slots.some((s, i) => !s.pinned && (only === undefined || i === only))) return state;
  // Keep each column in its own family. Four consecutive groups expose
  // every concept, even when the user changes just one column at a time.
  const stay = (s: MutationSlot, i: number) => s.pinned || (only !== undefined && only !== i);
  const used = state.slots.filter(stay).map((s) => s.theme);
  const slots = state.slots.map((slot, i) => {
    if (stay(slot, i)) return slot;
    const choices = [3, 6, 9]
      .map((step) => (slot.theme + step) % CONCEPTS.length)
      .filter((n) => !used.includes(n));
    // The poster renderer has four textures. Avoid collisions with a
    // pinned texture when this is the only visible difference.
    const theme =
      state.axes === 4
        ? (choices.find((n) => used.every((id) => id % 4 !== n % 4)) ?? choices[0]!)
        : choices[0]!;
    used.push(theme);
    return { ...slot, theme };
  });
  return { ...state, round: state.round + 1, slots };
}

export function mutationKey(slot: MutationSlot) {
  return [slot.theme, slot.axes, slot.level].join("/");
}
export function mutationDescription(slot: MutationSlot, poster = false) {
  const concept = CONCEPTS[slot.theme]!;
  return [
    slot.axes & 1 ? "换色" : null,
    slot.axes & 2 ? (poster ? "重排版式" : concept.frame) : null,
    slot.axes & 4 ? (poster ? "印刷肌理" : concept.grain) : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

export function mutationSource(nodes: CanvasNode[], edges: CanvasEdge[], id: number) {
  const incoming = edges.filter((e) => e.to === id);
  return incoming.length === 1 && !incoming[0]?.dimension
    ? nodes.find((n) => n.id === incoming[0]?.from)
    : undefined;
}

export function mutationInput(node: CanvasNode, source?: CanvasNode) {
  if (!source || source.disabled) return;
  const retained = source.kind === "edit" && source.stale && source.editLink?.retainedDirection
    ? source.editLink
    : undefined;
  if (source.stale && !retained) return;
  const committed = source.kind === "mutation" && source.mutationResult;
  if (!committed && (source.status === "running" || source.status === "error")) return;
  const dir =
    source.kind === "generate"
      ? node.upstreamDirectionLabel
        ? source.directions?.find((d) => d.label === node.upstreamDirectionLabel)
        : source.directions?.find((d) => d.artwork && !d.error)
      : undefined;
  if (source.kind === "generate" && (!dir || dir.error)) return;
  if (source.kind === "mutation" && !source.mutationResult) return;
  if (source.kind === "material" && !source.materialResult) return;
  const art = dir?.artwork ?? source.artwork;
  const image = art?.image ?? (art ? undefined : source.image);
  if (!art && !image) return;
  const artwork: ArtworkSpec = art ?? {
    mode: "visual",
    layout: "hero",
    image,
    originalImage: true,
    nativeSize: source.analyzedSize,
    ratio: source.analyzedRatio || "1:1",
    bg: "#191918",
    fg: "#ffffff",
    accent: "#9a95fc",
    colors: source.analyzedColors ?? [],
    title: "",
    sub: "",
    badge: "",
    cta: "",
  };
  const locks = dir?.locks ?? source;
  const lockedColors = [...collectLockedHexes(locks.lockColor, locks.lockedColors)];
  const sourceStamp = fingerprintParts([
    source.id,
    dir?.label,
    dir?.version,
    // Adopting a displayed older direction is a separate decision from adopting a fresh result.
    ...(retained ? ["retained", retained.sourceId, retained.directionId, retained.label, retained.version] : []),
    JSON.stringify({
      ...artwork,
      image: imageFingerprint(image),
      quality: undefined,
      productVerification: undefined,
    }),
    ...lockedColors,
  ]);
  return {
    sourceStamp,
    artwork,
    lockedColors,
    label: dir?.label,
    poster: artwork.mode !== "visual",
  };
}
export type MutationInput = NonNullable<ReturnType<typeof mutationInput>>;

export function mutatePoster(
  input: MutationInput,
  pick: MutationSlot,
  image = input.artwork.image,
): ArtworkSpec {
  const original = input.artwork,
    theme = CONCEPTS[pick.theme]!;
  const next = { ...original, image, quality: undefined, productVerification: undefined };
  const fixed = isHexLocked(new Set(input.lockedColors));
  if (pick.axes & 1) {
    const [dark, mid, bright, light] = theme.palette;
    const reverse = pick.theme % 3 === 1;
    const keep = (a: string, b: string) => (fixed(a) ? a : b);
    const tint = (a: string, b: string) => {
      if (fixed(a)) return a;
      const origin = hexToOklab(normalizeHex(a) || b),
        end = hexToOklab(b);
      const t = [0.41, 0.82, 1][pick.level]!;
      return oklabToHex({
        L: origin.L + (end.L - origin.L) * t,
        a: origin.a + (end.a - origin.a) * t,
        b: origin.b + (end.b - origin.b) * t,
      });
    };
    const bg = tint(original.layerColors?.bg || original.bg, reverse ? light : dark);
    const fg = tint(original.fg, reverse ? dark : light);
    const accent = tint(original.accent, reverse ? mid : bright);
    next.layerColors = buildFullLayerColors(original, { bg, fg, accent }, keep);
    next.bg = next.layerColors.bg ?? bg;
    next.fg = fg;
    next.accent = accent;
    next.colors = [...new Set([next.bg, accent, fg, ...input.lockedColors, ...theme.palette])];
  }
  if (pick.axes & 2) {
    const layouts = ["hero", "split", "ticket", "grid"] as const;
    const others = layouts.filter((l) => l !== original.layout);
    const current = original.layoutVariant ?? "classic";
    const choices = variants.filter((v) => v !== current);
    const group = Math.floor(pick.theme / 3);
    const column = pick.theme % 3;
    if (pick.level === 0) {
      // Make just one layout change at a time.
      next.layout = group === 0 ? original.layout : others[column]!;
      next.layoutVariant =
        group === 0 ? choices[column]! : group === 1 ? current : choices[group - 2]!;
    } else {
      next.layout = others[column]!;
      next.layoutVariant = [...choices, current][(group + column + pick.level) % variants.length]!;
    }
    if (pick.level === 2) next.typography = pick.theme % 2 ? "display" : "compact";
  }
  if (pick.axes & 4) {
    next.texture = (["linen", "lines", "dots", "mesh"] as const)[pick.theme % 4];
    next.textureOpacity = [0.06, 0.14, 0.23][pick.level];
  }
  // Leave every copy field verbatim, including required facts and manual edits.
  const adjusted = enforceArtworkContrast(next, fixed);
  if (!adjusted.conflicts.length) return adjusted.artwork;
  // Locked text can conflict with the inverted palette. Use the existing
  // legible background instead of silently changing the brand color.
  const bg = original.layerColors?.bg || original.bg;
  const fallback = enforceArtworkContrast(
    {
      ...next,
      bg,
      layerColors: { ...next.layerColors, bg },
      colors: [...new Set([bg, ...next.colors.filter((c) => c !== next.bg)])],
    },
    fixed,
  );
  if (fallback.conflicts.length)
    throw new Error("锁定文字与背景的对比度不足，请先调整原稿配色或解除文字颜色锁定");
  return fallback.artwork;
}

export function mutationPrompt(input: MutationInput, pick: MutationSlot) {
  const c = CONCEPTS[pick.theme]!;
  return [
    "Create one intentional alternate art direction for this image. Keep the subject recognisable, preserve its identity, exact markings and aspect ratio.",
    [
      "Subtle variation. Stay close to the reference.",
      "Explore a clearly distinct art direction.",
      "Radically reimagine the visual world with an unexpected scale or atmosphere.",
    ][pick.level],
    "Creative inspiration: " + c.idea + ". The following constraints take priority.",
    pick.axes & 1
      ? "Palette: " + c.palette.join(", ") + "."
      : "Preserve the original palette and color relationships.",
    pick.axes & 2
      ? "Explore a new framing and deliberate negative space."
      : "Keep composition, camera, subject position and scale fixed.",
    pick.axes & 4
      ? "Explore tactile textures and print detail."
      : "Keep original materials, surface texture and lighting unchanged.",
    input.lockedColors.length
      ? "Preserve these exact colors: " + input.lockedColors.join(", ") + "."
      : "",
    "Do not add any text, letters, numbers, captions, typography, signs or UI. Never add a frame or a collage of options.",
  ]
    .filter(Boolean)
    .join(" ");
}

export function mutationAsset(n: CanvasNode): CanvasNode {
  if (n.kind !== "mutation") return n;
  if (n.stale || !n.image || !n.mutationResult || !n.artwork)
    return { ...n, image: undefined, artwork: undefined };
  return {
    id: n.id,
    x: n.x,
    y: n.y,
    width: n.width,
    kind: "asset",
    name: n.name,
    role: "作为主图",
    image: n.image,
    analyzedSize: n.analyzedSize,
    analyzedRatio: n.artwork.ratio,
  };
}

export function syncMutationInputs(nodes: CanvasNode[], edges: CanvasEdge[]) {
  if (!nodes.some((n) => n.kind === "mutation" && n.mutationResult)) return nodes;
  let changed = false;
  const invalid = new Set<number>();
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const visited = new Set<number>();
  function check(n: CanvasNode) {
    if (n.kind !== "mutation" || !n.mutationResult || visited.has(n.id)) return;
    visited.add(n.id);
    const source = mutationSource(nodes, edges, n.id);
    if (source?.kind === "mutation") check(source);
    const input = mutationInput(n, source && byId.get(source.id));
    const stale = input?.sourceStamp !== n.mutationResult.sourceStamp;
    if (stale === !!n.stale) return;
    if (stale) invalid.add(n.id);
    changed = true;
    byId.set(n.id, {
      ...n,
      stale,
      status: n.status === "running" ? "running" : stale ? "stale" : "ready",
    });
  }
  nodes.forEach(check);
  if (!changed) return nodes;
  const children = new Set(edges.filter((e) => invalid.has(e.from)).map((e) => e.to));
  return nodes.map((n) =>
    n.kind === "generate" && children.has(n.id)
      ? { ...n, stale: true, status: "stale" as const }
      : byId.get(n.id)!,
  );
}
