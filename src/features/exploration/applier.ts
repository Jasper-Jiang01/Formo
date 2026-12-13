/**
 * 4. 确定性多维画布执行器 (Applier V0.2)
 *
 * 支持 3 类双分支创建（配色 / 版式 / 视觉风格 DNA）与单维一键回填原稿，
 * 全部运行在单步原子历史事务中，任一步失败即完整回滚。
 */

import type {
  BranchMeta,
  ColorProposal,
  CreatedBranchResult,
  LayoutProposal,
  PaletteSnapshot,
  Rect,
  SceneNode,
  StyleProposal,
} from './types.ts';
import type { CanvasAdapter } from './canvasAdapter.ts';
import { getFrameRect } from './canvasAdapter.ts';
import { applyLayoutArchetypeToFrame } from './layoutEngine.ts';
import { applyStyleMorphologyToFrame } from './styleEngine.ts';

function rectsOverlap(a: Rect, b: Rect, padding = 28): boolean {
  return !(
    a.x + a.width + padding <= b.x ||
    b.x + b.width + padding <= a.x ||
    a.y + a.height + padding <= b.y ||
    b.y + b.height + padding <= a.y
  );
}

/**
 * 为待创建的 N 个副本计算完全不与现有顶层画板重叠的坐标（支持不同尺寸画框）
 */
export function computeCollisionFreePositions(
  sourceBounds: Rect,
  existingBounds: Rect[],
  count = 2,
  targetSizes?: Array<{ width: number; height: number }>
): Array<{ x: number; y: number }> {
  const gap = Math.max(64, Math.round(sourceBounds.width * 0.14));
  // Keep siblings together, reserve vertical room for their toolbars.
  if (count === 2) {
    const a = targetSizes?.[0] ?? sourceBounds,
      b = targetSizes?.[1] ?? sourceBounds;
    const h = a.height + b.height + 110;
    const top = sourceBounds.y + (sourceBounds.height - h) / 2;
    const slot = {
      x: sourceBounds.x + sourceBounds.width + 150,
      y: top,
      width: Math.max(a.width, b.width),
      height: h,
    };
    for (const other of [...existingBounds].sort((l, r) => l.x - r.x)) {
      if (rectsOverlap(slot, other, 80)) slot.x = other.x + other.width + 150;
    }
    return [
      { x: slot.x, y: top },
      { x: slot.x, y: top + a.height + 110 },
    ];
  }
  const occupied: Rect[] = [...existingBounds];
  const results: Array<{ x: number; y: number }> = [];

  for (let i = 0; i < count; i++) {
    const w = targetSizes?.[i]?.width ?? sourceBounds.width;
    const h = targetSizes?.[i]?.height ?? sourceBounds.height;
    let placed: Rect | null = null;

    for (let row = 0; row < 5 && !placed; row++) {
      const y = sourceBounds.y + row * (Math.max(sourceBounds.height, h) + gap + 36);
      const startX = row === 0 ? sourceBounds.x + sourceBounds.width + gap : sourceBounds.x;

      for (let col = 0; col < 14; col++) {
        const x = startX + col * (Math.max(sourceBounds.width, w) + gap);
        const candidate: Rect = { x, y, width: w, height: h };
        const hasConflict = occupied.some((box) => rectsOverlap(candidate, box, 28));
        if (!hasConflict) {
          placed = candidate;
          break;
        }
      }
    }

    if (!placed) {
      const maxRight = occupied.reduce(
        (max, b) => Math.max(max, b.x + b.width),
        sourceBounds.x + sourceBounds.width
      );
      placed = { x: maxRight + gap, y: sourceBounds.y, width: w, height: h };
    }

    occupied.push(placed);
    results.push({ x: placed.x, y: placed.y });
  }

  return results;
}

export function pickPreviewSwatches(snapshot: PaletteSnapshot, tokenMap: Record<string, string>): string[] {
  const orderedRoles = ['canvas_bg', 'surface', 'accent', 'text'] as const;
  const swatches: string[] = [];

  for (const role of orderedRoles) {
    const token = snapshot.tokens.find((t) => t.role === role);
    const hex = token ? tokenMap[token.id] : undefined;
    if (hex && !swatches.includes(hex)) {
      swatches.push(hex);
    }
  }

  for (const token of snapshot.tokens) {
    if (swatches.length >= 4) break;
    const hex = tokenMap[token.id];
    if (hex && !swatches.includes(hex)) {
      swatches.push(hex);
    }
  }

  return swatches;
}

function assertSnapshotFresh(adapter: CanvasAdapter, snapshot: PaletteSnapshot): void {
  if (adapter.getDocumentId() !== snapshot.docId) {
    throw new Error('文档已切换，已取消写入');
  }
  const currentFrame = adapter.getTopLevelFrame(snapshot.frameId);
  if (!currentFrame || currentFrame.locked) {
    throw new Error('原画框已被删除或锁定，无法创建分支');
  }
  if (adapter.getFrameRevision(snapshot.frameId) !== snapshot.frameRevision) {
    throw new Error('原画框在预览期间已被修改，请重新打开探索面板后再创建');
  }
}

/** 维度 1：创建 2 个配色（或参考图氛围）分支 */
export function applyExplorationProposals(
  adapter: CanvasAdapter,
  snapshot: PaletteSnapshot,
  proposals: [ColorProposal, ColorProposal]
): CreatedBranchResult {
  assertSnapshotFresh(adapter, snapshot);

  const existingBoxes = adapter.getTopLevelFrames().map(getFrameRect);
  const positions = computeCollisionFreePositions(snapshot.bounds, existingBoxes, 2);
  const groupId = `exp_color_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

  const branches = adapter.runTransaction('创建两个配色分支', (tx) => {
    return proposals.map((proposal, idx) => {
      const pos = positions[idx]!;
      const newName = `${snapshot.frameName} · ${proposal.directionName}`;
      const clonedFrameId = tx.cloneTopLevelFrame(snapshot.frameId, pos, newName);

      for (const token of snapshot.tokens) {
        const targetHex = proposal.tokenMap[token.id]!;
        const refs = snapshot.refsByTokenId[token.id] ?? [];
        for (const ref of refs) {
          tx.setNodePaintHex(clonedFrameId, ref.path, ref.target, ref.paintIndex, targetHex);
        }
      }

      const parentMeta = adapter.getFrameBranchMeta(snapshot.frameId);
      const meta: BranchMeta = {
        schemaVersion: 2,
        groupId,
        parentFrameId: snapshot.frameId,
        dimension: 'color',
        directionName: proposal.directionName,
        source: proposal.source,
        tokenMap: { ...proposal.tokenMap },
        refsByTokenId: snapshot.refsByTokenId,
        layoutId: parentMeta?.layoutId,
        styleDna: parentMeta?.styleDna,
        previewSwatches: pickPreviewSwatches(snapshot, proposal.tokenMap),
        summaryTag: proposal.source === 'reference' ? '参考图氛围' : '配色',
        createdAt: Date.now(),
      };

      tx.setFrameBranchMeta(clonedFrameId, meta);

      return {
        frameId: clonedFrameId,
        directionName: proposal.directionName,
        bounds: {
          x: pos.x,
          y: pos.y,
          width: snapshot.bounds.width,
          height: snapshot.bounds.height,
        },
        meta,
      };
    });
  });

  adapter.focusFrames([snapshot.frameId, ...branches.map((b) => b.frameId)]);

  return {
    groupId,
    parentFrameId: snapshot.frameId,
    dimension: 'color',
    branches,
  };
}

/** 维度 2：创建 2 个同内容版式构图分支 */
export function applyLayoutProposals(
  adapter: CanvasAdapter,
  snapshot: PaletteSnapshot,
  proposals: [LayoutProposal, LayoutProposal]
): CreatedBranchResult {
  assertSnapshotFresh(adapter, snapshot);

  const currentFrame = adapter.getTopLevelFrame(snapshot.frameId)!;
  const estimatedSizes = proposals.map((p) => {
    const tree = structuredClone(currentFrame);
    applyLayoutArchetypeToFrame(tree, p.layoutId);
    return { width: tree.width, height: tree.height };
  });

  const existingBoxes = adapter.getTopLevelFrames().map(getFrameRect);
  const positions = computeCollisionFreePositions(snapshot.bounds, existingBoxes, 2, estimatedSizes);
  const groupId = `exp_layout_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const parentMeta = adapter.getFrameBranchMeta(snapshot.frameId);
  const origSwatches = snapshot.tokens
    .filter((t) => t.role === 'canvas_bg' || t.role === 'surface' || t.role === 'accent' || t.role === 'text')
    .slice(0, 4)
    .map((t) => t.hex);

  const branches = adapter.runTransaction('创建两个版式分支', (tx) => {
    return proposals.map((proposal, idx) => {
      const pos = positions[idx]!;
      const newName = `${snapshot.frameName} · ${proposal.directionName}`;
      const clonedFrameId = tx.cloneTopLevelFrame(snapshot.frameId, pos, newName);

      tx.replaceFrameTree(clonedFrameId, (tree: SceneNode) => {
        applyLayoutArchetypeToFrame(tree, proposal.layoutId);
      });

      const updated = adapter.getTopLevelFrame(clonedFrameId);
      const meta: BranchMeta = {
        schemaVersion: 2,
        groupId,
        parentFrameId: snapshot.frameId,
        dimension: 'layout',
        directionName: proposal.directionName,
        source: proposal.source,
        layoutId: proposal.layoutId,
        styleDna: parentMeta?.styleDna,
        previewSwatches: origSwatches,
        summaryTag: `版式 · ${proposal.tags[0] ?? proposal.directionName}`,
        createdAt: Date.now(),
      };
      tx.setFrameBranchMeta(clonedFrameId, meta);

      return {
        frameId: clonedFrameId,
        directionName: proposal.directionName,
        bounds: updated
          ? getFrameRect(updated)
          : { x: pos.x, y: pos.y, width: estimatedSizes[idx]!.width, height: estimatedSizes[idx]!.height },
        meta,
      };
    });
  });

  adapter.focusFrames([snapshot.frameId, ...branches.map((b) => b.frameId)]);

  return {
    groupId,
    parentFrameId: snapshot.frameId,
    dimension: 'layout',
    branches,
  };
}

/** 维度 3：创建 2 个视觉风格 DNA 分支（配色 + 字体 + 圆角 + 边框 + 投影联动） */
export function applyStyleProposals(
  adapter: CanvasAdapter,
  snapshot: PaletteSnapshot,
  proposals: [StyleProposal, StyleProposal]
): CreatedBranchResult {
  assertSnapshotFresh(adapter, snapshot);

  const existingBoxes = adapter.getTopLevelFrames().map(getFrameRect);
  const positions = computeCollisionFreePositions(snapshot.bounds, existingBoxes, 2);
  const groupId = `exp_style_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const parentMeta = adapter.getFrameBranchMeta(snapshot.frameId);

  const branches = adapter.runTransaction('创建两个视觉风格分支', (tx) => {
    return proposals.map((proposal, idx) => {
      const pos = positions[idx]!;
      const newName = `${snapshot.frameName} · ${proposal.directionName}`;
      const clonedFrameId = tx.cloneTopLevelFrame(snapshot.frameId, pos, newName);

      // 1) 重涂合规语义配色
      for (const token of snapshot.tokens) {
        const targetHex = proposal.colorProposal.tokenMap[token.id]!;
        const refs = snapshot.refsByTokenId[token.id] ?? [];
        for (const ref of refs) {
          tx.setNodePaintHex(clonedFrameId, ref.path, ref.target, ref.paintIndex, targetHex);
        }
      }

      // 2) 施加字体、圆角、描边粗细与阴影语言
      tx.replaceFrameTree(clonedFrameId, (tree: SceneNode) => {
        applyStyleMorphologyToFrame(tree, proposal.dna);
      });

      const meta: BranchMeta = {
        schemaVersion: 2,
        groupId,
        parentFrameId: snapshot.frameId,
        dimension: 'style',
        directionName: proposal.directionName,
        source: proposal.source,
        tokenMap: { ...proposal.colorProposal.tokenMap },
        refsByTokenId: snapshot.refsByTokenId,
        layoutId: parentMeta?.layoutId,
        styleDna: proposal.dna,
        previewSwatches: pickPreviewSwatches(snapshot, proposal.colorProposal.tokenMap),
        summaryTag: `风格 · ${proposal.tags[0] ?? proposal.directionName}`,
        createdAt: Date.now(),
      };
      tx.setFrameBranchMeta(clonedFrameId, meta);

      return {
        frameId: clonedFrameId,
        directionName: proposal.directionName,
        bounds: {
          x: pos.x,
          y: pos.y,
          width: snapshot.bounds.width,
          height: snapshot.bounds.height,
        },
        meta,
      };
    });
  });

  adapter.focusFrames([snapshot.frameId, ...branches.map((b) => b.frameId)]);

  return {
    groupId,
    parentFrameId: snapshot.frameId,
    dimension: 'style',
    branches,
  };
}

/**
 * 局部采纳闭环：将某个探索分支的成果一键回填到父画框（原稿）。
 * 自动识别分支维度（配色 / 版式 / 风格 DNA / 混搭），全过程单步事务可撤销。
 */
export function applyBranchToOriginal(
  adapter: CanvasAdapter,
  branchFrameId: string
): { parentFrameId: string; appliedColors: number; dimension: BranchMeta['dimension'] } {
  const meta = adapter.getFrameBranchMeta(branchFrameId);
  if (!meta) {
    throw new Error('该画框不是探索分支，无法回填到原稿');
  }

  const parent = adapter.getTopLevelFrame(meta.parentFrameId);
  if (!parent) {
    throw new Error('原稿画框已不存在，无法回填');
  }
  if (parent.locked) {
    throw new Error('原稿画框已锁定，请先解锁后再回填');
  }

  // Validate the entire change before writing. A branch's edited colors travel with its layers.
  const branch = adapter.getTopLevelFrame(branchFrameId);
  if (!branch || parent.id === branch.id) throw Error('分支关系无效');
  const conflict = () => new Error('父稿已变化，已保留你的修改。请撤销改动或从父稿重新探索。');
  const sources = new Map<string, SceneNode>();
  function visit(n: SceneNode) {
    if (n.locked || n.visible === false || n.hasMixedTextStyle) return;
    if (n.clonedFrom) sources.set(n.clonedFrom, n);
    n.children?.forEach(visit);
  }
  visit(branch);
  const writes = Object.values(meta.refsByTokenId ?? {})
    .flat()
    .map((ref) => {
      let target: SceneNode = parent;
      for (const i of ref.path) {
        const child: SceneNode | undefined = target.children?.[i];
        if (!child || child.locked || child.visible === false || child.hasMixedTextStyle) throw conflict();
        target = child;
      }
      const src = sources.get(ref.nodeId);
      const slot = ref.target === 'fill' ? 'fills' : 'strokes';
      const before = target[slot]?.[ref.paintIndex],
        now = src?.[slot]?.[ref.paintIndex];
      if (
        target.id !== ref.nodeId ||
        !src ||
        src.type !== target.type ||
        before?.type !== 'SOLID' ||
        now?.type !== 'SOLID' ||
        before.visible === false ||
        before.hex.toUpperCase() !== ref.originalHex ||
        !/^#[0-9a-f]{6}$/i.test(now.hex)
      )
        throw conflict();
      return { ref, hex: now.hex };
    });
  let appliedColors = 0;
  const labelMap: Record<BranchMeta['dimension'], string> = {
    color: `应用「${meta.directionName}」配色到原稿`,
    layout: `应用「${meta.directionName}」版式到原稿`,
    style: `应用「${meta.directionName}」风格到原稿`,
    remix: `应用「${meta.directionName}」混搭方案到原稿`,
  };

  adapter.runTransaction(labelMap[meta.dimension], (tx) => {
    for (const { ref, hex } of writes) {
      tx.setNodePaintHex(parent.id, ref.path, ref.target, ref.paintIndex, hex);
      appliedColors++;
    }
    // 2) 回填形态风格或版式（layout / style / remix）
    if (meta.dimension !== 'color') {
      tx.replaceFrameTree(meta.parentFrameId, (tree: SceneNode) => {
        if (meta.dimension !== 'layout' && meta.styleDna) {
          applyStyleMorphologyToFrame(tree, meta.styleDna);
        }
        if (meta.dimension !== 'style' && meta.layoutId && meta.layoutId !== 'original') {
          applyLayoutArchetypeToFrame(tree, meta.layoutId);
        }
      });
    }
  });

  adapter.focusFrames([meta.parentFrameId]);
  return { parentFrameId: meta.parentFrameId, appliedColors, dimension: meta.dimension };
}
