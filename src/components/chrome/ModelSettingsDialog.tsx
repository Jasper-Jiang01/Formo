import * as Dialog from "@radix-ui/react-dialog";
import { CheckCircle2, Cpu, Eye, EyeOff, Loader2, PlugZap, X, XCircle } from "lucide-react";
import { useEffect, useState } from "react";
import {
  AI_PRESETS,
  isLocalBaseUrl,
  testAiConnection,
  type AiConfig,
  type AiPreset,
} from "@core/aiClient.ts";
import { useCanvasStore } from "@/store/canvasStore.ts";

export function ModelSettingsDialog() {
  const settingsOpen = useCanvasStore((s) => s.settingsOpen);
  const setSettingsOpen = useCanvasStore((s) => s.setSettingsOpen);
  const aiConfig = useCanvasStore((s) => s.aiConfig);
  const updateAiConfig = useCanvasStore((s) => s.updateAiConfig);

  const [draft, setDraft] = useState<AiConfig>(aiConfig);
  const [showKey, setShowKey] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);

  useEffect(() => {
    if (settingsOpen) {
      setShowKey(false);
      setDraft(aiConfig);
      setTestResult(null);
    }
  }, [settingsOpen, aiConfig]);

  const applyPreset = (preset: AiPreset) => {
    setDraft((d) => ({
      ...d,
      apiKey: d.baseUrl === preset.baseUrl ? d.apiKey : "",
      provider: preset.id,
      baseUrl: preset.baseUrl,
      model: preset.defaultModel,
      imageModel: preset.defaultImageModel,
    }));
    setTestResult(null);
  };

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    const res = await testAiConnection(draft);
    setTesting(false);
    setTestResult({ ok: res.ok, message: res.message });
  };

  const handleSave = () => {
    updateAiConfig(draft);
    setSettingsOpen(false);
  };

  const currentPreset = AI_PRESETS.find((p) => p.id === draft.provider) || AI_PRESETS[0]!;

  return (
    <Dialog.Root open={settingsOpen} onOpenChange={setSettingsOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/65 backdrop-blur-sm" />
        <Dialog.Content className="altera-glass fixed top-1/2 left-1/2 z-50 max-h-[88vh] w-[min(600px,94vw)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-[22px] border border-line p-6 text-ink shadow-[0_24px_64px_rgba(0,0,0,0.65)] focus:outline-none">
          {/* Header */}
          <div className="mb-5 flex items-center justify-between border-b border-line pb-4">
            <div className="flex items-center gap-2.5">
              <span className="grid h-7 w-7 place-items-center rounded-xl bg-fill-selected text-ink">
                <Cpu className="h-4 w-4" />
              </span>
              <div>
                <Dialog.Title className="text-base font-semibold text-ink">
                  BYOK 模型与视觉拆解配置
                </Dialog.Title>
                <Dialog.Description className="text-[11.5px] text-muted">
                  启用后会将所选参考图和需求发往配置的服务。切换地址会清空密钥。
                </Dialog.Description>
              </div>
            </div>
            <Dialog.Close asChild>
              <button
                aria-label="关闭"
                className="grid h-8 w-8 place-items-center rounded-lg text-muted transition hover:bg-surface-2 hover:text-ink"
              >
                <X className="h-4 w-4" />
              </button>
            </Dialog.Close>
          </div>

          <div className="space-y-4 text-sm">
            {/* Master Enable Toggle */}
            <div className="flex items-center justify-between rounded-xl border border-line bg-well px-3.5 py-2.5">
              <div>
                <div className="text-xs font-semibold text-ink">启用真实多模态 / 创意模型增强</div>
                <div className="text-[11px] text-muted">
                  开启后，「AI 拆解」与「结合灵感生成」将优先调用你配置的视觉与对话模型
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={draft.enabled}
                onClick={() => setDraft({ ...draft, enabled: !draft.enabled })}
                className={`relative h-6 w-11 shrink-0 rounded-full transition ${
                  draft.enabled ? "bg-brand" : "bg-line-strong"
                }`}
              >
                <span
                  className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${
                    draft.enabled ? "translate-x-5" : "translate-x-0"
                  }`}
                />
              </button>
            </div>

            {/* Provider Presets */}
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-ink-2">
                快速选择兼容服务商（OpenAI 协议）
              </label>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {AI_PRESETS.map((preset) => {
                  const active = draft.provider === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => applyPreset(preset)}
                      className={`rounded-xl border px-2.5 py-2 text-left transition ${
                        active
                          ? "border-accent-bright bg-fill-selected text-ink"
                          : "border-line bg-well text-ink-2 hover:border-line-strong"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="truncate text-xs font-semibold">{preset.label}</span>
                      </div>
                      <span className="mt-1 inline-block rounded bg-surface-2 px-1.5 py-0.5 text-[10px] text-muted">
                        {preset.badge}
                      </span>
                    </button>
                  );
                })}
              </div>
              <p className="mt-1.5 text-[11px] text-muted">{currentPreset.hint}</p>
            </div>

            {/* Base URL */}
            <div>
              <label className="mb-1 block text-xs font-semibold text-ink-2">
                接口地址（Base URL）
              </label>
              <input
                value={draft.baseUrl}
                onChange={(e) => {
                  setTestResult(null);
                  setDraft({ ...draft, baseUrl: e.target.value, apiKey: "" });
                }}
                placeholder="https://api.siliconflow.cn/v1"
                className="w-full rounded-xl border border-line bg-well px-3 py-2 font-mono text-xs text-ink focus:border-accent-bright focus:outline-none"
              />
            </div>

            {/* API Key */}
            <div>
              <div className="mb-1 flex items-center justify-between">
                <label className="text-xs font-semibold text-ink-2">
                  API Key（本地 Ollama 可留空）
                </label>
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-muted">
                  <input
                    type="checkbox"
                    checked={draft.rememberKey}
                    onChange={(e) => setDraft({ ...draft, rememberKey: e.target.checked })}
                    className="rounded border-line-strong"
                  />
                  记住在本机浏览器（取消则仅本次会话有效）
                </label>
              </div>
              <div className="relative">
                <input
                  type={showKey ? "text" : "password"}
                  value={draft.apiKey}
                  onChange={(e) => setDraft({ ...draft, apiKey: e.target.value })}
                  placeholder="sk-..."
                  autoComplete="off"
                  className="w-full rounded-xl border border-line bg-well py-2 pr-10 pl-3 font-mono text-xs text-ink focus:border-accent-bright focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowKey((s) => !s)}
                  aria-label="切换密钥可见性"
                  className="absolute top-1/2 right-2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-lg text-muted hover:text-ink"
                >
                  {showKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                </button>
              </div>
              {draft.enabled && !isLocalBaseUrl(draft.baseUrl) && !draft.apiKey.trim() && (
                <p className="mt-1.5 text-[11px] text-amber-400">
                  当前为云端接口且尚未填写 API Key（若未在本地 .env.local
                  配置对应环境变量，调用时会报错；零成本体验可切换为本地 Ollama）
                </p>
              )}
            </div>

            {/* Models */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-ink-2">
                  视觉拆解 / 创意模型（VLM / LLM）
                </label>
                <input
                  value={draft.model}
                  onChange={(e) => setDraft({ ...draft, model: e.target.value })}
                  placeholder="Qwen/Qwen2.5-VL-72B-Instruct"
                  className="w-full rounded-xl border border-line bg-well px-3 py-2 font-mono text-xs text-ink focus:border-accent-bright focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-ink-2">
                  生图模型（可选 · /images/generations）
                </label>
                <input
                  value={draft.imageModel}
                  onChange={(e) => setDraft({ ...draft, imageModel: e.target.value })}
                  placeholder="留空则使用参考图排版合成"
                  className="w-full rounded-xl border border-line bg-well px-3 py-2 font-mono text-xs text-ink focus:border-accent-bright focus:outline-none"
                />
              </div>
            </div>

            {/* Test Connection Result */}
            {testResult && (
              <div
                className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-medium ${
                  testResult.ok
                    ? "border-emerald-500/35 bg-emerald-500/12 text-emerald-400"
                    : "border-rose-500/35 bg-rose-500/12 text-rose-400"
                }`}
              >
                {testResult.ok ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                ) : (
                  <XCircle className="h-4 w-4 shrink-0" />
                )}
                <span className="break-all">{testResult.message}</span>
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="mt-6 flex items-center justify-between gap-2 border-t border-line pt-4">
            <button
              type="button"
              onClick={() => void handleTest()}
              disabled={testing}
              className="inline-flex items-center gap-1.5 rounded-xl border border-line-strong bg-surface-2 px-3.5 py-2 text-xs font-semibold text-ink-2 transition hover:border-accent-bright/60 hover:text-ink disabled:opacity-50"
            >
              {testing ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <PlugZap className="h-3.5 w-3.5" />
              )}
              {testing ? "正在测试…" : "测试连接"}
            </button>

            <div className="flex items-center gap-2">
              <Dialog.Close asChild>
                <button
                  type="button"
                  className="rounded-xl border border-line-strong bg-surface-2 px-4 py-2 text-xs font-semibold text-ink-2 transition hover:text-ink"
                >
                  取消
                </button>
              </Dialog.Close>
              <button
                type="button"
                onClick={handleSave}
                className="rounded-xl bg-primary px-5 py-2 text-xs font-semibold text-primary-foreground transition hover:opacity-90"
              >
                保存配置
              </button>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
