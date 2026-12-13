/**
 * 版式构图分支引擎 (Layout Engine)
 *
 * 将同一份内容（完整保留用户的标题、副标题、卡片、配图、主次按钮文案与颜色）
 * 重排为 4 套结构迥异、零重叠、零溢出的专业版式构图：
 * - hero-top: 大图沉浸 · 海报焦点
 * - editorial-split: 编辑部杂志 · 非对称叙事
 * - bento-grid: Bento 模块化 · 高秩序网格
 * - compact-wide: 高效横版 · 紧凑双栏卡片
 */

import type { LayoutArchetypeId, LayoutProposal, SceneNode } from './types.ts';

export interface LayoutPresetPair {
  id: string;
  label: string;
  description: string;
  proposals: [LayoutProposal, LayoutProposal];
}

export const LAYOUT_PRESET_PAIRS: LayoutPresetPair[] = [
  {
    id: 'focus-vs-editorial',
    label: '沉浸 vs. 杂志',
    description: '视觉顶置焦点构图 vs. 呼吸感编辑部版式',
    proposals: [
      {
        layoutId: 'hero-top',
        directionName: '大图沉浸版',
        rationale: '视觉焦点全幅顶置，标题居中聚焦，主操作全宽沉底',
        source: 'preset',
        tags: ['视觉顶置', '居中焦点'],
        previewDiagram: 'hero',
      },
      {
        layoutId: 'editorial-split',
        directionName: '编辑杂志版',
        rationale: '大号展示标题配合非对称留白与信息卡，强化阅读节奏',
        source: 'preset',
        tags: ['大标题', '非对称叙事'],
        previewDiagram: 'editorial',
      },
    ],
  },
  {
    id: 'bento-vs-wide',
    label: 'Bento vs. 横版',
    description: '模块化宫格布局 vs. 高效宽屏双栏卡片',
    proposals: [
      {
        layoutId: 'bento-grid',
        directionName: 'Bento 模块版',
        rationale: '信息与视觉拆分为高秩序双列模块，层次清晰一目了然',
        source: 'preset',
        tags: ['双列模块', '秩序网格'],
        previewDiagram: 'bento',
      },
      {
        layoutId: 'compact-wide',
        directionName: '高效横版卡',
        rationale: '扩展为横向双栏结构，左视觉/指标右决策操作，适合宽屏展示',
        source: 'preset',
        tags: ['横向双栏', '高信息密度'],
        previewDiagram: 'wide',
      },
    ],
  },
];

interface ClassifiedParts {
  badge?: SceneNode;
  title?: SceneNode;
  subtitle?: SceneNode;
  caption?: SceneNode;
  media?: SceneNode;
  cards: SceneNode[];
  primaryCta?: SceneNode;
  secondaryCta?: SceneNode;
  extras: SceneNode[];
}

function classifyTopChildren(frame: SceneNode): ClassifiedParts {
  const parts: ClassifiedParts = { cards: [], extras: [] };
  const children = frame.children ?? [];

  for (const child of children) {
    const slot = child.slot;
    const name = child.name;

    if (slot === 'badge' || (!slot && /(badge|tag|pill|标签)/i.test(name))) {
      parts.badge = child;
    } else if (slot === 'title' || (!slot && child.type === 'TEXT' && (child.fontSize ?? 14) >= 18)) {
      parts.title = child;
    } else if (slot === 'subtitle' || (!slot && child.type === 'TEXT' && /(副标题|sub)/i.test(name))) {
      parts.subtitle = child;
    } else if (slot === 'caption' || (!slot && child.type === 'TEXT' && /(状态|顶部)/i.test(name))) {
      parts.caption = child;
    } else if (slot === 'media' || child.type === 'IMAGE') {
      parts.media = child;
    } else if (
      slot === 'primary_cta' ||
      (!slot && /(主按钮|cta|primary|播放主按钮)/i.test(name))
    ) {
      parts.primaryCta = child;
    } else if (
      slot === 'secondary_cta' ||
      (!slot && /(次级|次按钮|歌词按钮|分享)/i.test(name))
    ) {
      parts.secondaryCta = child;
    } else if (
      slot === 'card' ||
      slot === 'kpi_1' ||
      slot === 'kpi_2' ||
      (!slot && (child.type === 'FRAME' || child.type === 'RECTANGLE'))
    ) {
      parts.cards.push(child);
    } else {
      parts.extras.push(child);
    }
  }

  return parts;
}

/** 调整容器尺寸时同步把内部子元素安全重排，杜绝溢出或错位 */
function refitContainerChildren(container: SceneNode, newW: number, newH: number): void {
  const oldW = Math.max(1, container.width);
  const oldH = Math.max(1, container.height);
  container.width = Math.round(newW);
  container.height = Math.round(newH);

  const kids = container.children ?? [];
  if (kids.length === 0) return;

  // 单文本按钮 / 标签：始终严格水平铺满 + 垂直居中
  if (kids.length === 1 && kids[0]!.type === 'TEXT') {
    const label = kids[0]!;
    const textH = label.height || Math.ceil((label.fontSize ?? 13) * 1.35);
    label.x = 0;
    label.width = container.width;
    label.y = Math.max(2, Math.round((container.height - textH) / 2));
    label.textAlign = 'center';
    return;
  }

  // 多元素卡片：保持安全内边距并按新宽度自适应文本换行
  const padX = Math.min(18, Math.round(container.width * 0.08));
  const innerW = Math.max(40, container.width - padX * 2);
  const scaleY = container.height / oldH;
  const scaleX = container.width / oldW;

  for (const child of kids) {
    if (child.type === 'TEXT') {
      child.x = padX;
      child.width = innerW;
      child.y = Math.max(10, Math.round(child.y * scaleY));
      child.height = Math.max(18, Math.round(child.height * Math.max(0.85, scaleY)));
    } else {
      // 进度条等内部图形按比例缩放
      child.x = Math.round(child.x * scaleX);
      child.width = Math.max(16, Math.round(child.width * scaleX));
      child.y = Math.round(child.y * scaleY);
    }
  }
}

/**
 * 原地对一个已克隆好的 Frame 施加目标版式构图（保留全部内容与纯色）
 */
export function applyLayoutArchetypeToFrame(
  frame: SceneNode,
  layoutId: LayoutArchetypeId
): void {
  if (layoutId === 'original') return;
  const parts = classifyTopChildren(frame);

  if (layoutId === 'hero-top') {
    // 1. 大图沉浸版：顶部全幅视觉焦点 + 居中大标题 + 精炼信息卡 + 通栏双按钮
    const W = 360;
    const pad = 22;
    const innerW = W - pad * 2;
    let curY = 0;

    if (parts.media) {
      parts.media.x = 0;
      parts.media.y = 0;
      parts.media.width = W;
      parts.media.height = 166;
      parts.media.borderRadius = 0;
      curY = 184;
    } else {
      curY = 24;
    }

    if (parts.badge) {
      const bw = Math.min(116, parts.badge.width || 98);
      refitContainerChildren(parts.badge, bw, 26);
      if (parts.media) {
        // 徽章浮在顶图左上角，海报质感拉满
        parts.badge.x = 18;
        parts.badge.y = 18;
      } else {
        parts.badge.x = Math.round((W - bw) / 2);
        parts.badge.y = curY;
        curY += 36;
      }
    }

    if (parts.caption) {
      parts.caption.x = pad;
      parts.caption.y = curY;
      parts.caption.width = innerW;
      parts.caption.textAlign = 'center';
      curY += 24;
    }

    if (parts.title) {
      parts.title.x = pad;
      parts.title.y = curY;
      parts.title.width = innerW;
      parts.title.fontSize = Math.max(22, (parts.title.fontSize ?? 22) + 2);
      parts.title.textAlign = 'center';
      parts.title.height = 34;
      curY += 38;
    }

    if (parts.subtitle) {
      parts.subtitle.x = pad;
      parts.subtitle.y = curY;
      parts.subtitle.width = innerW;
      parts.subtitle.textAlign = 'center';
      parts.subtitle.height = 34;
      curY += 42;
    }

    if (parts.cards.length === 1) {
      const card = parts.cards[0]!;
      card.x = pad;
      card.y = curY;
      refitContainerChildren(card, innerW, Math.min(116, Math.max(96, card.height)));
      curY += card.height + 16;
    } else if (parts.cards.length >= 2) {
      const gap = 12;
      const colW = Math.floor((innerW - gap) / 2);
      parts.cards.slice(0, 2).forEach((card, i) => {
        card.x = pad + i * (colW + gap);
        card.y = curY;
        refitContainerChildren(card, colW, 114);
      });
      curY += 130;
    }

    if (parts.primaryCta) {
      parts.primaryCta.x = pad;
      parts.primaryCta.y = curY;
      refitContainerChildren(parts.primaryCta, innerW, 46);
      curY += 56;
    }
    if (parts.secondaryCta) {
      parts.secondaryCta.x = pad;
      parts.secondaryCta.y = curY;
      refitContainerChildren(parts.secondaryCta, innerW, 40);
      curY += 52;
    }

    frame.width = W;
    frame.height = Math.max(420, curY + 12);
    // 保证 badge 浮在顶图之上（排在 children 后方以获得更高层叠顺序）
    if (parts.media && parts.badge && frame.children) {
      frame.children = [
        ...frame.children.filter((c) => c !== parts.badge),
        parts.badge,
      ];
    }
    return;
  }

  if (layoutId === 'editorial-split') {
    // 2. 编辑杂志版：超大左对齐标题 + 非对称图文分区 + 精致底部动作栏
    const W = 380;
    const pad = 26;
    const innerW = W - pad * 2;
    let curY = 26;

    if (parts.badge) {
      parts.badge.x = pad;
      parts.badge.y = curY;
      refitContainerChildren(parts.badge, Math.min(108, parts.badge.width || 96), 24);
      curY += 34;
    } else if (parts.caption) {
      parts.caption.x = pad;
      parts.caption.y = curY;
      parts.caption.width = innerW;
      parts.caption.textAlign = 'left';
      curY += 26;
    }

    if (parts.title) {
      parts.title.x = pad;
      parts.title.y = curY;
      parts.title.width = innerW;
      parts.title.fontSize = Math.min(30, (parts.title.fontSize ?? 22) + 5);
      parts.title.letterSpacing = -0.8;
      parts.title.textAlign = 'left';
      parts.title.height = 40;
      curY += 44;
    }

    if (parts.subtitle) {
      parts.subtitle.x = pad;
      parts.subtitle.y = curY;
      parts.subtitle.width = innerW;
      parts.subtitle.textAlign = 'left';
      parts.subtitle.height = 36;
      curY += 46;
    }

    // 中部非对称双区：若有配图 + 卡片，左卡右图并排！
    if (parts.media && parts.cards.length >= 1) {
      const card = parts.cards[0]!;
      const leftW = Math.round(innerW * 0.56);
      const rightW = innerW - leftW - 12;
      const rowH = 144;

      card.x = pad;
      card.y = curY;
      refitContainerChildren(card, leftW, rowH);

      parts.media.x = pad + leftW + 12;
      parts.media.y = curY;
      parts.media.width = rightW;
      parts.media.height = rowH;
      parts.media.borderRadius = 14;
      curY += rowH + 22;
    } else if (parts.cards.length >= 2) {
      // 双指标卡转为上下错落层次（主卡大、次卡紧致）
      parts.cards[0]!.x = pad;
      parts.cards[0]!.y = curY;
      refitContainerChildren(parts.cards[0]!, innerW, 92);
      curY += 104;

      parts.cards[1]!.x = pad;
      parts.cards[1]!.y = curY;
      refitContainerChildren(parts.cards[1]!, innerW, 92);
      curY += 110;
    } else if (parts.media) {
      parts.media.x = pad;
      parts.media.y = curY;
      parts.media.width = innerW;
      parts.media.height = 140;
      curY += 158;
    }

    // 底部：左次按钮、右大主按钮（杂志式阅读动线终点在右下）
    if (parts.secondaryCta && parts.primaryCta) {
      const secW = 104;
      const priW = innerW - secW - 10;
      parts.secondaryCta.x = pad;
      parts.secondaryCta.y = curY;
      refitContainerChildren(parts.secondaryCta, secW, 44);

      parts.primaryCta.x = pad + secW + 10;
      parts.primaryCta.y = curY;
      refitContainerChildren(parts.primaryCta, priW, 44);
      curY += 66;
    } else if (parts.primaryCta) {
      parts.primaryCta.x = pad;
      parts.primaryCta.y = curY;
      refitContainerChildren(parts.primaryCta, innerW, 44);
      curY += 66;
    }

    frame.width = W;
    frame.height = Math.max(380, curY + 8);
    return;
  }

  if (layoutId === 'bento-grid') {
    // 3. Bento 模块化网格：上部标题区 + 双列模块化 Bento 区块 + 底部操作条
    const W = 400;
    const pad = 20;
    const innerW = W - pad * 2;
    const gap = 12;
    let curY = 22;

    if (parts.title) {
      parts.title.x = pad;
      parts.title.y = curY;
      parts.title.width = parts.badge ? innerW - 112 : innerW;
      parts.title.fontSize = 21;
      parts.title.textAlign = 'left';
      parts.title.height = 30;
    }
    if (parts.badge) {
      const bw = 100;
      parts.badge.x = pad + innerW - bw;
      parts.badge.y = curY + 2;
      refitContainerChildren(parts.badge, bw, 26);
    }
    curY += 36;

    if (parts.subtitle) {
      parts.subtitle.x = pad;
      parts.subtitle.y = curY;
      parts.subtitle.width = innerW;
      parts.subtitle.textAlign = 'left';
      parts.subtitle.height = 24;
      curY += 32;
    } else if (parts.caption) {
      parts.caption.x = pad;
      parts.caption.y = curY;
      parts.caption.width = innerW;
      parts.caption.textAlign = 'left';
      curY += 26;
    }

    // Bento 主网格区：左视觉 + 右内容卡 或 双列 Bento
    const colW = Math.floor((innerW - gap) / 2);
    if (parts.media && parts.cards.length >= 1) {
      const tileH = 156;
      parts.media.x = pad;
      parts.media.y = curY;
      parts.media.width = colW;
      parts.media.height = tileH;
      parts.media.borderRadius = 16;

      parts.cards[0]!.x = pad + colW + gap;
      parts.cards[0]!.y = curY;
      refitContainerChildren(parts.cards[0]!, colW, tileH);
      curY += tileH + gap;
    } else if (parts.cards.length >= 2) {
      const tileH = 136;
      parts.cards.slice(0, 2).forEach((card, i) => {
        card.x = pad + i * (colW + gap);
        card.y = curY;
        refitContainerChildren(card, colW, tileH);
      });
      curY += tileH + gap;
    }

    // 底部 Bento 操作格子（主操作占 64%，次操作占 36%）
    if (parts.primaryCta && parts.secondaryCta) {
      const priW = Math.round((innerW - gap) * 0.64);
      const secW = innerW - gap - priW;
      parts.primaryCta.x = pad;
      parts.primaryCta.y = curY;
      refitContainerChildren(parts.primaryCta, priW, 48);

      parts.secondaryCta.x = pad + priW + gap;
      parts.secondaryCta.y = curY;
      refitContainerChildren(parts.secondaryCta, secW, 48);
      curY += 68;
    } else if (parts.primaryCta) {
      parts.primaryCta.x = pad;
      parts.primaryCta.y = curY;
      refitContainerChildren(parts.primaryCta, innerW, 48);
      curY += 68;
    }

    frame.width = W;
    frame.height = Math.max(320, curY);
    return;
  }

  if (layoutId === 'compact-wide') {
    // 4. 高效横版双栏：宽屏卡片（520 × 288），左侧内容叙事 + 右侧视觉/指标与操作区
    const W = 520;
    const H = 296;
    const pad = 22;
    const gap = 18;
    const leftW = 248;
    const rightX = pad + leftW + gap;
    const rightW = W - rightX - pad;

    let leftY = 22;
    if (parts.badge) {
      parts.badge.x = pad;
      parts.badge.y = leftY;
      refitContainerChildren(parts.badge, 96, 24);
      leftY += 34;
    } else if (parts.caption) {
      parts.caption.x = pad;
      parts.caption.y = leftY;
      parts.caption.width = leftW;
      parts.caption.textAlign = 'left';
      leftY += 24;
    }

    if (parts.title) {
      parts.title.x = pad;
      parts.title.y = leftY;
      parts.title.width = leftW;
      parts.title.fontSize = 20;
      parts.title.textAlign = 'left';
      parts.title.height = 28;
      leftY += 32;
    }

    if (parts.subtitle) {
      parts.subtitle.x = pad;
      parts.subtitle.y = leftY;
      parts.subtitle.width = leftW;
      parts.subtitle.textAlign = 'left';
      parts.subtitle.height = 36;
      leftY += 42;
    }

    // 左侧底部放置按钮组
    const btnY = H - pad - 42;
    if (parts.primaryCta && parts.secondaryCta) {
      const priW = 148;
      const secW = leftW - priW - 8;
      parts.primaryCta.x = pad;
      parts.primaryCta.y = btnY;
      refitContainerChildren(parts.primaryCta, priW, 42);

      parts.secondaryCta.x = pad + priW + 8;
      parts.secondaryCta.y = btnY;
      refitContainerChildren(parts.secondaryCta, secW, 42);
    } else if (parts.primaryCta) {
      parts.primaryCta.x = pad;
      parts.primaryCta.y = btnY;
      refitContainerChildren(parts.primaryCta, leftW, 42);
    }

    // 右栏：视觉图 + 说明卡堆叠，或双指标卡堆叠
    let rightY = 22;
    if (parts.media && parts.cards.length >= 1) {
      parts.media.x = rightX;
      parts.media.y = rightY;
      parts.media.width = rightW;
      parts.media.height = 112;
      parts.media.borderRadius = 14;
      rightY += 124;

      parts.cards[0]!.x = rightX;
      parts.cards[0]!.y = rightY;
      refitContainerChildren(parts.cards[0]!, rightW, H - rightY - pad);
    } else if (parts.cards.length >= 2) {
      const cardH = Math.floor((H - pad * 2 - 12) / 2);
      parts.cards[0]!.x = rightX;
      parts.cards[0]!.y = rightY;
      refitContainerChildren(parts.cards[0]!, rightW, cardH);

      parts.cards[1]!.x = rightX;
      parts.cards[1]!.y = rightY + cardH + 12;
      refitContainerChildren(parts.cards[1]!, rightW, cardH);
    } else if (parts.media) {
      parts.media.x = rightX;
      parts.media.y = rightY;
      parts.media.width = rightW;
      parts.media.height = H - pad * 2;
      parts.media.borderRadius = 16;
    }

    frame.width = W;
    frame.height = H;
  }
}

export function buildLayoutProposals(pairId: string): [LayoutProposal, LayoutProposal] {
  const pair = LAYOUT_PRESET_PAIRS.find((p) => p.id === pairId) ?? LAYOUT_PRESET_PAIRS[0]!;
  return [{ ...pair.proposals[0] }, { ...pair.proposals[1] }];
}
