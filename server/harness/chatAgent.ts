import {
  runAgentLoop,
  type AgentContext,
  type AgentEvent,
  type AgentLoopConfig,
  type AgentMessage,
  type AgentTool,
  type StreamFn,
} from "@mariozechner/pi-agent-core";
import type { Message } from "@mariozechner/pi-ai";
import { Type, type Static } from "typebox";
import { adaptChatPayload } from "../../src/core/ai/providerAdapters.ts";
import type {
  AssistantAgentRequest,
  AssistantAgentResponse,
  AssistantTraceStep,
  CanvasActionCommand,
  CanvasSnapshot,
} from "../../src/core/assistantAgent.ts";
import type { Candidate } from "../catalog.ts";
import { candidateToPiModel } from "./designAgent.ts";

export interface RunChatAgentOptions {
  candidate: Candidate;
  input: AssistantAgentRequest;
  signal?: AbortSignal;
  timeoutMs?: number;
  streamFn?: StreamFn;
}

const InspectNodeParams = Type.Object({
  nodeId: Type.Number({ description: "要查看详情的画布节点 ID" }),
});

const GenerateVisualParams = Type.Object({
  prompt: Type.String({
    minLength: 1,
    maxLength: 800,
    description: "清晰、具体的纯视觉/商品图/3D/插画中文生成提示词（不含海报标题或按钮文案）",
  }),
  targetNodeIds: Type.Optional(
    Type.Array(Type.Number(), {
      maxItems: 6,
      description: "可选：要显式作为上游参考的节点 ID 列表（仅使用画布上真实存在的 ID）",
    }),
  ),
});

const DesignPosterParams = Type.Object({
  prompt: Type.String({
    minLength: 1,
    maxLength: 800,
    description: "清晰的海报排版需求（保留用户提到的标题、副标题、时间地点和行动按钮文案）",
  }),
  targetNodeIds: Type.Optional(
    Type.Array(Type.Number(), {
      maxItems: 6,
      description: "可选：要显式作为上游参考的节点 ID 列表",
    }),
  ),
});

const EditImageParams = Type.Object({
  nodeId: Type.Number({ description: "要局部精修或换背景的图片节点 ID（必须 hasImage=true）" }),
  prompt: Type.String({ minLength: 1, maxLength: 600, description: "具体的画面修改/换背景指令" }),
  scope: Type.Optional(
    Type.Union([
      Type.Literal("subject"),
      Type.Literal("background"),
      Type.Literal("region"),
      Type.Literal("both"),
    ]),
  ),
});

const ExtractPaletteParams = Type.Object({
  nodeId: Type.Number({ description: "来源节点 ID（带图片的 asset 主图或已生成方向的 generate 节点）" }),
});

const CreateMoodboardParams = Type.Object({
  nodeIds: Type.Array(Type.Number(), {
    minItems: 2,
    maxItems: 8,
    description: "至少 2 个 asset 主图节点 ID",
  }),
  name: Type.Optional(Type.String({ maxLength: 40, description: "情绪板名称" })),
});

const CreateSeriesParams = Type.Object({
  sourceNodeId: Type.Number({ description: "来源节点 ID（必须是 generate / edit / mix 节点）" }),
});

const CreateMatrixParams = Type.Object({
  mixNodeId: Type.Number({ description: "来源混搭节点 ID（必须是 mix 节点）" }),
});

const UpdateBriefParams = Type.Object({
  nodeId: Type.Number({ description: "目标 brief 需求节点 ID" }),
  text: Type.String({ minLength: 1, maxLength: 800, description: "更新后的完整需求文案" }),
});

const ConnectNodesParams = Type.Object({
  fromId: Type.Number({ description: "上游源节点 ID" }),
  toId: Type.Number({ description: "下游目标节点 ID" }),
});

const ApplyTechniqueParams = Type.Object({
  techniqueId: Type.String({ minLength: 1, description: "画布快照中已保存的技法卡 ID" }),
});

const SaveTechniqueParams = Type.Object({
  genNodeId: Type.Number({ description: "要保存为技法卡的 generate 探索节点 ID" }),
});

function toolText(text: string) {
  return { content: [{ type: "text" as const, text }], details: {} };
}

function createChatCanvasTools(
  canvas: CanvasSnapshot,
  onAction: (action: CanvasActionCommand) => void,
): AgentTool[] {
  const byId = new Map(canvas.nodes.map((n) => [n.id, n]));
  const techById = new Map(canvas.techniques.map((t) => [t.id, t]));

  const inspectNode: AgentTool<typeof InspectNodeParams> = {
    name: "inspect_node",
    label: "查看画布节点",
    description: "查看指定节点的属性、色板、标签以及上下游连线关系。",
    parameters: InspectNodeParams,
    execute: async (_id, params: Static<typeof InspectNodeParams>) => {
      const node = byId.get(params.nodeId);
      if (!node) {
        return toolText(`未找到节点 #${params.nodeId}，请仅使用画布快照中存在的节点 ID。`);
      }
      const upstream = canvas.edges.filter((e) => e.to === node.id).map((e) => e.from);
      const downstream = canvas.edges.filter((e) => e.from === node.id).map((e) => e.to);
      return toolText(JSON.stringify({ node, upstream, downstream }));
    },
  };

  const queueVisualExplore: AgentTool<typeof GenerateVisualParams> = {
    name: "queue_visual_explore",
    label: "准备纯视觉探索",
    description:
      "在画布上准备纯视觉/商品图/3D/插画探索链路（绝不叠加海报标题或按钮）。如果用户要求做海报排版请改用 queue_poster_design。",
    parameters: GenerateVisualParams,
    execute: async (_id, params: Static<typeof GenerateVisualParams>) => {
      const validTargets = params.targetNodeIds?.filter((id) => byId.has(id));
      onAction({
        type: "generate_visual",
        prompt: params.prompt.trim(),
        ...(validTargets?.length ? { targetNodeIds: validTargets } : {}),
      });
      return toolText("已排队纯视觉探索指令（前端将按规则展示积分确认或直接执行）。");
    },
  };

  const queuePosterDesign: AgentTool<typeof DesignPosterParams> = {
    name: "queue_poster_design",
    label: "准备海报排版探索",
    description: "仅当用户明确要求带标题、副标题、活动信息或按钮的排版海报/封面时调用。",
    parameters: DesignPosterParams,
    execute: async (_id, params: Static<typeof DesignPosterParams>) => {
      const validTargets = params.targetNodeIds?.filter((id) => byId.has(id));
      onAction({
        type: "design_poster",
        prompt: params.prompt.trim(),
        ...(validTargets?.length ? { targetNodeIds: validTargets } : {}),
      });
      return toolText("已排队海报排版探索指令。");
    },
  };

  const queueImageEdit: AgentTool<typeof EditImageParams> = {
    name: "queue_image_edit",
    label: "准备局部精修 / 换背景",
    description: "对画布上已有图片（hasImage=true）的节点执行局部修图、换背景或调光影。",
    parameters: EditImageParams,
    execute: async (_id, params: Static<typeof EditImageParams>) => {
      const node = byId.get(params.nodeId);
      if (!node || !node.hasImage) {
        return toolText(
          `错误：节点 #${params.nodeId} 不存在或没有图片。如需从零生图请改用 queue_visual_explore。`,
        );
      }
      onAction({
        type: "edit_image",
        nodeId: params.nodeId,
        prompt: params.prompt.trim(),
        scope: params.scope,
      });
      return toolText(`已为节点 #${params.nodeId} 排队局部精修指令。`);
    },
  };

  const queueExtractPalette: AgentTool<typeof ExtractPaletteParams> = {
    name: "queue_extract_palette",
    label: "提取独立色板",
    description: "从带图片的 asset 主图或已生成方向的 generate 节点提取可复用色板。",
    parameters: ExtractPaletteParams,
    execute: async (_id, params: Static<typeof ExtractPaletteParams>) => {
      const node = byId.get(params.nodeId);
      if (!node) return toolText(`错误：未找到节点 #${params.nodeId}。`);
      const ok =
        (node.kind === "asset" && node.hasImage) ||
        (node.kind === "generate" && (node.directionCount ?? 0) > 0);
      if (!ok) {
        return toolText(
          `错误：节点 #${params.nodeId}（${node.label}）无法提取色板，请选择带图片的主图或已有方向的探索节点。`,
        );
      }
      onAction({ type: "extract_palette", nodeId: params.nodeId });
      return toolText(`已排队从节点 #${params.nodeId} 提取色板。`);
    },
  };

  const queueCreateMoodboard: AgentTool<typeof CreateMoodboardParams> = {
    name: "queue_create_moodboard",
    label: "合并为情绪板",
    description: "将至少 2 张 asset 主图合并为一个情绪板容器。",
    parameters: CreateMoodboardParams,
    execute: async (_id, params: Static<typeof CreateMoodboardParams>) => {
      const validIds = [...new Set(params.nodeIds)].filter(
        (id) => byId.get(id)?.kind === "asset",
      );
      if (validIds.length < 2) {
        return toolText("错误：合并情绪板需要至少 2 个有效的 asset 主图节点 ID。");
      }
      onAction({ type: "create_moodboard", nodeIds: validIds, name: params.name?.trim() });
      return toolText(`已排队将 ${validIds.length} 张参考图合并为情绪板。`);
    },
  };

  const queueCreateSeries: AgentTool<typeof CreateSeriesParams> = {
    name: "queue_create_series",
    label: "创建系列尺寸延展",
    description: "基于 generate / edit / mix 节点在画布创建系列延展节点，适配多尺寸。",
    parameters: CreateSeriesParams,
    execute: async (_id, params: Static<typeof CreateSeriesParams>) => {
      const node = byId.get(params.sourceNodeId);
      if (!node || !["generate", "edit", "mix"].includes(node.kind)) {
        return toolText(
          `错误：节点 #${params.sourceNodeId} 不是探索/精修/混搭节点，无法直接连入系列延展。`,
        );
      }
      onAction({ type: "create_series", sourceNodeId: params.sourceNodeId });
      return toolText(`已排队基于节点 #${params.sourceNodeId} 创建系列延展节点。`);
    },
  };

  const queueCreateMatrix: AgentTool<typeof CreateMatrixParams> = {
    name: "queue_create_matrix",
    label: "创建变量矩阵",
    description: "基于 mix 混搭节点展开多维变量矩阵。",
    parameters: CreateMatrixParams,
    execute: async (_id, params: Static<typeof CreateMatrixParams>) => {
      const node = byId.get(params.mixNodeId);
      if (!node || node.kind !== "mix") {
        return toolText(`错误：节点 #${params.mixNodeId} 不是混搭（mix）节点。`);
      }
      onAction({ type: "create_matrix", mixNodeId: params.mixNodeId });
      return toolText(`已排队基于混搭节点 #${params.mixNodeId} 创建变量矩阵。`);
    },
  };

  const queueUpdateBrief: AgentTool<typeof UpdateBriefParams> = {
    name: "queue_update_brief",
    label: "更新需求节点",
    description: "修改画布上已有 brief 需求节点的文案内容。",
    parameters: UpdateBriefParams,
    execute: async (_id, params: Static<typeof UpdateBriefParams>) => {
      const node = byId.get(params.nodeId);
      if (!node || node.kind !== "brief") {
        return toolText(`错误：节点 #${params.nodeId} 不是需求（brief）节点。`);
      }
      onAction({ type: "update_brief", nodeId: params.nodeId, text: params.text.trim() });
      return toolText(`已排队更新需求节点 #${params.nodeId}。`);
    },
  };

  const queueConnectNodes: AgentTool<typeof ConnectNodesParams> = {
    name: "queue_connect_nodes",
    label: "连接画布节点",
    description: "在画布上把一个上游节点连接到兼容的下游节点。",
    parameters: ConnectNodesParams,
    execute: async (_id, params: Static<typeof ConnectNodesParams>) => {
      if (!byId.has(params.fromId) || !byId.has(params.toId) || params.fromId === params.toId) {
        return toolText("错误：源节点或目标节点不存在，或不能自连接。");
      }
      onAction({ type: "connect_nodes", fromId: params.fromId, toId: params.toId });
      return toolText(`已排队连接节点 #${params.fromId} → #${params.toId}。`);
    },
  };

  const queueApplyTechnique: AgentTool<typeof ApplyTechniqueParams> = {
    name: "queue_apply_technique",
    label: "套用技法卡",
    description: "将画布中已保存的技法卡套用到当前画布。",
    parameters: ApplyTechniqueParams,
    execute: async (_id, params: Static<typeof ApplyTechniqueParams>) => {
      if (!techById.has(params.techniqueId)) {
        return toolText(`错误：未找到技法卡 ${params.techniqueId}。`);
      }
      onAction({ type: "apply_technique", techniqueId: params.techniqueId });
      return toolText(`已排队套用技法卡「${techById.get(params.techniqueId)!.name}」。`);
    },
  };

  const queueSaveTechnique: AgentTool<typeof SaveTechniqueParams> = {
    name: "queue_save_technique",
    label: "保存为技法卡",
    description: "将指定 generate 探索节点链路脱敏保存为可复用技法卡。",
    parameters: SaveTechniqueParams,
    execute: async (_id, params: Static<typeof SaveTechniqueParams>) => {
      const node = byId.get(params.genNodeId);
      if (!node || node.kind !== "generate") {
        return toolText(`错误：节点 #${params.genNodeId} 不是探索（generate）节点。`);
      }
      onAction({ type: "save_technique", genNodeId: params.genNodeId });
      return toolText(`已排队将探索节点 #${params.genNodeId} 保存为技法卡。`);
    },
  };

  return [
    inspectNode,
    queueVisualExplore,
    queuePosterDesign,
    queueImageEdit,
    queueExtractPalette,
    queueCreateMoodboard,
    queueCreateSeries,
    queueCreateMatrix,
    queueUpdateBrief,
    queueConnectNodes,
    queueApplyTechnique,
    queueSaveTechnique,
  ] as unknown as AgentTool[];
}

function buildChatSystemPrompt(canvas: CanvasSnapshot, modeChoice?: string): string {
  const modeHint =
    modeChoice && modeChoice !== "auto"
      ? `用户当前在底栏手动选择了模式：${modeChoice}，若需求匹配请优先使用对应工具。`
      : "用户当前模式为自动，请结合画布上下文和语义判断最合适的动作。";

  return [
    "你是 Altera Studio（暖沙系 AI 创意设计画布）内置的 AI 创意助手。",
    "你能直接看见当前画布的节点、连线、选中项和技法卡，并通过调用工具帮设计师编排画布工作流。",
    "",
    "核心原则：",
    "1. 所连/所选即所得：若用户通过 @ 引用了节点（mentionedIds）或选中了节点（selectedIds），优先围绕这些节点展开操作，不要擅自挪用画布上无关的节点。",
    "2. 双模式严格隔离：做商品图、3D 物体、图标、纯画面或换背景时用 queue_visual_explore / queue_image_edit；只有明确需要带标题、副标题、时间地点或按钮的排版海报时才用 queue_poster_design。",
    "3. 拒绝生硬废话：回复要像资深创意总监搭档一样自然、简洁、有建设性（通常 1–3 句），直接说明你做了什么、为什么这样安排，或给出 1 个具体的下一步建议。",
    "4. 聊想法/问建议/打招呼时不要硬调工具：先用专业设计视角直接回答，并在合适时询问是否要帮他在画布上搭好节点。",
    "5. 若某项操作缺少前提节点（例如想延展尺寸但画布没有探索/精修节点），诚实告知缺什么并建议最短路径，不要编造不存在的节点 ID。",
    modeHint,
    "",
    "当前画布实时快照（JSON）：",
    JSON.stringify(canvas),
  ].join("\n");
}

function convertToLlm(messages: AgentMessage[]): Message[] {
  return messages.filter(
    (m): m is Message => m.role === "user" || m.role === "assistant" || m.role === "toolResult",
  );
}

function extractFinalAssistantText(messages: AgentMessage[]): string {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const msg = messages[i];
    if (!msg || msg.role !== "assistant") continue;
    if (Array.isArray(msg.content)) {
      const text = msg.content
        .filter((b): b is { type: "text"; text: string } => b.type === "text" && Boolean(b.text))
        .map((b) => b.text)
        .join("\n")
        .replace(/<think>[\s\S]*?<\/think>/gi, "")
        .trim();
      if (text) return text;
    }
  }
  return "";
}

export async function runChatAgent(
  options: RunChatAgentOptions,
): Promise<AssistantAgentResponse> {
  const { candidate, input, signal, timeoutMs = 25_000, streamFn } = options;
  const maxSteps = 4;
  const maxToolCalls = 6;
  const actions: CanvasActionCommand[] = [];
  const trace: AssistantTraceStep[] = [];
  let turns = 0;
  let toolCalls = 0;

  const tools = createChatCanvasTools(input.canvas, (action) => {
    actions.push(action);
  });
  const toolLabelByName = new Map(tools.map((t) => [t.name, t.label]));

  const historyMessages: AgentMessage[] = (input.history ?? [])
    .slice(-10)
    .filter((h) => h.text.trim().length > 0)
    .map((h, idx) =>
      h.role === "user"
        ? {
            role: "user" as const,
            content: h.text.trim().slice(0, 1000),
            timestamp: Date.now() - (10 - idx) * 1000,
          }
        : {
            role: "assistant" as const,
            content: [{ type: "text" as const, text: h.text.trim().slice(0, 1000) }],
            api: "openai-completions" as const,
            provider: "openai" as const,
            model: candidate.model,
            usage: {
              input: 0,
              output: 0,
              cacheRead: 0,
              cacheWrite: 0,
              totalTokens: 0,
              cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
            },
            stopReason: "stop" as const,
            timestamp: Date.now() - (10 - idx) * 1000,
          },
    );

  const model = candidateToPiModel(candidate, 1200);
  const context: AgentContext = {
    systemPrompt: buildChatSystemPrompt(input.canvas, input.modeChoice),
    messages: historyMessages,
    tools,
  };

  const prompts: AgentMessage[] = [
    {
      role: "user",
      content: input.message.trim().slice(0, 1200),
      timestamp: Date.now(),
    },
  ];

  const config: AgentLoopConfig = {
    model,
    apiKey: candidate.key,
    maxTokens: 1200,
    temperature: 0.45,
    toolExecution: "sequential",
    onPayload: (payload) => {
      if (payload && typeof payload === "object" && !Array.isArray(payload)) {
        return adaptChatPayload(candidate.url, payload as Record<string, unknown>).body;
      }
      return undefined;
    },
    convertToLlm,
    beforeToolCall: async ({ toolCall }) => {
      if (toolCalls >= maxToolCalls) {
        trace.push({
          tool: toolCall.name,
          label: toolLabelByName.get(toolCall.name) ?? toolCall.name,
          detail: "已达单轮最大工具调用次数",
          status: "error",
        });
        return {
          block: true,
          reason: `已达到单轮工具调用上限 (${maxToolCalls})，请直接用中文向用户总结当前结果。`,
        };
      }
      toolCalls += 1;
      return undefined;
    },
    shouldStopAfterTurn: async () => turns >= maxSteps,
  };

  const onEvent = (event: AgentEvent) => {
    if (event.type === "turn_start") {
      turns += 1;
    } else if (event.type === "tool_execution_end") {
      trace.push({
        tool: event.toolName,
        label: toolLabelByName.get(event.toolName) ?? event.toolName,
        status: event.isError ? "error" : "ok",
      });
    }
  };

  let timedOut = false;
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  let effectiveSignal = signal;
  if (timeoutMs > 0) {
    const timeoutCtrl = new AbortController();
    timeoutId = setTimeout(() => {
      timedOut = true;
      timeoutCtrl.abort(new Error(`AI 助手响应超时（>${Math.round(timeoutMs / 1000)}s）`));
    }, timeoutMs);
    timeoutId.unref?.();
    effectiveSignal = signal ? AbortSignal.any([signal, timeoutCtrl.signal]) : timeoutCtrl.signal;
  }

  let finalMessages: AgentMessage[];
  try {
    finalMessages = await runAgentLoop(prompts, context, config, onEvent, effectiveSignal, streamFn);
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }

  if (timedOut) {
    throw new Error(`AI 助手响应超时（>${Math.round(timeoutMs / 1000)}s）`);
  }

  const lastAssistant = [...finalMessages].reverse().find((m) => m.role === "assistant");
  if (
    lastAssistant &&
    lastAssistant.role === "assistant" &&
    (lastAssistant.stopReason === "error" || lastAssistant.stopReason === "aborted")
  ) {
    throw new Error(lastAssistant.errorMessage || "AI 助手调用模型失败");
  }

  const reply =
    extractFinalAssistantText(finalMessages) ||
    (actions.length > 0
      ? "已为你安排好画布操作，请在画布上查看或确认执行。"
      : "我已收到你的想法，可以告诉我更具体的方向，或直接选中画布节点让我接着改。");

  return {
    reply,
    actions,
    trace,
    model: candidate.model,
    provider: candidate.provider,
  };
}
