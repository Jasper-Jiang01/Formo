import { useEffect, useRef } from "react";
import { ArrowUpRight, ChevronDown, Sparkles, Trash2 } from "lucide-react";

export interface DockChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  attachments?: string[];
  pending?: boolean;
  targetNodeId?: number;
  targetLabel?: string;
  time: number;
}

interface ChatHistoryDrawerProps {
  messages: DockChatMessage[];
  running: boolean;
  onClose: () => void;
  onClear: () => void;
  onFocusNode: (nodeId: number) => void;
}

export function ChatHistoryDrawer({
  messages,
  running,
  onClose,
  onClear,
  onFocusNode,
}: ChatHistoryDrawerProps) {
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length, running]);

  return (
    <div
      role="region"
      aria-label="对话记录"
      className="altera-glass altera-panel-enter flex w-full flex-col overflow-hidden rounded-[22px] border border-line-strong shadow-2xl"
    >
      <div className="flex items-center justify-between border-b border-line/70 px-5 py-4">
        <div className="flex items-center gap-3 text-lg font-medium text-ink">
          <Sparkles className="h-3.5 w-3.5 text-[#c4adff]" />
          <span>项目对话</span>
          <span className="text-[11px] font-normal text-muted">· {messages.length} 条</span>
        </div>
        <div className="flex items-center gap-1">
          {messages.length > 0 && (
            <button
              type="button"
              onClick={onClear}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] text-muted transition hover:bg-fill-hover hover:text-ink"
              title="清空对话记录"
            >
              <Trash2 className="h-3 w-3" />
              清空
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="收起对话"
            className="inline-flex h-6 w-6 items-center justify-center rounded-lg text-muted transition hover:bg-fill-hover hover:text-ink"
          >
            <ChevronDown className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div
        ref={scrollRef}
        className="studio-messages flex max-h-[min(46dvh,540px)] flex-col gap-4 overflow-y-auto px-5 py-4 text-sm leading-relaxed"
      >
        {messages.length === 0 ? (
          <div className="my-auto py-4 text-center">
            <p className="text-sm text-ink-2">在下方输入想探索的方向</p>
            <p className="mt-1 text-[11px] text-muted">
              贴图 + 一句话自动搭好探索链路 · 选中任意节点或图层可定向快改
            </p>
          </div>
        ) : (
          messages.map((msg) =>
            msg.role === "user" ? (
              <div key={msg.id} className="altera-fade-in flex flex-col items-end gap-1">
                <div className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-sm bg-primary/18 px-3 py-2 text-ink">
                  {msg.text}
                </div>
                {msg.attachments && msg.attachments.length > 0 && (
                  <span className="text-[10.5px] text-muted">
                    附带参考图：{msg.attachments.join("、")}
                  </span>
                )}
              </div>
            ) : (
              <div key={msg.id} className="altera-fade-in flex items-start gap-2">
                <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-[#8b74ff]/20 text-[#c4adff]">
                  <Sparkles className="h-3 w-3" />
                </span>
                <div className="max-w-[86%] rounded-2xl rounded-tl-sm border border-line/70 bg-well/70 px-3 py-2 text-ink-2">
                  <div>
                    <span>{msg.text}</span>
                    {msg.pending && running && (
                      <span className="ml-1.5 inline-flex gap-0.5 align-middle">
                        <span className="h-1 w-1 animate-pulse rounded-full bg-[#c4adff]" />
                        <span className="h-1 w-1 animate-pulse rounded-full bg-[#c4adff] [animation-delay:150ms]" />
                        <span className="h-1 w-1 animate-pulse rounded-full bg-[#c4adff] [animation-delay:300ms]" />
                      </span>
                    )}
                  </div>
                  {msg.targetNodeId != null && !msg.pending && (
                    <button
                      type="button"
                      onClick={() => onFocusNode(msg.targetNodeId!)}
                      className="mt-1.5 inline-flex items-center gap-0.5 text-[11px] text-[#c4b5fd] transition hover:underline"
                    >
                      <span>{msg.targetLabel || "定位到画布节点"}</span>
                      <ArrowUpRight className="h-3 w-3" />
                    </button>
                  )}
                </div>
              </div>
            ),
          )
        )}
      </div>
    </div>
  );
}
