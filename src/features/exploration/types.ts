/**
 * AI 画布 V0.2 多维设计探索领域模型
 * 支持 4 类探索分支：color（配色氛围）| layout（版式构图）| style（视觉风格 DNA）| remix（跨分支混搭）
 */

export type SemanticColorRole = 'canvas_bg' | 'surface' | 'accent' | 'stroke' | 'text';

export type ExplorationDimension = 'color' | 'layout' | 'style' | 'remix';

export type LayoutArchetypeId = 'original' | 'hero-top' | 'editorial-split' | 'bento-grid' | 'compact-wide';

export type FontFamilyTone = 'sans' | 'serif' | 'mono';
export type ShadowStyle = 'none' | 'soft' | 'hard';

/** 节点语义槽位：使版式引擎能安全重组任意样稿，同时完整保留文字与纯色 */
export type NodeSlot =
  | 'badge'
  | 'title'
  | 'subtitle'
  | 'card'
  | 'card_title'
  | 'card_body'
  | 'media'
  | 'primary_cta'
  | 'secondary_cta'
  | 'kpi_1'
  | 'kpi_2'
  | 'caption';

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SolidPaint {
  type: 'SOLID';
  hex: string; // 规范化的 #RRGGBB
  opacity?: number;
  visible?: boolean;
}

export interface OtherPaint {
  type: 'GRADIENT' | 'IMAGE' | 'OTHER';
  visible?: boolean;
}

export type NodePaint = SolidPaint | OtherPaint;

export interface SceneNode {
  id: string;
  name: string;
  type: 'FRAME' | 'RECTANGLE' | 'ELLIPSE' | 'VECTOR' | 'TEXT' | 'GROUP' | 'IMAGE' | 'OTHER';
  slot?: NodeSlot;
  clonedFrom?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation?: number;
  visible?: boolean;
  locked?: boolean;
  fills?: NodePaint[];
  strokes?: NodePaint[];
  strokeWidth?: number;
  hasShadow?: boolean;
  shadowStyle?: ShadowStyle;
  shadowColor?: string;
  hasMixedTextStyle?: boolean;
  textContent?: string;
  borderRadius?: number;
  fontSize?: number;
  fontWeight?: number;
  fontFamily?: FontFamilyTone;
  letterSpacing?: number;
  lineHeight?: number;
  textAlign?: 'left' | 'center' | 'right';
  imageStyle?: 'spring' | 'album' | 'chart';
  children?: SceneNode[];
  /** 用于跨保存会话持久化分支血缘（对应 OpenPencil / Figma pluginData） */
  metadata?: Record<string, unknown>;
}

/** 相对节点路径：通过子树下标精确定位克隆后副本里的对应图层 */
export interface NodeColorRef {
  path: number[];
  target: 'fill' | 'stroke';
  paintIndex: number;
  originalHex: string;
  nodeId: string;
}

export interface SemanticColorToken {
  id: string; // 如 t1, t2, ...
  role: SemanticColorRole;
  hex: string;
  areaRatio: number;
  on?: string;
  count: number;
}

export interface ExtractionWarnings {
  hasImage: boolean;
  hasGradient: boolean;
  hasShadow: boolean;
  hasMixedTextStyle: boolean;
}

export interface PaletteSnapshot {
  docId: string;
  frameId: string;
  frameName: string;
  frameRevision: number;
  bounds: Rect;
  tokens: SemanticColorToken[];
  refsByTokenId: Record<string, NodeColorRef[]>;
  warnings: ExtractionWarnings;
}

export interface ReferenceSwatch {
  hex: string;
  weight: number;
}

/** 统一探索意图：覆盖预设、中文意图、参考图、版式与风格 DNA */
export type ExplorationIntent =
  | { kind: 'preset'; presetPairId: string }
  | { kind: 'text'; prompt: string }
  | {
      kind: 'reference_image';
      swatches: ReferenceSwatch[];
      imageLabel?: string;
      prompt?: string;
    };

export interface ColorProposal {
  directionName: string;
  rationale: string;
  source: 'preset' | 'ai' | 'reference';
  tokenMap: Record<string, string>; // tokenId -> #RRGGBB
  contrastFixes?: number;
}

export interface LayoutProposal {
  layoutId: LayoutArchetypeId;
  directionName: string;
  rationale: string;
  source: 'preset' | 'ai';
  tags: string[]; // 如 ['大图顶置', '全宽操作栏']
  previewDiagram: 'hero' | 'editorial' | 'bento' | 'wide';
}

export interface StyleDnaSpec {
  styleId: string;
  directionName: string;
  rationale: string;
  tags: string[];
  fontHeading: FontFamilyTone;
  fontBody: FontFamilyTone;
  /** 圆角体系：frame / card / button / pill */
  radii: {
    frame: number;
    card: number;
    button: number;
    media: number;
  };
  strokeWidth: number;
  shadowStyle: ShadowStyle;
  shadowColor?: string;
  /** 同步联动的色彩主题 */
  theme: {
    canvasBg: string;
    surface: string;
    surfaceElevated: string;
    accent: string;
    accentSecondary: string;
    stroke: string;
    textPrimary: string;
    textSecondary: string;
    textOnAccent: string;
  };
}

export interface StyleProposal {
  styleId: string;
  directionName: string;
  rationale: string;
  source: 'preset' | 'ai';
  tags: string[];
  dna: StyleDnaSpec;
  colorProposal: ColorProposal;
}

/** 附着在副本画框上的分支血缘信息，支持单维回填、多代分支树与跨分支 Remix */
export interface BranchMeta {
  schemaVersion: 2;
  groupId: string;
  parentFrameId: string;
  /** 跨分支混搭时可记录多个父画框 ID，画布自动绘制多源汇聚连线 */
  sourceFrameIds?: string[];
  dimension: ExplorationDimension;
  directionName: string;
  source: 'preset' | 'ai' | 'reference' | 'remix';
  /** 颜色配方（color / style / remix 具备） */
  tokenMap?: Record<string, string>;
  refsByTokenId?: Record<string, NodeColorRef[]>;
  /** 版式配方（layout / remix 具备） */
  layoutId?: LayoutArchetypeId;
  /** 风格 DNA 配方（style / remix 具备） */
  styleDna?: StyleDnaSpec;
  /** 展示在副本顶部的核心色卡 */
  previewSwatches: string[];
  /** 展示在副本顶部的变化标签，如 ['版式: 大图沉浸'] 或 ['风格: 新粗野'] */
  summaryTag?: string;
  /** 若由可复用探索配方生成，记录来源配方 ID 与名称 */
  recipeId?: string;
  recipeName?: string;
  createdAt: number;
}

export interface CreatedBranchResult {
  groupId: string;
  parentFrameId: string;
  dimension: ExplorationDimension;
  branches: Array<{
    frameId: string;
    directionName: string;
    bounds: Rect;
    meta: BranchMeta;
  }>;
}

export interface RemixSelection {
  baseFrameId: string;
  colorSourceId: string;
  layoutSourceId: string;
  styleSourceId: string;
}

export interface EligibilityResult {
  eligible: boolean;
  reason?: string;
}

export const BRANCH_META_KEY = 'ai_canvas.exploration.branch_meta';
