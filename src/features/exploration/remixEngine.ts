/**
 * 跨分支混搭引擎 (Cross-Branch Remix)
 *
 * 设计师真正的高频动作：
 * 「我要 A 分支的配色 + B 分支的版式构图 + C 分支的视觉形态语言 → 一键合成新分支」
 */

import type {
  BranchMeta,
  CreatedBranchResult,
  RemixSelection,
  SceneNode,
} from './types.ts';
import type { CanvasAdapter } from './canvasAdapter.ts';
import { getFrameRect } from './canvasAdapter.ts';
import { extractPaletteSnapshot } from './extractor.ts';
import { applyLayoutArchetypeToFrame } from './layoutEngine.ts';
import { applyStyleMorphologyToFrame } from './styleEngine.ts';
import { mapSnapshotToTheme } from './presets.ts';
import { validateAndRepairProposals } from './guardrail.ts';
import { computeCollisionFreePositions, pickPreviewSwatches } from './applier.ts';

function extractSimpleThemeFromFrame(adapter: CanvasAdapter, frameId: string) {
  const snap = extractPaletteSnapshot(adapter, frameId);
  const byRole = (role: string, idx = 0) =>
    snap.tokens.filter((t) => t.role === role)[idx]?.hex;

  const canvasBg = byRole('canvas_bg', 0) ?? '#FFFFFF';
  const surface = byRole('surface', 0) ?? canvasBg;
  const surfaceElevated = byRole('surface', 1) ?? surface;
  const accent = byRole('accent', 0) ?? '#2563EB';
  const accentSecondary = byRole('accent', 1) ?? accent;
  const stroke = byRole('stroke', 0) ?? '#E5E7EB';
  const texts = snap.tokens.filter((t) => t.role === 'text');
  const accentToken = snap.tokens.find((t) => t.role === 'accent');
  const textOnAccent =
    texts.find((t) => accentToken && t.on === accentToken.id)?.hex ?? '#FFFFFF';
  const bodyTexts = texts.filter((t) => !accentToken || t.on !== accentToken.id);

  return {
    canvasBg,
    surface,
    surfaceElevated,
    accent,
    accentSecondary,
    stroke,
    textPrimary: bodyTexts[0]?.hex ?? '#111827',
    textSecondary: bodyTexts[1]?.hex ?? bodyTexts[0]?.hex ?? '#6B7280',
    textOnAccent,
  };
}

/**
 * 依据用户挑选的 3 个来源画框（配色来源 / 版式来源 / 形态风格来源），
 * 在单个原子事务内合成一个全新可编辑的混搭分支，并记录多父血缘。
 */
export function applyCrossBranchRemix(
  adapter: CanvasAdapter,
  selection: RemixSelection
): CreatedBranchResult {
  const baseFrame = adapter.getTopLevelFrame(selection.baseFrameId);
  const colorFrame = adapter.getTopLevelFrame(selection.colorSourceId);
  const layoutFrame = adapter.getTopLevelFrame(selection.layoutSourceId);
  const styleFrame = adapter.getTopLevelFrame(selection.styleSourceId);

  if (!baseFrame || !colorFrame || !layoutFrame || !styleFrame) {
    throw new Error('混搭来源画框已不存在，请重新选择');
  }

  const colorMeta = adapter.getFrameBranchMeta(selection.colorSourceId);
  const layoutMeta = adapter.getFrameBranchMeta(selection.layoutSourceId);
  const styleMeta = adapter.getFrameBranchMeta(selection.styleSourceId);

  const colorLabel = colorMeta?.directionName ?? colorFrame.name;
  const layoutLabel = layoutMeta?.layoutId ? layoutMeta.directionName : layoutFrame.name;
  const styleLabel = styleMeta?.styleDna ? styleMeta.directionName : styleFrame.name;

  // 1) 从颜色来源提取主题，映射到当前内容结构（保证跨结构混搭也不错位！）
  const colorTheme = extractSimpleThemeFromFrame(adapter, selection.colorSourceId);
  const targetLayoutId = layoutMeta?.layoutId ?? 'original';
  const targetStyleDna = styleMeta?.styleDna;

  // 计算防碰撞坐标（以 baseFrame 为视觉锚点）
  const existingBoxes = adapter.getTopLevelFrames().map(getFrameRect);
  const anchorRect = getFrameRect(baseFrame);
  const [pos] = computeCollisionFreePositions(anchorRect, existingBoxes, 1);
  const groupId = `remix_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

  const directionName = `混搭 · ${colorLabel.slice(0, 5)}×${layoutLabel.slice(0, 5)}`;
  const sourceIds = Array.from(
    new Set([selection.colorSourceId, selection.layoutSourceId, selection.styleSourceId])
  );

  // 先基于 baseFrame 快照计算合规的语义色板映射
  const baseSnapshot = extractPaletteSnapshot(adapter, selection.baseFrameId);
  const mappedColor = mapSnapshotToTheme(baseSnapshot, {
    directionName,
    rationale: `融合配色(${colorLabel}) + 版式(${layoutLabel}) + 风格(${styleLabel})`,
    ...colorTheme,
  });
  // 用 guardrail 对单套结果执行 WCAG 4.5:1 对比度校验
  const [safeColor] = validateAndRepairProposals(
    baseSnapshot,
    [
      mappedColor,
      {
        ...mappedColor,
        directionName: '__dummy_contrast_partner__',
        tokenMap: Object.fromEntries(
          Object.entries(mappedColor.tokenMap).map(([k]) => [k, '#000000'])
        ),
      },
    ],
    { minDirectionDistance: 0 }
  );

  const createdBranch = adapter.runTransaction(`跨分支混搭：${directionName}`, (tx) => {
    const clonedId = tx.cloneTopLevelFrame(
      selection.baseFrameId,
      pos!,
      `${baseFrame.name} · ${directionName}`
    );

    // 1. 先按原节点路径重涂颜色（保证所有纯色图层与按钮文字均被精确替换）
    for (const token of baseSnapshot.tokens) {
      const targetHex = safeColor.tokenMap[token.id]!;
      const refs = baseSnapshot.refsByTokenId[token.id] ?? [];
      for (const ref of refs) {
        tx.setNodePaintHex(clonedId, ref.path, ref.target, ref.paintIndex, targetHex);
      }
    }

    // 2. 施加风格形态 DNA（字体、圆角、描边粗细、投影风格）与目标版式
    tx.replaceFrameTree(clonedId, (tree: SceneNode) => {
      if (targetStyleDna) {
        applyStyleMorphologyToFrame(tree, targetStyleDna, colorTheme.stroke);
      }
      if (targetLayoutId && targetLayoutId !== 'original') {
        applyLayoutArchetypeToFrame(tree, targetLayoutId);
      }
    });

    const finalFrame = adapter.getTopLevelFrame(clonedId);
    const meta: BranchMeta = {
      schemaVersion: 2,
      groupId,
      parentFrameId: selection.baseFrameId,
      sourceFrameIds: sourceIds,
      dimension: 'remix',
      directionName,
      source: 'remix',
      tokenMap: { ...safeColor.tokenMap },
      refsByTokenId: baseSnapshot.refsByTokenId,
      layoutId: targetLayoutId,
      styleDna: targetStyleDna,
      previewSwatches: pickPreviewSwatches(baseSnapshot, safeColor.tokenMap),
      summaryTag: `混搭 · ${colorLabel} / ${layoutLabel}`,
      createdAt: Date.now(),
    };
    tx.setFrameBranchMeta(clonedId, meta);

    return {
      frameId: clonedId,
      directionName,
      bounds: finalFrame ? getFrameRect(finalFrame) : { ...anchorRect, x: pos!.x, y: pos!.y },
      meta,
    };
  });

  adapter.focusFrames([...sourceIds, createdBranch.frameId]);

  return {
    groupId,
    parentFrameId: selection.baseFrameId,
    dimension: 'remix',
    branches: [createdBranch],
  };
}
