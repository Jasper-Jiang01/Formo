/**
 * 设计师精选本地预设（用于零配置开箱体验、离线兜底与基准对照）
 * 每组预设包含 2 个方向差异清晰的高质感主题
 */

import type { ColorProposal, PaletteSnapshot } from './types.ts';
import { relativeLuminance, shiftLightness } from './colorUtils.ts';

export interface DesignerTheme {
  directionName: string;
  rationale: string;
  canvasBg: string;
  surface: string;
  surfaceElevated: string;
  accent: string;
  accentSecondary: string;
  stroke: string;
  textPrimary: string;
  textSecondary: string;
  textOnAccent: string;
}

export interface PresetPair {
  id: string;
  label: string;
  description: string;
  themes: [DesignerTheme, DesignerTheme];
}

export const PRESET_PAIRS: PresetPair[] = [
  {
    id: 'day-night-review',
    label: '日夜评审',
    description: '温暖纸感日间版 vs. 克制深邃暗夜版',
    themes: [
      {
        directionName: '日间纸感',
        rationale: '暖灰微纸底配深炭字，降低纯白刺眼感，强调主操作焦点',
        canvasBg: '#F6F4EF',
        surface: '#FFFFFF',
        surfaceElevated: '#ECE8DF',
        accent: '#1F5EFF',
        accentSecondary: '#E65B2E',
        stroke: '#DDD7CB',
        textPrimary: '#1A1917',
        textSecondary: '#5F5B53',
        textOnAccent: '#FFFFFF',
      },
      {
        directionName: '深夜终端',
        rationale: '深靛夜色底搭配冷蓝层次卡片与电光青强调，适合夜间评审',
        canvasBg: '#0B101B',
        surface: '#141C2E',
        surfaceElevated: '#1D2740',
        accent: '#38BDF8',
        accentSecondary: '#A78BFA',
        stroke: '#273452',
        textPrimary: '#F1F5F9',
        textSecondary: '#94A3B8',
        textOnAccent: '#07131D',
      },
    ],
  },
  {
    id: 'spring-mood',
    label: '春日双境',
    description: '轻盈浅色花园 vs. 浓郁夜晚音乐节',
    themes: [
      {
        directionName: '浅色花园',
        rationale: '嫩雾绿白底配鼠尾草表面和森林绿主色，清爽通透',
        canvasBg: '#F3F7F2',
        surface: '#FFFFFF',
        surfaceElevated: '#E4EFE2',
        accent: '#236B48',
        accentSecondary: '#D97736',
        stroke: '#D1DFCE',
        textPrimary: '#16281E',
        textSecondary: '#4B6355',
        textOnAccent: '#FFFFFF',
      },
      {
        directionName: '夜晚音乐节',
        rationale: '深紫黑夜幕衬托霓虹珊瑚与琥珀强调色，张力饱满',
        canvasBg: '#120E1D',
        surface: '#1E1730',
        surfaceElevated: '#2A2142',
        accent: '#FF5E7E',
        accentSecondary: '#FBBF24',
        stroke: '#382C56',
        textPrimary: '#FAF7FF',
        textSecondary: '#B9ADD6',
        textOnAccent: '#1A0710',
      },
    ],
  },
  {
    id: 'editorial-craft',
    label: '平面质感',
    description: '冷冽瑞士网格 vs. 胶片暖阳色调',
    themes: [
      {
        directionName: '冷冽瑞士',
        rationale: '高纯度中性灰阶搭配国际主义朱红强调，结构锋利',
        canvasBg: '#F1F2F4',
        surface: '#FFFFFF',
        surfaceElevated: '#E5E7EB',
        accent: '#D92D20',
        accentSecondary: '#111827',
        stroke: '#D0D5DD',
        textPrimary: '#101828',
        textSecondary: '#475467',
        textOnAccent: '#FFFFFF',
      },
      {
        directionName: '胶片暖阳',
        rationale: '奶油杏底配焦糖棕字与深咖色，温润耐看',
        canvasBg: '#F8D8AC',
        surface: '#FFFDF9',
        surfaceElevated: '#E2C29A',
        accent: '#663B20',
        accentSecondary: '#2F6F6D',
        stroke: '#E3D2BC',
        textPrimary: '#2B1F16',
        textSecondary: '#6B5544',
        textOnAccent: '#FFFDF9',
      },
    ],
  },
];

/**
 * 将单个预设主题语义化映射到原稿的 PaletteSnapshot，
 * 自动区分多级表面阶梯、主次文字以及按钮前景色。
 */
export function mapSnapshotToTheme(snapshot: PaletteSnapshot, theme: DesignerTheme): ColorProposal {
  const tokenMap: Record<string, string> = {};
  const isDarkTheme = relativeLuminance(theme.canvasBg) < 0.2;

  let surfaceIndex = 0;
  let accentIndex = 0;

  // 第一遍：先确定所有背景、表面、强调色与描边
  for (const token of snapshot.tokens) {
    if (token.role === 'canvas_bg') {
      tokenMap[token.id] = theme.canvasBg;
    } else if (token.role === 'surface') {
      if (surfaceIndex === 0) {
        tokenMap[token.id] = theme.surface;
      } else if (surfaceIndex === 1) {
        tokenMap[token.id] = theme.surfaceElevated;
      } else {
        const delta = isDarkTheme ? 0.04 * (surfaceIndex - 1) : -0.04 * (surfaceIndex - 1);
        tokenMap[token.id] = shiftLightness(theme.surfaceElevated, delta);
      }
      surfaceIndex += 1;
    } else if (token.role === 'accent') {
      tokenMap[token.id] = accentIndex === 0 ? theme.accent : theme.accentSecondary;
      accentIndex += 1;
    } else if (token.role === 'stroke') {
      tokenMap[token.id] = theme.stroke;
    }
  }

  // 统计同一背景上的文字集合，区分主字与次字（按原稿与背景的亮度差排序）
  const originalHexById = new Map(snapshot.tokens.map((t) => [t.id, t.hex]));
  const textTokensByBg = new Map<string, typeof snapshot.tokens>();
  for (const token of snapshot.tokens) {
    if (token.role !== 'text') continue;
    const bgKey = token.on ?? '__root__';
    const list = textTokensByBg.get(bgKey) ?? [];
    list.push(token);
    textTokensByBg.set(bgKey, list);
  }

  // 第二遍：根据每个文字所在父背景映射后的实际明暗，分配主字/次字/强调按钮字色
  for (const [bgKey, texts] of textTokensByBg.entries()) {
    const parentToken = snapshot.tokens.find((t) => t.id === bgKey);
    const origBgHex = originalHexById.get(bgKey) ?? '#FFFFFF';
    const mappedBgHex = (bgKey !== '__root__' ? tokenMap[bgKey] : undefined) ?? theme.canvasBg;
    const bgIsDark = relativeLuminance(mappedBgHex) < 0.24;

    // 原稿里离背景亮度差更大的文字视为更重要的主文本
    const sortedTexts = [...texts].sort((a, b) => {
      const diffA = Math.abs(relativeLuminance(a.hex) - relativeLuminance(origBgHex));
      const diffB = Math.abs(relativeLuminance(b.hex) - relativeLuminance(origBgHex));
      return diffB - diffA;
    });

    sortedTexts.forEach((textToken, idx) => {
      if (parentToken?.role === 'accent') {
        tokenMap[textToken.id] = theme.textOnAccent;
      } else if (bgIsDark === isDarkTheme) {
        tokenMap[textToken.id] = idx === 0 ? theme.textPrimary : theme.textSecondary;
      } else {
        // 如果某个局部卡片极性与主题相反，自动翻转文字明暗
        tokenMap[textToken.id] = bgIsDark
          ? idx === 0
            ? '#F8FAFC'
            : '#CBD5E1'
          : idx === 0
            ? '#111827'
            : '#4B5563';
      }
    });
  }

  return {
    directionName: theme.directionName,
    rationale: theme.rationale,
    source: 'preset',
    tokenMap,
  };
}

export function buildPresetProposals(
  snapshot: PaletteSnapshot,
  presetPairId: string
): [ColorProposal, ColorProposal] {
  const pair = PRESET_PAIRS.find((p) => p.id === presetPairId) ?? PRESET_PAIRS[0]!;
  return [mapSnapshotToTheme(snapshot, pair.themes[0]), mapSnapshotToTheme(snapshot, pair.themes[1])];
}
