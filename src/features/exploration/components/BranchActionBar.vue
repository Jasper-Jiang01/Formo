<script setup lang="ts">
/**
 * 副本顶部轻量操作条（补全「发散 → 局部采纳」闭环）：
 * 展示方向名、4 枚改动摘要色卡，以及「应用回原稿」「从此版继续」两个核心动作。
 */
import type { BranchMeta } from '../types.ts';

defineProps<{
  frameId: string;
  meta: BranchMeta;
}>();

defineEmits<{
  (e: 'apply-to-original', frameId: string): void;
  (e: 'continue-from-branch', frameId: string): void;
}>();
</script>

<template>
  <div class="branch-bar" role="toolbar" :aria-label="`${meta.directionName} 分支操作`">
    <span class="branch-bar__name">{{ meta.directionName }}</span>

    <span class="branch-bar__swatches" aria-label="核心色板摘要">
      <span
        v-for="hex in meta.previewSwatches"
        :key="hex"
        class="branch-bar__dot"
        :style="{ backgroundColor: hex }"
        :title="hex"
      />
    </span>

    <div class="branch-bar__actions">
      <button
        type="button"
        class="branch-bar__btn branch-bar__btn--primary"
        @click="$emit('apply-to-original', frameId)"
      >
        应用配色回原稿
      </button>
      <button
        type="button"
        class="branch-bar__btn"
        @click="$emit('continue-from-branch', frameId)"
      >
        从此版继续
      </button>
    </div>
  </div>
</template>

<style scoped>
.branch-bar {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  height: 30px;
  padding: 0 8px 0 10px;
  border-radius: 8px;
  border: 1px solid var(--border-color, rgba(128, 128, 128, 0.22));
  background: var(--surface-elevated, rgba(255, 255, 255, 0.94));
  color: var(--text-primary, #111827);
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.1);
  font-size: 12px;
  white-space: nowrap;
}

.branch-bar__name {
  font-weight: 600;
}

.branch-bar__swatches {
  display: inline-flex;
  align-items: center;
  gap: 3px;
}

.branch-bar__dot {
  width: 11px;
  height: 11px;
  border-radius: 50%;
  border: 1px solid rgba(128, 128, 128, 0.28);
}

.branch-bar__actions {
  display: inline-flex;
  gap: 4px;
  margin-left: 2px;
}

.branch-bar__btn {
  height: 22px;
  padding: 0 7px;
  border-radius: 5px;
  border: 1px solid var(--border-color, rgba(128, 128, 128, 0.25));
  background: transparent;
  color: inherit;
  font-size: 11px;
  cursor: pointer;
}

.branch-bar__btn--primary {
  border-color: transparent;
  background: rgba(37, 99, 235, 0.12);
  color: var(--accent-color, #1d4ed8);
  font-weight: 500;
}
</style>
