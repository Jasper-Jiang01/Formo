<script setup lang="ts">
/**
 * 画布轻量触发按钮：单选合格顶层 Frame 时挂载在画框上方
 */
defineProps<{
  visible: boolean;
  frameName: string;
  isOpen: boolean;
}>();

defineEmits<{
  (e: 'toggle'): void;
}>();
</script>

<template>
  <button
    v-if="visible"
    type="button"
    class="exp-trigger"
    :aria-expanded="isOpen"
    :title="`围绕「${frameName}」探索两种配色分支`"
    @click="$emit('toggle')"
  >
    <span class="exp-trigger__dot" aria-hidden="true" />
    <span>探索方向</span>
  </button>
</template>

<style scoped>
.exp-trigger {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  padding: 0 11px;
  border-radius: 999px;
  border: 1px solid var(--border-color, rgba(128, 128, 128, 0.24));
  background: var(--surface-elevated, #ffffff);
  color: var(--text-primary, #111827);
  font-size: 12px;
  font-weight: 500;
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.12);
  cursor: pointer;
  transition: transform 0.12s ease, box-shadow 0.12s ease;
}

.exp-trigger:hover {
  transform: translateY(-1px);
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.16);
}

.exp-trigger:focus-visible {
  outline: 2px solid var(--accent-color, #2563eb);
  outline-offset: 2px;
}

.exp-trigger__dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: linear-gradient(135deg, #2563eb, #ec4899);
}
</style>
