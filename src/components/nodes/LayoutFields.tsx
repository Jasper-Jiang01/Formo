import type { DraftProps } from "./draftProps.ts";

const LAYOUT_OPTIONS = ["大图沉浸", "票面分区", "杂志分栏", "模块网格"];
const RATIO_OPTIONS = ["3:4", "1:1", "16:9", "9:16", "4:5"];

export function LayoutFields({ draft, setDraft }: DraftProps) {
  return (
    <>
      <div>
        <label className="mb-1.5 block text-xs font-semibold text-ink-2">
          构图骨架（可多选，分给不同方向）
        </label>
        <div className="grid grid-cols-2 gap-2">
          {LAYOUT_OPTIONS.map((opt) => {
            const active = (draft.layouts || []).includes(opt);
            return (
              <button
                key={opt}
                type="button"
                onClick={() => {
                  const cur = draft.layouts || [];
                  const next = active
                    ? cur.length > 1
                      ? cur.filter((x) => x !== opt)
                      : cur
                    : [...cur, opt];
                  setDraft({ ...draft, layouts: next });
                }}
                className={`rounded-xl border px-3 py-2.5 text-left text-xs font-semibold transition ${
                  active
                    ? "border-accent-bright bg-accent/20 text-white"
                    : "border-line bg-well text-muted hover:text-white"
                }`}
              >
                {active ? "✓ " : ""}
                {opt}
              </button>
            );
          })}
        </div>
      </div>
      <div>
        <label className="mb-1.5 block text-xs font-semibold text-ink-2">画幅比例</label>
        <div className="grid grid-cols-5 gap-2">
          {RATIO_OPTIONS.map((r) => (
            <button
              key={r}
              type="button"
              onClick={() =>
                setDraft({
                  ...draft,
                  ratio: r,
                  ...(draft.kind === "generate" && draft.mode === "visual"
                    ? { frameMode: draft.frameMode === "extend" ? "extend" : "crop" }
                    : {}),
                })
              }
              className={`rounded-lg border py-2 text-xs font-semibold transition ${
                draft.ratio === r
                  ? "border-accent-bright bg-accent/25 text-white"
                  : "border-line bg-well text-muted hover:text-white"
              }`}
            >
              {r}
            </button>
          ))}
        </div>
      </div>
    </>
  );
}

export function GenerateFields({ draft, setDraft }: DraftProps) {
  const setDirectionCount = (directionCount: number) => setDraft({ ...draft, directionCount });
  return (
    <>
      <div>
        <label className="mb-1.5 block text-xs font-semibold text-ink-2">
          探索方向数量
        </label>
        <div className="grid grid-cols-4 gap-2">
          {[1, 2, 3, 4].map((cnt) => (
            <button
              key={cnt}
              type="button"
              onClick={() => setDirectionCount(cnt)}
              className={`rounded-lg border py-2 text-xs font-semibold transition ${
                (draft.directionCount || draft.directions?.length || 3) === cnt
                  ? "border-accent-bright bg-accent/25 text-white"
                  : "border-line bg-well text-muted hover:text-white"
              }`}
            >
              {cnt} 个方向
            </button>
          ))}
        </div>
      </div>
      <div>
        <label className="mb-1.5 block text-xs font-semibold text-ink-2">
          画幅比例（内置于探索）
        </label>
        <div className="grid grid-cols-5 gap-2">
          {RATIO_OPTIONS.map((r) => (
            <button
              key={r}
              type="button"
              onClick={() =>
                setDraft({
                  ...draft,
                  ratio: r,
                  ...(draft.kind === "generate" && draft.mode === "visual"
                    ? { frameMode: draft.frameMode === "extend" ? "extend" : "crop" }
                    : {}),
                })
              }
              className={`rounded-lg border py-2 text-xs font-semibold transition ${
                (draft.ratio || "3:4") === r
                  ? "border-accent-bright bg-accent/25 text-white"
                  : "border-line bg-well text-muted hover:text-white"
              }`}
            >
              {r}
            </button>
          ))}
        </div>
      </div>
      <div>
        <label className="mb-1.5 block text-xs font-semibold text-ink-2">
          构图骨架锁定（可多选，分给不同方向）
        </label>
        <div className="grid grid-cols-2 gap-2">
          {LAYOUT_OPTIONS.map((opt) => {
            const cur = draft.layouts || ["大图沉浸", "票面分区", "杂志分栏"];
            const active = cur.includes(opt);
            return (
              <button
                key={opt}
                type="button"
                onClick={() => {
                  const next = active
                    ? cur.length > 1
                      ? cur.filter((x) => x !== opt)
                      : cur
                    : [...cur, opt];
                  setDraft({ ...draft, layouts: next });
                }}
                className={`rounded-xl border px-3 py-2 text-left text-xs font-semibold transition ${
                  active
                    ? "border-accent-bright bg-accent/20 text-white"
                    : "border-line bg-well text-muted hover:text-white"
                }`}
              >
                {active ? "✓ " : ""}
                {opt}
              </button>
            );
          })}
        </div>
      </div>
      <div>
        <label className="mb-1.5 block text-xs font-semibold text-ink-2">
          本次额外要求或禁忌
        </label>
        <textarea
          rows={3}
          value={draft.note || ""}
          onChange={(e) => setDraft({ ...draft, note: e.target.value })}
          placeholder="例：突出月夜沉浸感，不要加过多小字…"
          className="w-full resize-y rounded-xl border border-line bg-well px-3 py-2 text-sm text-white focus:border-accent-bright focus:outline-none"
        />
      </div>
    </>
  );
}
