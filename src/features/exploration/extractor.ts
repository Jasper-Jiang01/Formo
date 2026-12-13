/**
 * 1. 语义色板提取器 (Extractor)
 *
 * 按复合键 (role + parentBgKey + hex) 聚合画框中的所有可见纯色，
 * 避免“页面白底”与“深色按钮白字”合并误杀，并为每个文字色绑定直接父背景桶。
 */

import type {
  EligibilityResult,
  ExtractionWarnings,
  NodeColorRef,
  PaletteSnapshot,
  SceneNode,
  SemanticColorRole,
  SemanticColorToken,
} from './types.ts';
import { hexToOklch, normalizeHex } from './colorUtils.ts';
import type { CanvasAdapter } from './canvasAdapter.ts';

const PRIMARY_ACCENT_NAME_PATTERN = /(cta|badge|tag|pill|chip|accent|primary|主按钮|标签|主色|强调)/i;
const SECONDARY_SURFACE_NAME_PATTERN = /(secondary|ghost|subtle|outline|次级|次按钮|取消)/i;

interface BucketDraft {
  key: string;
  role: SemanticColorRole;
  hex: string;
  areaRatio: number;
  onBgKey?: string;
  refs: NodeColorRef[];
}

export function checkSelectionEligibility(adapter: CanvasAdapter): EligibilityResult {
  const selectedIds = adapter.getSelectedIds();
  if (selectedIds.length === 0) {
    return { eligible: false, reason: '请先选中一个顶层画框' };
  }
  if (selectedIds.length > 1) {
    return { eligible: false, reason: 'M1 阶段仅支持单选一个顶层画框' };
  }

  const targetId = selectedIds[0]!;
  const frame = adapter.getTopLevelFrame(targetId);
  if (!frame || frame.type !== 'FRAME') {
    return { eligible: false, reason: '请选中顶层普通画框（暂不支持子图层或编组）' };
  }
  if (frame.locked) {
    return { eligible: false, reason: '当前画框已锁定，请先解锁再探索' };
  }
  if (frame.visible === false) {
    return { eligible: false, reason: '当前画框处于隐藏状态' };
  }
  if (frame.rotation && Math.abs(frame.rotation) > 0.01) {
    return { eligible: false, reason: '暂不支持旋转状态的顶层画框' };
  }
  if (frame.width <= 0 || frame.height <= 0) {
    return { eligible: false, reason: '画框尺寸无效' };
  }

  return { eligible: true };
}

function isAccentCandidate(node: SceneNode, hex: string, areaRatio: number): boolean {
  const { C } = hexToOklch(hex);
  if (SECONDARY_SURFACE_NAME_PATTERN.test(node.name) && C < 0.05) {
    return false;
  }
  if (PRIMARY_ACCENT_NAME_PATTERN.test(node.name)) {
    return true;
  }
  // 小面积且具一定彩度的元素通常承担按钮、标签、图标强调功能
  return areaRatio < 0.14 && C > 0.065;
}

export function extractPaletteSnapshot(adapter: CanvasAdapter, frameId: string): PaletteSnapshot {
  const frame = adapter.getTopLevelFrame(frameId);
  if (!frame) {
    throw new Error(`找不到顶层画框: ${frameId}`);
  }

  const frameArea = Math.max(1, frame.width * frame.height);
  const warnings: ExtractionWarnings = {
    hasImage: false,
    hasGradient: false,
    hasShadow: false,
    hasMixedTextStyle: false,
  };

  const buckets = new Map<string, BucketDraft>();

  const addRef = (
    role: SemanticColorRole,
    hex: string,
    areaRatio: number,
    ref: NodeColorRef,
    onBgKey?: string
  ): string => {
    const key = `${role}|${onBgKey ?? ''}|${hex}`;
    const existing = buckets.get(key);
    if (existing) {
      existing.areaRatio = Math.min(1, existing.areaRatio + areaRatio);
      existing.refs.push(ref);
    } else {
      buckets.set(key, {
        key,
        role,
        hex,
        areaRatio: Math.min(1, areaRatio),
        onBgKey,
        refs: [ref],
      });
    }
    return key;
  };

  const walk = (node: SceneNode, path: number[], inheritedBgKey?: string) => {
    if (node.visible === false || node.locked) return;

    if (node.type === 'IMAGE') {
      warnings.hasImage = true;
    }
    if (node.hasShadow) {
      warnings.hasShadow = true;
    }
    if (node.hasMixedTextStyle) {
      warnings.hasMixedTextStyle = true;
      return;
    }

    const isRoot = path.length === 0;
    const nodeAreaRatio = Math.max(0, (node.width * node.height) / frameArea);
    let currentBgKey = inheritedBgKey;

    // 1) 处理填充
    if (node.fills && node.fills.length > 0) {
      node.fills.forEach((paint, paintIndex) => {
        if (paint.visible === false) return;
        if (paint.type === 'IMAGE') {
          warnings.hasImage = true;
          return;
        }
        if (paint.type === 'GRADIENT') {
          warnings.hasGradient = true;
          return;
        }
        if (paint.type !== 'SOLID' || (paint.opacity ?? 1) !== 1) return;

        const normHex = normalizeHex(paint.hex);
        if (!normHex) return;

        const ref: NodeColorRef = {
          path: [...path],
          target: 'fill',
          paintIndex,
          originalHex: normHex,
          nodeId: node.id,
        };

        if (isRoot) {
          currentBgKey = addRef('canvas_bg', normHex, 1, ref);
        } else if (node.type === 'TEXT') {
          addRef('text', normHex, nodeAreaRatio, ref, currentBgKey);
        } else {
          const role: SemanticColorRole = isAccentCandidate(node, normHex, nodeAreaRatio)
            ? 'accent'
            : 'surface';
          const bgKey = addRef(role, normHex, nodeAreaRatio, ref);
          // 只有非文本容器/图形的纯色填充才会成为其子元素的直接背景
          currentBgKey = bgKey;
        }
      });
    }

    // 2) 处理纯色描边（文本暂不重涂描边）
    if (node.type !== 'TEXT' && node.strokes && node.strokes.length > 0) {
      node.strokes.forEach((paint, paintIndex) => {
        if (paint.visible === false) return;
        if (paint.type === 'GRADIENT') {
          warnings.hasGradient = true;
          return;
        }
        if (paint.type !== 'SOLID' || (paint.opacity ?? 1) !== 1) return;

        const normHex = normalizeHex(paint.hex);
        if (!normHex) return;

        addRef('stroke', normHex, Math.min(0.05, nodeAreaRatio * 0.1), {
          path: [...path],
          target: 'stroke',
          paintIndex,
          originalHex: normHex,
          nodeId: node.id,
        });
      });
    }

    // 3) 递归子节点
    if (node.children && node.children.length > 0) {
      node.children.forEach((child, idx) => {
        walk(child, [...path, idx], currentBgKey);
      });
    }
  };

  walk(frame, [], undefined);

  if (buckets.size === 0) {
    throw new Error('该画框内未发现可重涂的可见纯色填充或描边（若仅含照片，请先添加文字或色块）');
  }

  // 稳定排序：canvas_bg -> surface(面积降序) -> accent(面积降序) -> stroke -> text(数量降序)
  const roleOrder: Record<SemanticColorRole, number> = {
    canvas_bg: 0,
    surface: 1,
    accent: 2,
    stroke: 3,
    text: 4,
  };

  const sortedDrafts = [...buckets.values()].sort((a, b) => {
    if (roleOrder[a.role] !== roleOrder[b.role]) {
      return roleOrder[a.role] - roleOrder[b.role];
    }
    if (b.areaRatio !== a.areaRatio) {
      return b.areaRatio - a.areaRatio;
    }
    return b.refs.length - a.refs.length;
  });

  // 为每个桶分配简洁稳定的 Token ID（t1, t2, ...）
  const keyToTokenId = new Map<string, string>();
  sortedDrafts.forEach((draft, i) => {
    keyToTokenId.set(draft.key, `t${i + 1}`);
  });

  const tokens: SemanticColorToken[] = [];
  const refsByTokenId: Record<string, NodeColorRef[]> = {};

  for (const draft of sortedDrafts) {
    const id = keyToTokenId.get(draft.key)!;
    const onTokenId = draft.onBgKey ? keyToTokenId.get(draft.onBgKey) : undefined;
    tokens.push({
      id,
      role: draft.role,
      hex: draft.hex,
      areaRatio: Number(draft.areaRatio.toFixed(3)),
      ...(onTokenId ? { on: onTokenId } : {}),
      count: draft.refs.length,
    });
    refsByTokenId[id] = draft.refs;
  }

  return {
    docId: adapter.getDocumentId(),
    frameId: frame.id,
    frameName: frame.name,
    frameRevision: adapter.getFrameRevision(frame.id),
    bounds: {
      x: frame.x,
      y: frame.y,
      width: frame.width,
      height: frame.height,
    },
    tokens,
    refsByTokenId,
    warnings,
  };
}
