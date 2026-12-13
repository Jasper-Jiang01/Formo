/**
 * 可沉淀、可复用的「探索配方」引擎 (Exploration Recipe Engine · V0.3)
 *
 * 完整实现核心产品公式：
 * [导入/选中目标页面] + [参考源 × 勾选维度(配色/版式/风格)] + [挂载 Design Skill]
 *   ──▶ 生成指定数量 N (2 / 3 / 4) 个可编辑参考方案
 *   ──▶ 整套流程一键沉淀为 ExplorationRecipe，换任意新页面一键重跑复用！
 */

import type {
  BranchMeta,
  ColorProposal,
  CreatedBranchResult,
  ExplorationDimension,
  LayoutArchetypeId,
  PaletteSnapshot,
  ReferenceSwatch,
  SceneNode,
  StyleDnaSpec,
} from './types.ts';
import type { CanvasAdapter } from './canvasAdapter.ts';
import { getFrameRect } from './canvasAdapter.ts';
import { extractPaletteSnapshot } from './extractor.ts';
import { PRESET_PAIRS, mapSnapshotToTheme } from './presets.ts';
import { BUILTIN_MOOD_REFERENCES, buildReferenceImageProposals } from './imagePalette.ts';
import { applyLayoutArchetypeToFrame } from './layoutEngine.ts';
import { STYLE_PRESET_PAIRS, applyStyleMorphologyToFrame } from './styleEngine.ts';
import { ensureContrast, hexToOklch, oklchToHex } from './colorUtils.ts';
import { computeCollisionFreePositions, pickPreviewSwatches } from './applier.ts';

export type RecipeReferenceKind = 'mood' | 'custom_image' | 'preset' | 'canvas_frame';

export type DesignSkillId =
  | 'wcag_guardrail'
  | 'brand_accent_lock'
  | 'editorial_craft'
  | 'neo_brutalist_punch'
  | 'soft_consumer';

export interface DesignSkillInfo {
  id: DesignSkillId;
  name: string;
  badge: string;
  description: string;
}

export const DESIGN_SKILLS: DesignSkillInfo[] = [
  {
    id: 'wcag_guardrail',
    name: 'WCAG 对比度护栏',
    badge: '必选护栏',
    description: '强制保证所有正文与按钮文字相对底色对比度 ≥ 4.5:1',
  },
  {
    id: 'brand_accent_lock',
    name: '品牌主色锁定',
    badge: '企业规范',
    description: '发散氛围与版式时，锁死原稿主强调色不被改走，适合品牌/ToB场景',
  },
  {
    id: 'editorial_craft',
    name: '杂志叙事气质',
    badge: '美学法则',
    description: '优先注入衬线标题、微直角边界与高秩序编辑部节奏',
  },
  {
    id: 'neo_brutalist_punch',
    name: '新粗野张力',
    badge: '海报张力',
    description: '强化 0px 直角、粗黑描边与硬核偏移投影，拉开视觉冲击',
  },
  {
    id: 'soft_consumer',
    name: '柔光消费亲和',
    badge: '消费级 UI',
    description: '注入大圆角、全胶囊按钮与轻盈弥散投影，提升亲和力',
  },
];

export interface RecipeReferenceSpec {
  kind: RecipeReferenceKind;
  label: string;
  refId?: string;
  swatches?: ReferenceSwatch[];
  gradient?: string;
}

export interface RecipeDimensions {
  color: boolean;
  layout: boolean;
  style: boolean;
}

export interface ExplorationRecipe {
  id: string;
  name: string;
  description: string;
  authorType: 'user' | 'builtin';
  reference: RecipeReferenceSpec;
  dimensions: RecipeDimensions;
  skills: DesignSkillId[];
  count: 2 | 3 | 4;
  prompt?: string;
  createdAt: number;
}

export interface RecipeVariantPreview {
  index: number;
  directionName: string;
  rationale: string;
  tags: string[];
  colorProposal?: ColorProposal;
  layoutId?: LayoutArchetypeId;
  styleDna?: StyleDnaSpec;
  previewSwatches: string[];
}

export const BUILTIN_RECIPES: ExplorationRecipe[] = [
  {
    id: 'recipe_sunset_3x',
    name: '海边日落 · 三向改版流',
    description: '借鉴「海边日落」情绪色板，同时重组 3 套不同构图，一键看清浅/深/静谧三种可能',
    authorType: 'builtin',
    reference: {
      kind: 'mood',
      refId: 'sunset-coast',
      label: '海边日落',
      gradient: BUILTIN_MOOD_REFERENCES[0]!.gradient,
      swatches: BUILTIN_MOOD_REFERENCES[0]!.swatches,
    },
    dimensions: { color: true, layout: true, style: false },
    skills: ['wcag_guardrail'],
    count: 3,
    createdAt: 1734000001000,
  },
  {
    id: 'recipe_editorial_3x',
    name: '杂志编辑部 · 质感升级流',
    description: '融合「京都苔庭」氛围 + 杂志编辑 Skill，连同字体、圆角与版式一起出 3 套高质感提案',
    authorType: 'builtin',
    reference: {
      kind: 'mood',
      refId: 'kyoto-moss',
      label: '京都苔庭',
      gradient: BUILTIN_MOOD_REFERENCES[1]!.gradient,
      swatches: BUILTIN_MOOD_REFERENCES[1]!.swatches,
    },
    dimensions: { color: true, layout: true, style: true },
    skills: ['wcag_guardrail', 'editorial_craft'],
    count: 3,
    createdAt: 1734000002000,
  },
  {
    id: 'recipe_brand_guardrail_4x',
    name: '企业品牌护栏 · 四向合规发散',
    description: '挂载「品牌主色锁定」Skill：锁死原稿品牌主色，安全探索 4 套不同底色氛围与构图',
    authorType: 'builtin',
    reference: {
      kind: 'mood',
      refId: 'tokyo-neon',
      label: '雨夜霓虹',
      gradient: BUILTIN_MOOD_REFERENCES[2]!.gradient,
      swatches: BUILTIN_MOOD_REFERENCES[2]!.swatches,
    },
    dimensions: { color: true, layout: true, style: false },
    skills: ['wcag_guardrail', 'brand_accent_lock'],
    count: 4,
    createdAt: 1734000003000,
  },
  {
    id: 'recipe_brutalist_2x',
    name: '新粗野视觉实验 · 双方案',
    description: '聚焦形态与构图突破，输出 2 套极具张力的直角粗框与模块化视觉方向',
    authorType: 'builtin',
    reference: {
      kind: 'preset',
      refId: 'day-night-review',
      label: '日夜评审',
    },
    dimensions: { color: false, layout: true, style: true },
    skills: ['wcag_guardrail', 'neo_brutalist_punch'],
    count: 2,
    createdAt: 1734000004000,
  },
];

const LAYOUT_POOL: Array<{ id: LayoutArchetypeId; label: string }> = [
  { id: 'hero-top', label: '大图沉浸' },
  { id: 'editorial-split', label: '编辑杂志' },
  { id: 'bento-grid', label: 'Bento 模块' },
  { id: 'compact-wide', label: '高效横版' },
];

function getAllStyleSpecs(): StyleDnaSpec[] {
  return STYLE_PRESET_PAIRS.flatMap((pair) => pair.specs);
}

function pickStyleSpecsForSkills(skills: DesignSkillId[], count: number): StyleDnaSpec[] {
  const all = getAllStyleSpecs();
  const preferredIds: string[] = [];
  if (skills.includes('editorial_craft')) preferredIds.push('editorial-serif', 'quiet-luxury', 'swiss-grid');
  if (skills.includes('neo_brutalist_punch')) preferredIds.push('neo-brutalist', 'cyber-terminal', 'swiss-grid');
  if (skills.includes('soft_consumer')) preferredIds.push('soft-tactile', 'editorial-serif', 'quiet-luxury');

  const ordered: StyleDnaSpec[] = [];
  for (const id of preferredIds) {
    const found = all.find((s) => s.styleId === id);
    if (found && !ordered.includes(found)) ordered.push(found);
  }
  for (const spec of all) {
    if (!ordered.includes(spec)) ordered.push(spec);
  }
  return ordered.slice(0, count);
}

/** 从参考 swatches 扩展出最多 4 套差异清晰、克制可读的语义配色方案 */
function buildNColorProposalsFromSwatches(
  snapshot: PaletteSnapshot,
  swatches: ReferenceSwatch[],
  label: string,
  count: 2 | 3 | 4
): ColorProposal[] {
  const [lightBase, darkBase] = buildReferenceImageProposals(snapshot, swatches, label);
  const results: ColorProposal[] = [lightBase, darkBase];
  if (count <= 2) return results;

  const primary = swatches[0]!;
  const secondary = swatches[1] ?? primary;
  const pLch = hexToOklch(primary.hex);
  const sLch = hexToOklch(secondary.hex);

  // 方案 3：柔雾低饱和编辑版（中性微色偏灰底 + 克制主色点缀）
  const mutedProposal = mapSnapshotToTheme(snapshot, {
    directionName: `${label} · 静谧雾感`,
    rationale: `压低「${label}」整体彩度，仅在焦点处保留克制主色，适合高质感评审`,
    canvasBg: oklchToHex({ L: 0.93, C: 0.012, H: pLch.H }),
    surface: '#FDFDFC',
    surfaceElevated: oklchToHex({ L: 0.88, C: 0.016, H: pLch.H }),
    accent: oklchToHex({ L: 0.44, C: Math.min(0.14, Math.max(0.08, pLch.C)), H: pLch.H }),
    accentSecondary: oklchToHex({ L: 0.48, C: Math.min(0.12, Math.max(0.06, sLch.C)), H: sLch.H }),
    stroke: oklchToHex({ L: 0.82, C: 0.014, H: pLch.H }),
    textPrimary: oklchToHex({ L: 0.21, C: 0.015, H: pLch.H }),
    textSecondary: oklchToHex({ L: 0.46, C: 0.015, H: pLch.H }),
    textOnAccent: '#FFFFFF',
  });
  results.push({ ...mutedProposal, source: 'reference' });
  if (count <= 3) return results;

  // 方案 4：高张力暖/冷撞色版（取次色相作浓郁主基调 + 主色高亮强调）
  const boldProposal = mapSnapshotToTheme(snapshot, {
    directionName: `${label} · 撞色焦点`,
    rationale: `翻转「${label}」主副色关系，打造更具传播力的撞色实验方向`,
    canvasBg: oklchToHex({ L: 0.21, C: Math.min(0.055, Math.max(0.028, sLch.C * 0.5)), H: sLch.H }),
    surface: oklchToHex({ L: 0.27, C: Math.min(0.055, Math.max(0.028, sLch.C * 0.5)), H: sLch.H }),
    surfaceElevated: oklchToHex({ L: 0.33, C: Math.min(0.06, Math.max(0.03, sLch.C * 0.5)), H: sLch.H }),
    accent: oklchToHex({ L: 0.72, C: Math.min(0.22, Math.max(0.14, pLch.C * 1.15)), H: pLch.H }),
    accentSecondary: oklchToHex({ L: 0.76, C: 0.16, H: (pLch.H + 45) % 360 }),
    stroke: oklchToHex({ L: 0.39, C: 0.04, H: sLch.H }),
    textPrimary: '#FAF8F5',
    textSecondary: oklchToHex({ L: 0.77, C: 0.025, H: sLch.H }),
    textOnAccent: '#121216',
  });
  results.push({ ...boldProposal, source: 'reference' });

  return results.slice(0, count);
}

function buildNColorProposalsFromPresets(
  snapshot: PaletteSnapshot,
  presetPairId: string,
  count: 2 | 3 | 4
): ColorProposal[] {
  const firstPair = PRESET_PAIRS.find((p) => p.id === presetPairId) ?? PRESET_PAIRS[0]!;
  const otherThemes = PRESET_PAIRS.filter((p) => p.id !== firstPair.id).flatMap((p) => p.themes);
  const allThemes = [...firstPair.themes, ...otherThemes].slice(0, count);
  return allThemes.map((theme) => mapSnapshotToTheme(snapshot, theme));
}

function applySkillsToColorProposal(
  snapshot: PaletteSnapshot,
  proposal: ColorProposal,
  skills: DesignSkillId[]
): ColorProposal {
  const map = { ...proposal.tokenMap };

  // Skill: 品牌主色锁定 —— 强制保留原稿所有 accent 强调色不变
  if (skills.includes('brand_accent_lock')) {
    for (const token of snapshot.tokens) {
      if (token.role === 'accent') {
        map[token.id] = token.hex;
      }
    }
  }

  // Skill: WCAG 4.5:1 无障碍对比度护栏
  let fixes = proposal.contrastFixes ?? 0;
  if (skills.includes('wcag_guardrail')) {
    const bgToken = snapshot.tokens.find((t) => t.role === 'canvas_bg');
    const fallbackBg = bgToken ? map[bgToken.id]! : '#FFFFFF';
    for (const token of snapshot.tokens) {
      if (token.role !== 'text') continue;
      const bgHex = (token.on ? map[token.on] : undefined) ?? fallbackBg;
      const { hex, adjusted } = ensureContrast(map[token.id]!, bgHex, 4.5);
      if (adjusted) {
        map[token.id] = hex;
        fixes += 1;
      }
    }
  }

  return {
    ...proposal,
    tokenMap: map,
    contrastFixes: fixes,
  };
}

/**
 * 预览给定配方在目标画框快照上将生成的 N 个差异化方案（零写入，纯计算）
 */
export function buildRecipeVariantPreviews(
  snapshot: PaletteSnapshot,
  recipe: ExplorationRecipe,
  options: { allowLayout?: boolean } = {}
): RecipeVariantPreview[] {
  const count = recipe.count;
  const useColor = recipe.dimensions.color;
  const useLayout = recipe.dimensions.layout && (options.allowLayout ?? true);
  const useStyle = recipe.dimensions.style;

  if (!useColor && !useLayout && !useStyle) {
    throw new Error('请至少勾选一个参考维度（配色、版式或视觉风格）');
  }

  // 1) 准备颜色维度列表（若勾选 color；或仅勾选 style 时取 style 自带色板）
  let colorList: ColorProposal[] | null = null;
  if (useColor) {
    if (recipe.reference.swatches && recipe.reference.swatches.length > 0) {
      colorList = buildNColorProposalsFromSwatches(
        snapshot,
        recipe.reference.swatches,
        recipe.reference.label,
        count
      );
    } else if (recipe.reference.kind === 'mood') {
      const mood =
        BUILTIN_MOOD_REFERENCES.find((m) => m.id === recipe.reference.refId) ??
        BUILTIN_MOOD_REFERENCES[0]!;
      colorList = buildNColorProposalsFromSwatches(snapshot, mood.swatches, mood.label, count);
    } else {
      colorList = buildNColorProposalsFromPresets(
        snapshot,
        recipe.reference.refId ?? PRESET_PAIRS[0]!.id,
        count
      );
    }
    colorList = colorList.map((p) => applySkillsToColorProposal(snapshot, p, recipe.skills));
  }

  // 2) 准备版式维度列表
  const layoutList = useLayout ? LAYOUT_POOL.slice(0, count) : null;

  // 3) 准备视觉风格 DNA 列表
  const styleList = useStyle ? pickStyleSpecsForSkills(recipe.skills, count) : null;

  const origSwatches = snapshot.tokens
    .filter((t) => t.role === 'canvas_bg' || t.role === 'surface' || t.role === 'accent' || t.role === 'text')
    .slice(0, 4)
    .map((t) => t.hex);

  const variants: RecipeVariantPreview[] = [];
  for (let i = 0; i < count; i++) {
    const layoutItem = layoutList?.[i];
    const styleSpec = styleList?.[i];

    // 若勾选 style 但未单独勾选 color，则连同风格自带色板一起应用并过 Skill 护栏
    let colorProp = colorList?.[i];
    if (!colorProp && styleSpec) {
      const rawStyleColor = mapSnapshotToTheme(snapshot, {
        directionName: styleSpec.directionName,
        rationale: styleSpec.rationale,
        ...styleSpec.theme,
      });
      colorProp = applySkillsToColorProposal(snapshot, rawStyleColor, recipe.skills);
    }

    const tags: string[] = [];
    if (useColor) tags.push(recipe.reference.label);
    if (layoutItem) tags.push(layoutItem.label);
    if (styleSpec) tags.push(styleSpec.directionName);
    if (recipe.skills.includes('brand_accent_lock')) tags.push('品牌主色锁定');

    // 生成干净简洁的中文方向名
    let directionName = '';
    if (colorProp && layoutItem && styleSpec) {
      directionName = `${styleSpec.directionName} · ${layoutItem.label}`;
    } else if (colorProp && layoutItem) {
      directionName = `${colorProp.directionName.split('·').pop()?.trim() || colorProp.directionName} · ${layoutItem.label}`;
    } else if (styleSpec && layoutItem) {
      directionName = `${styleSpec.directionName} · ${layoutItem.label}`;
    } else if (colorProp && styleSpec) {
      directionName = `${styleSpec.directionName} · ${colorProp.directionName.split('·').pop()?.trim() || ''}`.replace(/\s·\s$/, '');
    } else if (colorProp) {
      directionName = colorProp.directionName;
    } else if (layoutItem) {
      directionName = `${layoutItem.label}版`;
    } else if (styleSpec) {
      directionName = styleSpec.directionName;
    } else {
      directionName = `探索方案 ${i + 1}`;
    }

    const rationaleParts: string[] = [];
    if (colorProp) rationaleParts.push(colorProp.rationale);
    else if (styleSpec) rationaleParts.push(styleSpec.rationale);
    if (layoutItem) rationaleParts.push(`重组为「${layoutItem.label}」构图`);

    variants.push({
      index: i,
      directionName,
      rationale: rationaleParts.join('；'),
      tags,
      colorProposal: colorProp,
      layoutId: layoutItem?.id,
      styleDna: styleSpec,
      previewSwatches: colorProp ? pickPreviewSwatches(snapshot, colorProp.tokenMap) : origSwatches,
    });
  }

  return variants;
}

/**
 * 在单个原子历史事务中，将一份「探索配方」直接运行到目标页面上，
 * 生成 N (2/3/4) 个独立可编辑的分支画框。
 */
export function executeExplorationRecipe(
  adapter: CanvasAdapter,
  targetFrameId: string,
  recipe: ExplorationRecipe,
  options: { allowLayout?: boolean } = {}
): CreatedBranchResult {
  const target = adapter.getTopLevelFrame(targetFrameId);
  if (!target || target.locked) {
    throw new Error('目标画框不存在或已锁定，无法运行配方');
  }

  const snapshot = extractPaletteSnapshot(adapter, targetFrameId);
  const variants = buildRecipeVariantPreviews(snapshot, recipe, options);

  const estimatedSizes = variants.map((v) => {
    if (v.layoutId === 'compact-wide') return { width: 520, height: 300 };
    if (v.layoutId === 'bento-grid') return { width: 400, height: 380 };
    if (v.layoutId === 'editorial-split') return { width: 380, height: 430 };
    if (v.layoutId === 'hero-top') return { width: 360, height: Math.max(460, snapshot.bounds.height) };
    return { width: snapshot.bounds.width, height: snapshot.bounds.height };
  });

  const existingBoxes = adapter.getTopLevelFrames().map(getFrameRect);
  const positions = computeCollisionFreePositions(
    snapshot.bounds,
    existingBoxes,
    variants.length,
    estimatedSizes
  );

  const primaryDimension: ExplorationDimension =
    recipe.dimensions.style
      ? 'style'
      : recipe.dimensions.layout && !recipe.dimensions.color
        ? 'layout'
        : 'color';

  const groupId = `recipe_run_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

  const branches = adapter.runTransaction(`运行配方「${recipe.name}」(×${variants.length})`, (tx) => {
    return variants.map((variant, idx) => {
      const pos = positions[idx]!;
      const newName = `${snapshot.frameName} · ${variant.directionName}`;
      const clonedFrameId = tx.cloneTopLevelFrame(snapshot.frameId, pos, newName);

      // 1) 应用语义配色
      if (variant.colorProposal) {
        for (const token of snapshot.tokens) {
          const targetHex = variant.colorProposal.tokenMap[token.id]!;
          const refs = snapshot.refsByTokenId[token.id] ?? [];
          for (const ref of refs) {
            tx.setNodePaintHex(clonedFrameId, ref.path, ref.target, ref.paintIndex, targetHex);
          }
        }
      }

      // 2) 应用形态风格 DNA 与版式构图
      if (variant.styleDna || variant.layoutId) {
        tx.replaceFrameTree(clonedFrameId, (tree: SceneNode) => {
          if (variant.styleDna) {
            const strokeToken = snapshot.tokens.find((t) => t.role === 'stroke');
            const mappedStroke = strokeToken
              ? variant.colorProposal?.tokenMap[strokeToken.id]
              : undefined;
            applyStyleMorphologyToFrame(tree, variant.styleDna, mappedStroke);
          }
          if (variant.layoutId && variant.layoutId !== 'original') {
            applyLayoutArchetypeToFrame(tree, variant.layoutId);
          }
        });
      }

      const finalFrame = adapter.getTopLevelFrame(clonedFrameId);
      const meta: BranchMeta = {
        schemaVersion: 2,
        groupId,
        parentFrameId: snapshot.frameId,
        dimension: primaryDimension,
        directionName: variant.directionName,
        source: recipe.reference.kind === 'mood' || recipe.reference.kind === 'custom_image' ? 'reference' : 'preset',
        tokenMap: variant.colorProposal ? { ...variant.colorProposal.tokenMap } : undefined,
        refsByTokenId: variant.colorProposal ? snapshot.refsByTokenId : undefined,
        layoutId: variant.layoutId,
        styleDna: variant.styleDna,
        previewSwatches: variant.previewSwatches,
        summaryTag: `配方 · ${recipe.name}`,
        recipeId: recipe.id,
        recipeName: recipe.name,
        createdAt: Date.now(),
      };
      tx.setFrameBranchMeta(clonedFrameId, meta);

      return {
        frameId: clonedFrameId,
        directionName: variant.directionName,
        bounds: finalFrame
          ? getFrameRect(finalFrame)
          : {
              x: pos.x,
              y: pos.y,
              width: estimatedSizes[idx]!.width,
              height: estimatedSizes[idx]!.height,
            },
        meta,
      };
    });
  });

  adapter.focusFrames([snapshot.frameId, ...branches.map((b) => b.frameId)]);

  return {
    groupId,
    parentFrameId: snapshot.frameId,
    dimension: primaryDimension,
    branches,
  };
}

/** 将当前画布上的一张页面提取为「可被其他页面借鉴的参考源」（支持“选参考页”） */
export function extractReferenceSpecFromFrame(
  adapter: CanvasAdapter,
  frameId: string
): RecipeReferenceSpec {
  const frame = adapter.getTopLevelFrame(frameId);
  if (!frame) throw new Error('找不到选中的参考页面');
  const snap = extractPaletteSnapshot(adapter, frameId);
  const swatches: ReferenceSwatch[] = [];
  const seen = new Set<string>();
  for (const t of snap.tokens) {
    if (seen.has(t.hex)) continue;
    seen.add(t.hex);
    swatches.push({
      hex: t.hex,
      weight: Math.max(0.1, t.areaRatio || 0.15),
    });
    if (swatches.length >= 6) break;
  }
  const gradStops = swatches
    .slice(0, 3)
    .map((s) => s.hex)
    .join(', ');
  return {
    kind: 'canvas_frame',
    refId: frame.id,
    label: frame.name,
    swatches,
    gradient: swatches.length >= 2 ? `linear-gradient(135deg, ${gradStops})` : swatches[0]?.hex,
  };
}
