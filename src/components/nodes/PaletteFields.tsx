import { Lock, Plus } from "lucide-react";
import type { DraftProps } from "./draftProps.ts";

const PRESET_PALETTES: { name: string; colors: string[] }[] = [
  { name: "月夜紫", colors: ["#0D1229", "#24306B", "#6247EF", "#A594FF", "#EEF0FF"] },
  { name: "落日橙", colors: ["#211B19", "#6E2E1D", "#FF7749", "#FFB685", "#FFF1DA"] },
  { name: "松林绿", colors: ["#0D1F1C", "#1B433B", "#14B8A6", "#6EE7D8", "#E6FAF6"] },
];

export function PaletteFields({ draft, setDraft }: DraftProps) {
  return (
    <>
      <div>
        <label className="mb-1.5 block text-xs font-semibold text-ink-2">色板名称</label>
        <input
          value={draft.name || ""}
          onChange={(e) => setDraft({ ...draft, name: e.target.value })}
          className="w-full rounded-xl border border-line bg-well px-3 py-2 text-sm text-white focus:border-accent-bright focus:outline-none"
        />
      </div>
      <div>
        <label className="mb-1.5 block text-xs font-semibold text-ink-2">
          快速切换内置色集
        </label>
        <div className="grid grid-cols-3 gap-2">
          {PRESET_PALETTES.map((p) => (
            <button
              key={p.name}
              type="button"
              onClick={() =>
                setDraft({
                  ...draft,
                  name: p.name,
                  colors: [...p.colors],
                  lockColor: p.colors[2],
                })
              }
              className="rounded-xl border border-line bg-well p-2 text-left transition hover:border-accent-bright"
            >
              <div className="mb-1.5 flex h-5 overflow-hidden rounded">
                {p.colors.map((c) => (
                  <span key={c} className="flex-1" style={{ background: c }} />
                ))}
              </div>
              <span className="text-xs font-medium text-ink-2">{p.name}</span>
            </button>
          ))}
        </div>
      </div>
      <div>
        <label className="mb-1.5 block text-xs font-semibold text-ink-2">
          手动调色与锁定主色
        </label>
        <div className="flex flex-wrap items-center gap-2">
          {(draft.colors || []).map((c, idx) => (
            <div
              key={idx}
              className="flex flex-col items-center gap-1 rounded-xl border border-line bg-well p-1.5"
            >
              <input
                type="color"
                value={c}
                onChange={(e) => {
                  const next = [...(draft.colors || [])];
                  const old = next[idx];
                  next[idx] = e.target.value;
                  setDraft({
                    ...draft,
                    colors: next,
                    lockColor: draft.lockColor === old ? e.target.value : draft.lockColor,
                  });
                }}
                className="h-9 w-12 cursor-pointer rounded border-0 bg-transparent p-0"
              />
              <button
                type="button"
                onClick={() =>
                  setDraft({
                    ...draft,
                    lockColor: draft.lockColor === c ? "" : c,
                  })
                }
                className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] ${
                  draft.lockColor === c
                    ? "bg-accent/30 text-white"
                    : "text-muted hover:text-white"
                }`}
              >
                <Lock className="h-2.5 w-2.5" />
                {draft.lockColor === c ? "主色" : "锁定"}
              </button>
            </div>
          ))}
          {(draft.colors?.length ?? 0) < 8 && (
            <button
              type="button"
              onClick={() =>
                setDraft({ ...draft, colors: [...(draft.colors || []), "#8b74ff"] })
              }
              className="grid h-16 w-12 place-items-center rounded-xl border border-dashed border-line-strong text-muted hover:border-accent-bright hover:text-white"
              title="新增色块"
            >
              <Plus className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>
    </>
  );
}
