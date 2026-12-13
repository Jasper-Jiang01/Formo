<script setup lang="ts">
/**
 * 局部探索浮层：
 * - 展示目标画框名与诚实边界提示（图片/渐变保持原样）
 * - 支持内置设计师预设（零配置可用）与中文 AI 意图生成
 * - 写入画布前以双色板预览，支持取消与重试
 */
import { computed } from 'vue';
import type { ExplorationState } from '../store.ts';
import { PRESET_PAIRS } from '../presets.ts';
import { pickPreviewSwatches } from '../applier.ts';

const props = defineProps<{
  state: Readonly<ExplorationState>;
}>();

const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'update:prompt', value: string): void;
  (e: 'select-preset', presetPairId: string): void;
  (e: 'generate-ai'): void;
  (e: 'cancel'): void;
  (e: 'commit'): void;
  (e: 'open-model-settings'): void;
}>();

const warningText = computed(() => {
  const w = props.state.snapshot?.warnings;
  if (!w) return '';
  const items: string[] = [];
  if (w.hasImage) items.push('照片');
  if (w.hasGradient) items.push('渐变');
  if (w.hasShadow) items.push('阴影');
  if (w.hasMixedTextStyle) items.push('局部富文本');
  return items.length > 0 ? `${items.join('、')}将保持原样` : '';
});

function getSwatches(index: 0 | 1): string[] {
  const snap = props.state.snapshot;
  const proposal = props.state.proposals?.[index];
  if (!snap || !proposal) return [];
  return pickPreviewSwatches(snap, proposal.tokenMap);
}
</script>

<template>
  <section
    v-if="state.isOpen"
    class="exp-popover"
    role="dialog"
    aria-label="探索配色方向"
  >
    <header class="exp-popover__header">
      <div>
        <div class="exp-popover__title">
          探索方向 · {{ state.snapshot?.frameName ?? '当前画框' }}
        </div>
        <div v-if="warningText" class="exp-popover__hint">
          {{ warningText }}
        </div>
      </div>
      <button
        type="button"
        class="exp-icon-btn"
        aria-label="关闭探索面板"
        @click="emit('close')"
      >
        ×
      </button>
    </header>

    <!-- 快捷预设：离线或未配模型时也能立刻体验 -->
    <div class="exp-presets" role="group" aria-label="内置配色预设">
      <button
        v-for="pair in PRESET_PAIRS"
        :key="pair.id"
        type="button"
        class="exp-chip"
        :class="{ 'is-active': state.activePresetPairId === pair.id && state.proposals?.[0].source === 'preset' }"
        :disabled="state.status === 'loading'"
        @click="emit('select-preset', pair.id)"
      >
        {{ pair.label }}
      </button>
    </div>

    <!-- 中文意图输入 -->
    <form class="exp-prompt-row" @submit.prevent="emit('generate-ai')">
      <input
        class="exp-input"
        type="text"
        :value="state.promptText"
        :disabled="state.status === 'loading'"
        placeholder="描述氛围，如：一版浅色花园，一版夜晚音乐节"
        @input="emit('update:prompt', ($event.target as HTMLInputElement).value)"
      />
      <button
        v-if="state.status === 'loading'"
        type="button"
        class="exp-btn-secondary"
        @click="emit('cancel')"
      >
        取消
      </button>
      <button
        v-else
        type="submit"
        class="exp-btn-secondary"
        :disabled="!state.hasAiModel"
      >
        AI 生成
      </button>
    </form>

    <div v-if="!state.hasAiModel" class="exp-notice">
      尚未配置 AI 模型，当前可直接使用内置预设。
      <button type="button" class="exp-link" @click="emit('open-model-settings')">
        去配置模型
      </button>
    </div>

    <div v-if="state.errorMessage" class="exp-error" role="alert">
      {{ state.errorMessage }}
    </div>

    <!-- 写入前双色板预览 -->
    <div v-if="state.proposals" class="exp-preview-grid">
      <div
        v-for="(proposal, idx) in state.proposals"
        :key="idx"
        class="exp-card"
      >
        <div class="exp-card__head">
          <span class="exp-card__name">{{ proposal.directionName }}</span>
          <span class="exp-card__badge">
            {{ proposal.source === 'ai' ? 'AI' : '预设' }}
          </span>
        </div>
        <div class="exp-swatches">
          <span
            v-for="hex in getSwatches(idx as 0 | 1)"
            :key="hex"
            class="exp-swatch"
            :style="{ backgroundColor: hex }"
            :title="hex"
          />
        </div>
        <p v-if="proposal.rationale" class="exp-card__desc">
          {{ proposal.rationale }}
        </p>
      </div>
    </div>

    <footer class="exp-popover__footer">
      <span class="exp-meta">
        将在原稿旁创建 2 个可编辑副本（原稿不改）
      </span>
      <button
        type="button"
        class="exp-btn-primary"
        :disabled="!state.proposals || state.status === 'loading' || state.status === 'applying'"
        @click="emit('commit')"
      >
        {{ state.status === 'applying' ? '创建中…' : '创建两个分支' }}
      </button>
    </footer>
  </section>
</template>

<style scoped>
.exp-popover {
  width: min(360px, calc(100vw - 32px));
  padding: 14px;
  border-radius: 12px;
  border: 1px solid var(--border-color, rgba(128, 128, 128, 0.22));
  background: var(--surface-elevated, #ffffff);
  color: var(--text-primary, #111827);
  box-shadow: 0 14px 36px rgba(0, 0, 0, 0.16);
  display: flex;
  flex-direction: column;
  gap: 10px;
  font-size: 12px;
}

.exp-popover__header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 8px;
}

.exp-popover__title {
  font-weight: 600;
  font-size: 13px;
}

.exp-popover__hint {
  margin-top: 2px;
  font-size: 11px;
  color: var(--text-secondary, #6b7280);
}

.exp-icon-btn {
  border: none;
  background: transparent;
  color: var(--text-secondary, #6b7280);
  font-size: 18px;
  line-height: 1;
  cursor: pointer;
}

.exp-presets {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.exp-chip {
  height: 26px;
  padding: 0 10px;
  border-radius: 6px;
  border: 1px solid var(--border-color, rgba(128, 128, 128, 0.24));
  background: transparent;
  color: inherit;
  font-size: 12px;
  cursor: pointer;
}

.exp-chip.is-active {
  border-color: var(--accent-color, #2563eb);
  background: rgba(37, 99, 235, 0.1);
  font-weight: 500;
}

.exp-prompt-row {
  display: flex;
  gap: 6px;
}

.exp-input {
  flex: 1;
  min-width: 0;
  height: 32px;
  padding: 0 10px;
  border-radius: 7px;
  border: 1px solid var(--border-color, rgba(128, 128, 128, 0.28));
  background: var(--input-bg, transparent);
  color: inherit;
  font-size: 12px;
}

.exp-btn-secondary {
  height: 32px;
  padding: 0 10px;
  border-radius: 7px;
  border: 1px solid var(--border-color, rgba(128, 128, 128, 0.28));
  background: transparent;
  color: inherit;
  font-size: 12px;
  cursor: pointer;
  white-space: nowrap;
}

.exp-btn-secondary:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.exp-notice {
  font-size: 11px;
  color: var(--text-secondary, #6b7280);
}

.exp-link {
  border: none;
  background: none;
  padding: 0;
  color: var(--accent-color, #2563eb);
  cursor: pointer;
  text-decoration: underline;
  font-size: 11px;
}

.exp-error {
  padding: 8px 10px;
  border-radius: 7px;
  background: rgba(220, 38, 38, 0.1);
  color: #b91c1c;
  font-size: 12px;
}

.exp-preview-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}

.exp-card {
  padding: 9px;
  border-radius: 8px;
  border: 1px solid var(--border-color, rgba(128, 128, 128, 0.2));
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.exp-card__head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 4px;
}

.exp-card__name {
  font-weight: 600;
  font-size: 12px;
}

.exp-card__badge {
  font-size: 10px;
  padding: 1px 5px;
  border-radius: 4px;
  background: rgba(128, 128, 128, 0.14);
}

.exp-swatches {
  display: flex;
  gap: 4px;
}

.exp-swatch {
  width: 22px;
  height: 22px;
  border-radius: 5px;
  border: 1px solid rgba(128, 128, 128, 0.24);
}

.exp-card__desc {
  margin: 0;
  font-size: 11px;
  line-height: 1.4;
  color: var(--text-secondary, #6b7280);
}

.exp-popover__footer {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  padding-top: 4px;
}

.exp-meta {
  font-size: 11px;
  color: var(--text-secondary, #6b7280);
}

.exp-btn-primary {
  height: 32px;
  padding: 0 14px;
  border-radius: 7px;
  border: none;
  background: var(--accent-color, #2563eb);
  color: #ffffff;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
}

.exp-btn-primary:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
</style>
