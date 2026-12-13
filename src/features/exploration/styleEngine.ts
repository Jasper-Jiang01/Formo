/**
 * 视觉风格 DNA 引擎 (Style Language Engine)
 *
 * 不只换色——将「配色 + 字体气质(衬线/无衬线/等宽) + 圆角体系 + 描边粗细 + 投影语言」
 * 打包为成套的设计语言 DNA，让同一张稿件瞬间呈现出截然不同的视觉性格。
 */

import type {
  PaletteSnapshot,
  SceneNode,
  StyleDnaSpec,
  StyleProposal,
} from './types.ts';
import { mapSnapshotToTheme } from './presets.ts';

export interface StylePresetPair {
  id: string;
  label: string;
  description: string;
  specs: [StyleDnaSpec, StyleDnaSpec];
}

export const STYLE_PRESET_PAIRS: StylePresetPair[] = [
  {
    id: 'editorial-vs-terminal',
    label: '杂志 vs. 极客',
    description: '衬线纸感编辑部风格 vs. 等宽深色极客终端',
    specs: [
      {
        styleId: 'editorial-serif',
        directionName: '编辑部杂志',
        rationale: '衬线大标题、微直角边界、1.5px 锐利炭黑线框与暖纸底色',
        tags: ['衬线字体', '微直角', '线框无影'],
        fontHeading: 'serif',
        fontBody: 'sans',
        radii: { frame: 4, card: 2, button: 2, media: 2 },
        strokeWidth: 1.5,
        shadowStyle: 'none',
        theme: {
          canvasBg: '#F7F3EA',
          surface: '#FFFDF8',
          surfaceElevated: '#EFE8DA',
          accent: '#B91C1C',
          accentSecondary: '#1C1917',
          stroke: '#292524',
          textPrimary: '#1C1917',
          textSecondary: '#57534E',
          textOnAccent: '#FFFDF8',
        },
      },
      {
        styleId: 'cyber-terminal',
        directionName: '极客终端',
        rationale: '等宽数字与标题、深炭黑底色、荧光青强调与精密暗色描边',
        tags: ['等宽字体', '深色精密', '微光描边'],
        fontHeading: 'mono',
        fontBody: 'mono',
        radii: { frame: 8, card: 6, button: 6, media: 6 },
        strokeWidth: 1,
        shadowStyle: 'soft',
        shadowColor: 'rgba(6, 182, 212, 0.16)',
        theme: {
          canvasBg: '#090D16',
          surface: '#111827',
          surfaceElevated: '#1A2234',
          accent: '#22D3EE',
          accentSecondary: '#A855F7',
          stroke: '#2B3A55',
          textPrimary: '#E2E8F0',
          textSecondary: '#94A3B8',
          textOnAccent: '#06131A',
        },
      },
    ],
  },
  {
    id: 'soft-vs-brutalist',
    label: '柔光 vs. 新粗野',
    description: '大圆角弥散柔光消费感 vs. 纯黑硬边新粗野海报感',
    specs: [
      {
        styleId: 'soft-tactile',
        directionName: '柔光消费',
        rationale: '超大亲和圆角、胶囊按钮、弱化边框与轻盈弥散投影',
        tags: ['大圆角', '胶囊按钮', '柔光弥散'],
        fontHeading: 'sans',
        fontBody: 'sans',
        radii: { frame: 30, card: 22, button: 999, media: 20 },
        strokeWidth: 0,
        shadowStyle: 'soft',
        shadowColor: 'rgba(79, 70, 229, 0.12)',
        theme: {
          canvasBg: '#F4F3FF',
          surface: '#FFFFFF',
          surfaceElevated: '#EAE8FF',
          accent: '#5B4BFF',
          accentSecondary: '#EC4899',
          stroke: '#E4E2F8',
          textPrimary: '#1E1B4B',
          textSecondary: '#635F8C',
          textOnAccent: '#FFFFFF',
        },
      },
      {
        styleId: 'neo-brutalist',
        directionName: '新粗野海报',
        rationale: '0px 锐利直角、2.5px 纯黑粗描边、撞色明黄与硬核偏移阴影',
        tags: ['0px 直角', '粗黑描边', '硬核阴影'],
        fontHeading: 'sans',
        fontBody: 'mono',
        radii: { frame: 0, card: 0, button: 0, media: 0 },
        strokeWidth: 2.5,
        shadowStyle: 'hard',
        shadowColor: '#111111',
        theme: {
          canvasBg: '#FFF5CC',
          surface: '#FFFFFF',
          surfaceElevated: '#FFE484',
          accent: '#FF4D2E',
          accentSecondary: '#111111',
          stroke: '#111111',
          textPrimary: '#111111',
          textSecondary: '#3F3A2A',
          textOnAccent: '#FFFFFF',
        },
      },
    ],
  },
  {
    id: 'luxury-vs-swiss',
    label: '暗金 vs. 瑞士',
    description: '静谧黑金奢华氛围 vs. 国际主义理性瑞士网格',
    specs: [
      {
        styleId: 'quiet-luxury',
        directionName: '静谧暗金',
        rationale: '黑曜石哑光底配香槟金焦点与优雅衬线，克制而高级',
        tags: ['衬线奢感', '黑金配色', '细线层次'],
        fontHeading: 'serif',
        fontBody: 'sans',
        radii: { frame: 14, card: 10, button: 8, media: 10 },
        strokeWidth: 1,
        shadowStyle: 'soft',
        shadowColor: 'rgba(0, 0, 0, 0.45)',
        theme: {
          canvasBg: '#121110',
          surface: '#1C1A18',
          surfaceElevated: '#262320',
          accent: '#D4AF6A',
          accentSecondary: '#A88952',
          stroke: '#3A332A',
          textPrimary: '#F5EFE6',
          textSecondary: '#A99F91',
          textOnAccent: '#16130E',
        },
      },
      {
        styleId: 'swiss-grid',
        directionName: '瑞士国际主义',
        rationale: '高纯度中性灰阶、严谨小圆角、经典瑞士红强调与无装饰骨架',
        tags: ['无衬线粗体', '4px 理性角', '瑞士红'],
        fontHeading: 'sans',
        fontBody: 'sans',
        radii: { frame: 6, card: 4, button: 4, media: 4 },
        strokeWidth: 1,
        shadowStyle: 'none',
        theme: {
          canvasBg: '#ECEEF1',
          surface: '#FFFFFF',
          surfaceElevated: '#E1E5EA',
          accent: '#DC2626',
          accentSecondary: '#111827',
          stroke: '#CBD2DA',
          textPrimary: '#0F172A',
          textSecondary: '#475569',
          textOnAccent: '#FFFFFF',
        },
      },
    ],
  },
];

/**
 * 仅对画框的形态语言（字体、圆角、描边粗细、投影风格）进行施加——
 * 刻意与颜色施加解耦，这样跨分支 Remix 可以做到「A 的颜色 + B 的形态语言」！
 */
export function applyStyleMorphologyToFrame(
  frame: SceneNode,
  dna: StyleDnaSpec,
  strokeFallbackHex?: string
): void {
  const walk = (node: SceneNode, isRoot: boolean) => {
    if (isRoot) {
      node.borderRadius = dna.radii.frame;
      node.strokeWidth = dna.strokeWidth;
      node.shadowStyle = dna.shadowStyle;
      node.shadowColor = dna.shadowColor;
      node.hasShadow = dna.shadowStyle !== 'none';
      if (dna.strokeWidth > 0 && (!node.strokes || node.strokes.length === 0)) {
        node.strokes = [{ type: 'SOLID', hex: strokeFallbackHex ?? dna.theme.stroke }];
      }
    } else if (node.type === 'TEXT') {
      const isHeading =
        node.slot === 'title' ||
        node.slot === 'card_title' ||
        (node.fontSize ?? 14) >= 18;
      node.fontFamily = isHeading ? dna.fontHeading : dna.fontBody;
    } else if (node.type === 'IMAGE') {
      node.borderRadius = dna.radii.media;
      node.strokeWidth = dna.strokeWidth >= 2 ? dna.strokeWidth : 0;
      if (dna.strokeWidth >= 2 && (!node.strokes || node.strokes.length === 0)) {
        node.strokes = [{ type: 'SOLID', hex: strokeFallbackHex ?? dna.theme.stroke }];
      }
    } else {
      const isButtonOrBadge =
        node.slot === 'primary_cta' ||
        node.slot === 'secondary_cta' ||
        node.slot === 'badge' ||
        /(按钮|cta|badge|标签)/i.test(node.name);
      node.borderRadius = isButtonOrBadge ? dna.radii.button : dna.radii.card;
      node.strokeWidth = dna.strokeWidth;
      node.shadowStyle = isButtonOrBadge && dna.shadowStyle === 'hard' ? 'hard' : 'none';
      node.shadowColor = dna.shadowColor;
      if (dna.strokeWidth >= 2 && (!node.strokes || node.strokes.length === 0)) {
        node.strokes = [{ type: 'SOLID', hex: strokeFallbackHex ?? dna.theme.stroke }];
      }
    }

    if (node.children) {
      for (const child of node.children) {
        walk(child, false);
      }
    }
  };

  walk(frame, true);
}

export function buildStyleProposals(
  snapshot: PaletteSnapshot,
  pairId: string
): [StyleProposal, StyleProposal] {
  const pair = STYLE_PRESET_PAIRS.find((p) => p.id === pairId) ?? STYLE_PRESET_PAIRS[0]!;

  const toProposal = (dna: StyleDnaSpec): StyleProposal => ({
    styleId: dna.styleId,
    directionName: dna.directionName,
    rationale: dna.rationale,
    source: 'preset',
    tags: dna.tags,
    dna,
    colorProposal: mapSnapshotToTheme(snapshot, {
      directionName: dna.directionName,
      rationale: dna.rationale,
      ...dna.theme,
    }),
  });

  return [toProposal(pair.specs[0]), toProposal(pair.specs[1])];
}
