import type { ArtworkSpec, CanvasNode, CanvasEdge, DirectionItem } from "./types.ts";
import { captureDirection } from "./directions.ts";

// A poster's image is one layer. Its frame and text do not follow a crop of that layer.
export function editImagePatch(
  original: ArtworkSpec | undefined, image: string, ratio?: string,
): { artwork: ArtworkSpec; image?: string } {
  if (original && original.mode !== "visual") {
    return { artwork: { ...original, image }, image: undefined };
  }
  return {
    image,
    artwork: {
      layout: "hero", bg: "#161615", fg: "#EEEEEC", accent: "#D4D4D0", colors: [],
      ...original, mode: "visual", image, ratio: ratio || original?.ratio || "1:1",
      title: "", sub: "", badge: "", cta: "",
    },
  };
}

// Only untouched previews can follow a wire. A saved edit or a mix is a fixed snapshot.
export function canFollowEdit(node: CanvasNode) {
  return (
    node.kind === "edit" &&
    !node.origins &&
    !node.versions?.length &&
    (!node.artwork || !!node.editLink)
  );
}

export function editInputChanged(draft: Partial<CanvasNode>, current: CanvasNode) {
  const before = draft.editLink,
    now = current.editLink;
  return (
    !!before &&
    (!now ||
      before.sourceId !== now.sourceId ||
      before.label !== now.label ||
      before.directionId !== now.directionId ||
      before.version !== now.version ||
      current.artwork?.image !== draft.artwork?.image)
  );
}

export function assetArtwork(source: CanvasNode, old?: ArtworkSpec): ArtworkSpec | undefined {
  if (!source.image) return;
  const ratio = source.analyzedRatio || "1:1";
  if (
    old?.originalImage &&
    old.image === source.image &&
    old.ratio === ratio &&
    old.nativeSize?.[0] === source.analyzedSize?.[0] &&
    old.nativeSize?.[1] === source.analyzedSize?.[1]
  )
    return old;
  return {
    mode: "visual",
    image: source.image,
    originalImage: true,
    nativeSize: source.analyzedSize,
    layout: "hero",
    ratio,
    bg: "#161615",
    fg: "#FFFFFF",
    accent: "#8B74FF",
    colors: [],
    title: "",
    sub: "",
    badge: "",
    cta: "",
  };
}

export function snapshotOrigin(node: CanvasNode, nodes: CanvasNode[], directionId?: string) {
  const source = node.editLink ? nodes.find((n) => n.id === node.editLink?.sourceId) : node;
  const id = directionId ?? node.editLink?.directionId;
  if (!id || !source?.directions) return;
  const index = source.directions.findIndex((d) => d.id === id);
  const slot = captureDirection(source, index);
  if (slot && (!node.editLink || node.artwork === slot.artwork))
    return { layout: slot, color: slot };
}

function previewReason(
  source: CanvasNode | null | undefined,
  card: CanvasNode,
  dir?: DirectionItem,
  label?: string,
) {
  if (source === null) return "有多个底稿，请只保留一条输入线";
  if (!source) return card.artwork ? "已断开，保留上次预览" : "请连接探索卡或参考图";
  if (source.disabled || card.disabled) return "输入已暂停";
  if (source.kind === "mutation") return source.mutationResult && !source.stale ? "跟随灵感突变采用稿" : "等待采用灵感方向";
  if (source.kind === "material") return source.image && !source.stale ? "跟随材质转换结果" : "等待应用最新材质";
  if (source.kind === "model3d") return source.image ? "跟随 3D 快照 #" + source.id : "等待生成 3D 快照";
  if (source.kind === "asset") return source.image ? "跟随参考图 #" + source.id : "等待上传图片";
  if (source.kind === "mix") return source.artwork ? "跟随混搭稿 #" + source.id : "等待混搭生成结果";
  if (!dir?.artwork) return label ? "方向 " + label + " 暂不可用，请切换方向" : "等待探索生成方向";
  if (dir.error) return "本次生成失败，保留上次方向";
  if (source.status === "running") return "正在生成，暂时显示上一版";
  if (source.status === "error") return "上游生成失败，保留上次预览";
  if (source.stale) return "上游待更新，保留当前预览";
  return "跟随方向 " + dir.label + " · v" + (dir.version ?? 1);
}

// Materialize the same immutable artwork for rendering, exporting and editing.
// Labels identify slots across runs, even when one direction failed and indices shifted.
export function syncEditInputs(nodes: CanvasNode[], edges: CanvasEdge[]): CanvasNode[] {
  if (!nodes.some(canFollowEdit)) return nodes;
  const byId = new Map(nodes.map((n) => [n.id, n]));
  // A legacy graph may have multiple sources. Never choose one by array order.
  const inputs = new Map<number, CanvasNode | null>();
  for (const edge of edges) {
    const source = byId.get(edge.from);
    if (
      source?.kind !== "generate" &&
      source?.kind !== "asset" &&
      source?.kind !== "mutation" &&
      source?.kind !== "material" &&
      source?.kind !== "model3d" &&
      source?.kind !== "mix"
    )
      continue;
    inputs.set(edge.to, inputs.has(edge.to) ? null : source);
  }
  let changed = false;
  const next = nodes.map((n) => {
    if (!canFollowEdit(n)) return n;
    const src = inputs.get(n.id);
    const old = n.editLink;
    if (src === undefined && !old) return n;
    const same = src && old?.sourceId === src.id;
    const label = same ? old?.label : undefined;
    const dir =
      src?.kind === "generate"
        ? label
          ? src.directions?.find((d) => d.label === label)
          : (src.directions?.find((d) => Boolean(d.artwork)) ?? src.directions?.[0])
        : undefined;
    const art =
      src && !src.disabled && !n.disabled
        ? src.kind === "asset" || src.kind === "model3d" || (src.kind === "material" && !src.stale)
          ? assetArtwork(src, n.artwork)
          : src.kind === "mix" || (src.kind === "mutation" && !src.stale && src.mutationResult)
            ? src.artwork
            : dir?.artwork
        : undefined;
    const artwork = art ?? (same || !src ? n.artwork : undefined);
    const usable = !!art && src?.status !== "running" && src?.status !== "error" && !dir?.error;
    const stale = !!(artwork && (!usable || src?.stale));
    const reason = previewReason(src, n, dir, label);
    // Only a direction still present on the connected exploration can be reused.
    // A disconnected or failed slot can also display n.artwork, but only as history.
    const retainedDirection = !!(usable && dir && src?.stale);
    const editLink = {
      sourceId: src?.id,
      label: art ? dir?.label : label,
      version: dir && art ? (dir.version ?? 1) : same ? old?.version : undefined,
      directionId: dir && art ? dir.id : same ? old?.directionId : undefined,
      ...(retainedDirection && { retainedDirection: true }),
    };
    const status = stale ? ("stale" as const) : artwork ? ("ready" as const) : ("idle" as const);
    if (
      old &&
      old.sourceId === editLink.sourceId &&
      old.label === editLink.label &&
      old.version === editLink.version &&
      old.directionId === editLink.directionId &&
      !!old.retainedDirection === retainedDirection &&
      n.artwork === artwork &&
      n.reason === reason &&
      n.status === status &&
      !!n.stale === stale
    )
      return n;
    changed = true;
    return { ...n, artwork, image: undefined, editLink, reason, status, stale };
  });
  return changed ? next : nodes;
}
