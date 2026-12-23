import {
  ArrowDown,
  ArrowLeftRight,
  Check,
  CircleAlert,
  Layers,
  LoaderCircle,
  RotateCcw,
  X,
} from "lucide-react";
import { Tooltip } from "@/components/ui/Tooltip.tsx";
import type { useCreativeTask } from "./useCreativeTask.ts";

type Flow = ReturnType<typeof useCreativeTask>;
type Task = NonNullable<Flow["task"]>;

export function AssistantInputChip({
  input,
  setMain,
  onRemove,
}: {
  input: Flow["inputs"][number];
  setMain: Flow["setMain"];
  onRemove: () => void;
}) {
  const main = !input.autoRole && input.role === "主图";
  const action = main ? "仅作风格参考" : "设为主图";
  return (
    <div className="flex min-w-0 items-center gap-1.5 rounded-xl border border-line bg-surface-2 p-1 text-[11px]">
      {input.image ? (
        <img
          src={input.image}
          alt={input.name}
          className="size-9 shrink-0 rounded-lg bg-well object-contain"
        />
      ) : (
        <Layers className="ml-1 size-4 shrink-0 text-muted" />
      )}
      <div className="min-w-0">
        <div className="max-w-[92px] truncate text-ink-2">{input.position && !input.assignment && "图 " + input.position + " · "}{input.name}</div>
        {input.assignment ? (
          <span className="font-medium text-ink">{input.assignment}</span>
        ) : input.canSetMain ? (
          <Tooltip label={action}>
            <button
              type="button"
              aria-label={action + " " + input.name}
              onClick={() => setMain(main ? null : input.id)}
              className="flex items-center gap-1 font-medium text-ink hover:underline"
            >
              <span className={`size-1.5 rounded-full ${main ? "bg-jade" : "bg-muted"}`} />
              {input.autoRole ? "AI 判断用途" : main ? "主图 · 保留主体" : "风格参考"}
              <ArrowLeftRight className="size-2.5 text-muted" />
            </button>
          </Tooltip>
        ) : (
          <span className="text-muted">{input.role === "风格" ? "风格参考" : input.role}</span>
        )}
      </div>
      <button
        type="button"
        onClick={onRemove}
        aria-label={(input.attachmentId ? "移除附件 " : "移除引用 ") + input.name}
        className="self-start rounded-md p-1 text-muted transition hover:bg-fill-hover hover:text-ink"
      >
        <X className="size-3" />
      </button>
    </div>
  );
}

export function AssistantTaskCard({
  task,
  choose,
  busy,
}: { task: Task } & Pick<Flow, "choose" | "busy">) {
  const running = task.stage === "running" || task.stage === "building";
  const waiting = task.stage === "clarify" || task.stage === "error";
  return (
    <section aria-label="创意任务" className="flex flex-col gap-4">
      <div className="max-w-[90%] self-end rounded-2xl rounded-br-sm bg-fill-selected px-3.5 py-2 whitespace-pre-wrap [overflow-wrap:anywhere] text-ink">
        {task.prompt}
      </div>
      <div className="flex flex-col gap-3 rounded-2xl border border-line bg-well/80 p-3.5">
        <div aria-live="polite">
          <h3 className="flex items-center gap-2 font-semibold text-ink">
            {running ? (
              <LoaderCircle className="size-4 shrink-0 animate-spin" />
            ) : task.stage === "done" ? (
              <Check className="size-4 shrink-0 text-jade" />
            ) : waiting ? (
              <CircleAlert className="size-4 shrink-0" />
            ) : (
              <Layers className="size-4 shrink-0 text-ink-2" />
            )}
            {task.title}
          </h3>
          {task.detail && (
            <p className="mt-1.5 whitespace-pre-wrap text-xs leading-relaxed [overflow-wrap:anywhere] text-ink-2">
              {task.detail}
            </p>
          )}
        </div>
        {task.preview && (
          <img
            src={task.preview}
            alt="当前任务预览"
            className="max-h-48 w-full rounded-xl bg-canvas object-contain"
          />
        )}
        {task.directions.length > 0 && (
          <div className="grid grid-cols-3 gap-2">
            {task.directions.map((dir) => (
              <button
                type="button"
                key={dir.index}
                onClick={() => choose(dir.index)}
                disabled={busy || running || (!dir.image && !dir.failed)}
                aria-label={(dir.failed ? "重试方向 " : "选择方向 ") + dir.label}
                aria-pressed={dir.selected}
                className={`group min-w-0 rounded-xl border p-1 text-[11px] transition enabled:hover:border-ink-2 ${dir.selected ? "border-ink bg-fill-hover text-ink" : "border-line text-ink-2"}`}
              >
                {dir.image && !dir.failed ? (
                  <img
                    src={dir.image}
                    alt=""
                    className="aspect-square w-full rounded-lg bg-canvas object-contain"
                  />
                ) : (
                  <span className="grid aspect-square place-items-center rounded-lg bg-fill-hover">
                    {dir.failed ? (
                      <RotateCcw className="size-4" />
                    ) : (
                      <LoaderCircle className="size-4 animate-spin" />
                    )}
                  </span>
                )}
                <span className="mt-1 flex items-center justify-center gap-1">
                  {dir.selected && <Check className="size-3" />}
                  {dir.failed ? "重试 " : dir.concept ? "" : "方向 "}
                  {dir.label}
                  {!dir.failed && dir.concept && (
                    <span className="truncate text-ink-2" title={dir.concept}>{dir.concept}</span>
                  )}
                </span>
              </button>
            ))}
          </div>
        )}
        {task.next && (
          <div className="flex items-start gap-1.5 text-[11.5px] text-ink-2">
            <ArrowDown className="mt-0.5 size-3.5 shrink-0 text-muted" />
            {task.next}
          </div>
        )}
        {task.actions.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 border-t border-line pt-3">
            {task.actions.map((action) =>
              action.image ? (
                <button
                  type="button"
                  key={action.label}
                  onClick={action.run}
                  className="min-w-16 max-w-28 flex-1 rounded-xl border border-line p-1 text-[11px] text-ink-2 transition hover:border-ink-2 hover:text-ink"
                >
                  <img
                    src={action.image}
                    alt=""
                    className="mb-1 aspect-square w-full rounded-lg bg-canvas object-contain"
                  />
                  {action.label}
                </button>
              ) : (
                <button
                  type="button"
                  key={action.label}
                  onClick={action.run}
                  className={`rounded-lg px-2.5 py-2 text-xs font-medium transition ${action.primary ? "ml-auto bg-primary text-primary-foreground hover:opacity-90" : "bg-surface-2 text-ink-2 hover:bg-fill-selected hover:text-ink"}`}
                >
                  {action.label}
                </button>
              ),
            )}
          </div>
        )}
      </div>
    </section>
  );
}
