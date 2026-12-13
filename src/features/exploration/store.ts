/**
 * 多维探索状态机 (Store V0.2)
 *
 * 统一管理三大探索维度（配色氛围 / 版式构图 / 视觉风格 DNA）、
 * 参考图氛围提取、跨分支混搭（Remix）以及完整的请求竞态保护。
 */

import type {
  ColorProposal,
  CreatedBranchResult,
  EligibilityResult,
  LayoutProposal,
  PaletteSnapshot,
  ReferenceSwatch,
  RemixSelection,
  StyleProposal,
} from './types.ts';
import type { CanvasAdapter } from './canvasAdapter.ts';
import { checkSelectionEligibility, extractPaletteSnapshot } from './extractor.ts';
import { PRESET_PAIRS } from './presets.ts';
import { LAYOUT_PRESET_PAIRS, buildLayoutProposals } from './layoutEngine.ts';
import { STYLE_PRESET_PAIRS, buildStyleProposals } from './styleEngine.ts';
import { buildReferenceImageProposals } from './imagePalette.ts';
import { applyCrossBranchRemix } from './remixEngine.ts';
import type { LlmClient } from './planner.ts';
import { planExplorationProposals } from './planner.ts';
import { validateAndRepairProposals } from './guardrail.ts';
import {
  applyBranchToOriginal,
  applyExplorationProposals,
  applyLayoutProposals,
  applyStyleProposals,
} from './applier.ts';

export type ExplorationStatus = 'idle' | 'loading' | 'preview' | 'applying' | 'error';
export type PopoverTab = 'color' | 'layout' | 'style';

export interface ExplorationState {
  isOpen: boolean;
  activeTab: PopoverTab;
  status: ExplorationStatus;
  eligibility: EligibilityResult;
  snapshot: PaletteSnapshot | null;
  promptText: string;
  activePresetPairId: string;
  activeLayoutPairId: string;
  activeStylePairId: string;
  /** 最近拖入或点选的参考图色板 */
  referenceLabel: string | null;
  referenceSwatches: ReferenceSwatch[] | null;
  /** 三维度当前预览方案 */
  proposals: [ColorProposal, ColorProposal] | null;
  layoutProposals: [LayoutProposal, LayoutProposal] | null;
  styleProposals: [StyleProposal, StyleProposal] | null;
  lastCreated: CreatedBranchResult | null;
  errorMessage: string | null;
  hasAiModel: boolean;
}

type Listener = (state: Readonly<ExplorationState>) => void;

export class ExplorationStore {
  private adapter: CanvasAdapter;
  private llmClient?: LlmClient;
  private state: ExplorationState;
  private listeners = new Set<Listener>();
  private requestSeq = 0;
  private activeAbortController: AbortController | null = null;

  constructor(adapter: CanvasAdapter, llmClient?: LlmClient) {
    this.adapter = adapter;
    this.llmClient = llmClient;
    this.state = {
      isOpen: false,
      activeTab: 'color',
      status: 'idle',
      eligibility: checkSelectionEligibility(adapter),
      snapshot: null,
      promptText: '',
      activePresetPairId: PRESET_PAIRS[0]!.id,
      activeLayoutPairId: LAYOUT_PRESET_PAIRS[0]!.id,
      activeStylePairId: STYLE_PRESET_PAIRS[0]!.id,
      referenceLabel: null,
      referenceSwatches: null,
      proposals: null,
      layoutProposals: null,
      styleProposals: null,
      lastCreated: null,
      errorMessage: null,
      hasAiModel: Boolean(llmClient),
    };
  }

  getState(): Readonly<ExplorationState> {
    return this.state;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  setLlmClient(client?: LlmClient): void {
    this.llmClient = client;
    this.patch({ hasAiModel: Boolean(client) });
  }

  setPromptText(text: string): void {
    this.patch({ promptText: text });
  }

  setActiveTab(tab: PopoverTab): void {
    if (this.state.activeTab === tab) return;
    this.abortInFlight();
    this.patch({ activeTab: tab, errorMessage: null });

    if (!this.state.snapshot) return;
    if (tab === 'color') {
      if (!this.state.proposals) {
        void this.previewPresetPair(this.state.activePresetPairId);
      } else {
        this.patch({ status: 'preview' });
      }
    } else if (tab === 'layout') {
      this.previewLayoutPair(this.state.activeLayoutPairId);
    } else if (tab === 'style') {
      this.previewStylePair(this.state.activeStylePairId);
    }
  }

  onSelectionChanged(): void {
    const eligibility = checkSelectionEligibility(this.adapter);
    const selectedId = this.adapter.getSelectedIds()[0];
    const targetChanged = this.state.snapshot?.frameId !== selectedId;

    if (
      !eligibility.eligible ||
      targetChanged ||
      (this.state.snapshot &&
        this.adapter.getFrameRevision(selectedId!) !== this.state.snapshot.frameRevision)
    ) {
      this.abortInFlight();
      this.patch({
        isOpen: false,
        status: 'idle',
        eligibility,
        snapshot: null,
        proposals: null,
        layoutProposals: null,
        styleProposals: null,
        errorMessage: null,
      });
    } else {
      this.patch({ eligibility });
    }
  }

  onDocumentChanged(): void {
    this.abortInFlight();
    this.patch({
      isOpen: false,
      status: 'idle',
      eligibility: checkSelectionEligibility(this.adapter),
      snapshot: null,
      proposals: null,
      layoutProposals: null,
      styleProposals: null,
      referenceLabel: null,
      referenceSwatches: null,
      lastCreated: null,
      errorMessage: null,
    });
  }

  openPopover(initialTab?: PopoverTab): void {
    this.abortInFlight();
    const eligibility = checkSelectionEligibility(this.adapter);
    if (!eligibility.eligible) {
      this.patch({ eligibility, isOpen: false });
      return;
    }

    const frameId = this.adapter.getSelectedIds()[0]!;
    const tab = initialTab ?? this.state.activeTab;
    try {
      const snapshot = extractPaletteSnapshot(this.adapter, frameId);
      this.patch({
        isOpen: true,
        activeTab: tab,
        status: 'idle',
        proposals: null,
        styleProposals: null,
        layoutProposals: null,
        referenceSwatches: null,
        referenceLabel: null,
        eligibility,
        snapshot,
        errorMessage: null,
      });
      if (tab === 'color') {
        void this.previewPresetPair(this.state.activePresetPairId);
      } else if (tab === 'layout') {
        this.previewLayoutPair(this.state.activeLayoutPairId);
      } else {
        this.previewStylePair(this.state.activeStylePairId);
      }
    } catch (err) {
      this.patch({
        isOpen: true,
        eligibility,
        snapshot: null,
        status: 'error',
        proposals: null,
        errorMessage: (err as Error).message,
      });
    }
  }

  closePopover(): void {
    this.abortInFlight();
    this.patch({
      isOpen: false,
      status: 'idle',
      proposals: null,
      layoutProposals: null,
      styleProposals: null,
      errorMessage: null,
    });
  }

  cancelPending(): void {
    if (this.state.status !== 'loading') return;
    this.abortInFlight();
    this.patch({
      status: this.state.proposals ? 'preview' : 'idle',
      errorMessage: null,
    });
  }

  async previewPresetPair(presetPairId: string): Promise<void> {
    if (!this.state.snapshot) return;
    this.abortInFlight();
    const seq = ++this.requestSeq;
    const snapshot = this.state.snapshot;

    try {
      const rawProposals = await planExplorationProposals(snapshot, {
        kind: 'preset',
        presetPairId,
      });
      if (!this.isRequestStillValid(seq, snapshot)) return;

      const validated = validateAndRepairProposals(snapshot, rawProposals);
      this.patch({
        activePresetPairId: presetPairId,
        referenceLabel: null,
        referenceSwatches: null,
        status: 'preview',
        proposals: validated,
        errorMessage: null,
      });
    } catch (err) {
      if (!this.isRequestStillValid(seq, snapshot)) return;
      this.patch({
        status: 'error',
        errorMessage: (err as Error).message,
      });
    }
  }

  /** 基于拖入参考图或情绪图提取的 swatches，立即生成浅调 + 深调双预览 */
  previewReferenceSwatches(swatches: ReferenceSwatch[], label = '参考图'): void {
    if (!this.state.snapshot) return;
    this.abortInFlight();
    const snapshot = this.state.snapshot;
    try {
      const raw = buildReferenceImageProposals(snapshot, swatches, label);
      const validated = validateAndRepairProposals(snapshot, raw);
      this.patch({
        activeTab: 'color',
        referenceLabel: label,
        referenceSwatches: swatches,
        status: 'preview',
        proposals: validated,
        errorMessage: null,
      });
    } catch (err) {
      this.patch({
        status: 'error',
        errorMessage: (err as Error).message,
      });
    }
  }

  previewLayoutPair(layoutPairId: string): void {
    if (!this.state.snapshot) return;
    const layoutProposals = buildLayoutProposals(layoutPairId);
    this.patch({
      activeLayoutPairId: layoutPairId,
      layoutProposals,
      status: 'preview',
      errorMessage: null,
    });
  }

  previewStylePair(stylePairId: string): void {
    if (!this.state.snapshot) return;
    const snapshot = this.state.snapshot;
    try {
      const rawStyles = buildStyleProposals(snapshot, stylePairId);
      const [safeColorA, safeColorB] = validateAndRepairProposals(snapshot, [
        rawStyles[0].colorProposal,
        rawStyles[1].colorProposal,
      ]);
      const styleProposals: [StyleProposal, StyleProposal] = [
        { ...rawStyles[0], colorProposal: safeColorA },
        { ...rawStyles[1], colorProposal: safeColorB },
      ];
      this.patch({
        activeStylePairId: stylePairId,
        styleProposals,
        status: 'preview',
        errorMessage: null,
      });
    } catch (err) {
      this.patch({
        status: 'error',
        errorMessage: (err as Error).message,
      });
    }
  }

  async generateWithAi(customPrompt?: string): Promise<void> {
    if (!this.state.snapshot) return;
    if (this.state.status === 'loading') return;

    const prompt = (customPrompt ?? this.state.promptText).trim();
    const hasRef = Boolean(this.state.referenceSwatches && this.state.referenceSwatches.length > 0);
    if (!prompt && !hasRef) {
      this.patch({
        status: 'error',
        errorMessage: '请先输入想尝试的氛围描述，或拖入一张参考图',
      });
      return;
    }

    this.abortInFlight();
    const seq = ++this.requestSeq;
    const controller = new AbortController();
    this.activeAbortController = controller;
    const snapshot = this.state.snapshot;

    this.patch({
      promptText: prompt,
      status: 'loading',
      errorMessage: null,
    });

    try {
      const intent = hasRef
        ? {
            kind: 'reference_image' as const,
            swatches: this.state.referenceSwatches!,
            imageLabel: this.state.referenceLabel ?? undefined,
            prompt: prompt || undefined,
          }
        : { kind: 'text' as const, prompt };

      const rawProposals = await planExplorationProposals(
        snapshot,
        intent,
        this.llmClient,
        controller.signal
      );

      if (!this.isRequestStillValid(seq, snapshot)) return;

      const validated = validateAndRepairProposals(snapshot, rawProposals);
      this.patch({
        status: 'preview',
        proposals: validated,
        errorMessage: null,
      });
    } catch (err) {
      if (controller.signal.aborted || !this.isRequestStillValid(seq, snapshot)) {
        return;
      }
      this.patch({
        status: 'error',
        errorMessage: (err as Error).message,
      });
    } finally {
      if (this.activeAbortController === controller) {
        this.activeAbortController = null;
      }
    }
  }

  /** 根据当前激活的探索维度（配色 / 版式 / 风格），原子事务创建 2 个可编辑分支 */
  commitPreview(): CreatedBranchResult | null {
    if (this.state.status !== 'preview' || !this.state.snapshot) {
      return null;
    }

    const tab = this.state.activeTab;
    this.patch({ status: 'applying', errorMessage: null });

    try {
      let created: CreatedBranchResult | null = null;
      if (tab === 'color' && this.state.proposals) {
        created = applyExplorationProposals(this.adapter, this.state.snapshot, this.state.proposals);
      } else if (tab === 'layout' && this.state.layoutProposals) {
        created = applyLayoutProposals(this.adapter, this.state.snapshot, this.state.layoutProposals);
      } else if (tab === 'style' && this.state.styleProposals) {
        created = applyStyleProposals(this.adapter, this.state.snapshot, this.state.styleProposals);
      } else {
        throw new Error('当前维度暂无可创建的预览方案');
      }

      this.patch({
        isOpen: false,
        status: 'idle',
        proposals: null,
        layoutProposals: null,
        styleProposals: null,
        lastCreated: created,
        errorMessage: null,
      });
      return created;
    } catch (err) {
      this.patch({
        status: 'error',
        errorMessage: (err as Error).message,
      });
      return null;
    }
  }

  /** 跨分支混搭：融合不同分支的配色 + 版式 + 风格形态 */
  remixBranches(selection: RemixSelection): CreatedBranchResult {
    const created = applyCrossBranchRemix(this.adapter, selection);
    this.patch({ lastCreated: created, errorMessage: null });
    return created;
  }

  applyBranchToOriginal(branchFrameId: string) {
    return applyBranchToOriginal(this.adapter, branchFrameId);
  }

  continueFromBranch(branchFrameId: string, tab?: PopoverTab): void {
    if (
      'setSelection' in this.adapter &&
      typeof (this.adapter as { setSelection?: unknown }).setSelection === 'function'
    ) {
      (this.adapter as { setSelection: (ids: string[]) => void }).setSelection([branchFrameId]);
    }
    this.onSelectionChanged();
    this.openPopover(tab);
  }

  private abortInFlight(): void {
    this.requestSeq += 1;
    if (this.activeAbortController) {
      this.activeAbortController.abort();
      this.activeAbortController = null;
    }
  }

  private isRequestStillValid(seq: number, snapshot: PaletteSnapshot): boolean {
    if (seq !== this.requestSeq) return false;
    if (!this.state.isOpen) return false;
    if (this.adapter.getDocumentId() !== snapshot.docId) return false;
    const selectedIds = this.adapter.getSelectedIds();
    if (selectedIds.length !== 1 || selectedIds[0] !== snapshot.frameId) return false;
    if (this.adapter.getFrameRevision(snapshot.frameId) !== snapshot.frameRevision) {
      this.onSelectionChanged();
      return false;
    }
    return true;
  }

  private patch(partial: Partial<ExplorationState>): void {
    this.state = { ...this.state, ...partial };
    for (const listener of this.listeners) {
      listener(this.state);
    }
  }
}
