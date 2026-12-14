import { Lock, Plus } from "lucide-react";
import { useState } from "react";
import type { DraftProps } from "./draftProps.ts";

export function BriefFields({ draft, setDraft }: DraftProps) {
  const [newIdea, setNewIdea] = useState("");
  return (
    <>
      <div>
        <label className="mb-1.5 block text-xs font-semibold text-ink-2">
          项目 / 活动标题
        </label>
        <input
          value={draft.title || ""}
          onChange={(e) => {
            const nextTitle = e.target.value;
            const syncedLocked =
              draft.lockedFacts && draft.lockedFacts.title === (draft.title || "")
                ? { ...draft.lockedFacts, title: nextTitle }
                : draft.lockedFacts;
            const lockedCount = syncedLocked
              ? Object.values(syncedLocked).filter((v) => v?.trim()).length
              : draft.lockedCount;
            setDraft({
              ...draft,
              title: nextTitle,
              lockedFacts: syncedLocked,
              lockedCount,
            });
          }}
          className="w-full rounded-xl border border-line bg-well px-3 py-2 text-sm text-white focus:border-accent-bright focus:outline-none"
        />
      </div>
      <div>
        <label className="mb-1.5 block text-xs font-semibold text-ink-2">需求描述</label>
        <textarea
          rows={4}
          value={draft.text || ""}
          onChange={(e) => setDraft({ ...draft, text: e.target.value })}
          className="w-full resize-y rounded-xl border border-line bg-well px-3 py-2 text-sm text-white focus:border-accent-bright focus:outline-none"
        />
      </div>
      <div>
        <div className="mb-1.5 flex items-center justify-between">
          <label className="flex items-center gap-1.5 text-xs font-semibold text-ink-2">
            <Lock className="h-3 w-3 text-accent-bright" />
            已锁定事实（AI 探索时必须原样保留，留空表示不锁定）
          </label>
          {Object.values(draft.lockedFacts || {}).some((v) => v?.trim()) && (
            <button
              type="button"
              onClick={() =>
                setDraft({
                  ...draft,
                  lockedFacts: { title: "", sub: "", badge: "", cta: "" },
                  lockedCount: 0,
                })
              }
              className="rounded-md px-1.5 py-0.5 text-[11px] text-muted transition hover:bg-surface-2 hover:text-rose-400"
            >
              一键清空
            </button>
          )}
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <input
            value={draft.lockedFacts?.title || ""}
            onChange={(e) => {
              const lockedFacts = { ...(draft.lockedFacts || {}), title: e.target.value };
              const lockedCount = Object.values(lockedFacts).filter((v) =>
                v?.trim(),
              ).length;
              setDraft({ ...draft, lockedFacts, lockedCount });
            }}
            placeholder="锁定活动标题（如：月球漫游）"
            className="rounded-lg border border-line bg-well px-2.5 py-1.5 text-xs text-white focus:border-accent-bright focus:outline-none"
          />
          <input
            value={draft.lockedFacts?.sub || ""}
            onChange={(e) => {
              const lockedFacts = { ...(draft.lockedFacts || {}), sub: e.target.value };
              const lockedCount = Object.values(lockedFacts).filter((v) =>
                v?.trim(),
              ).length;
              setDraft({ ...draft, lockedFacts, lockedCount });
            }}
            placeholder="锁定时间地点"
            className="rounded-lg border border-line bg-well px-2.5 py-1.5 text-xs text-white focus:border-accent-bright focus:outline-none"
          />
          <input
            value={draft.lockedFacts?.badge || ""}
            onChange={(e) => {
              const lockedFacts = { ...(draft.lockedFacts || {}), badge: e.target.value };
              const lockedCount = Object.values(lockedFacts).filter((v) =>
                v?.trim(),
              ).length;
              setDraft({ ...draft, lockedFacts, lockedCount });
            }}
            placeholder="锁定期号 / 角标（如：NO. 07）"
            className="rounded-lg border border-line bg-well px-2.5 py-1.5 text-xs text-white focus:border-accent-bright focus:outline-none"
          />
          <input
            value={draft.lockedFacts?.cta || ""}
            onChange={(e) => {
              const lockedFacts = { ...(draft.lockedFacts || {}), cta: e.target.value };
              const lockedCount = Object.values(lockedFacts).filter((v) =>
                v?.trim(),
              ).length;
              setDraft({ ...draft, lockedFacts, lockedCount });
            }}
            placeholder="锁定按钮文案（如：立即报名）"
            className="rounded-lg border border-line bg-well px-2.5 py-1.5 text-xs text-white focus:border-accent-bright focus:outline-none"
          />
        </div>
      </div>
      <div>
        <label className="mb-1.5 block text-xs font-semibold text-ink-2">
          创意切入点（点选切换，可新增）
        </label>
        <div className="flex flex-wrap gap-1.5">
          {(draft.ideas || []).map((idea) => (
            <button
              key={idea}
              type="button"
              onClick={() =>
                setDraft({ ...draft, idea: draft.idea === idea ? "" : idea })
              }
              className={`rounded-full border px-2.5 py-1 text-xs transition ${
                draft.idea === idea
                  ? "border-accent-bright bg-accent/25 text-white"
                  : "border-line-strong bg-well text-ink-2 hover:border-accent-bright"
              }`}
            >
              {idea}
            </button>
          ))}
        </div>
        <div className="mt-2 flex gap-2">
          <input
            value={newIdea}
            onChange={(e) => setNewIdea(e.target.value)}
            placeholder="新增创意切入点，如：胶片颗粒"
            className="flex-1 rounded-lg border border-line bg-well px-3 py-1.5 text-xs text-white focus:border-accent-bright focus:outline-none"
          />
          <button
            type="button"
            onClick={() => {
              const clean = newIdea.trim();
              if (!clean) return;
              setDraft({
                ...draft,
                ideas: [...new Set([...(draft.ideas || []), clean])],
                idea: clean,
              });
              setNewIdea("");
            }}
            className="inline-flex items-center gap-1 rounded-lg border border-line-strong bg-surface-2 px-3 py-1.5 text-xs text-ink-2 hover:text-white"
          >
            <Plus className="h-3.5 w-3.5" />
            添加
          </button>
        </div>
      </div>
    </>
  );
}
