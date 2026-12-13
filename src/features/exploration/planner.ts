/**
 * 2. 设计决策规划器 (Planner)
 *
 * 负责将 PaletteSnapshot + ExplorationIntent 转化为 2 套结构化 ColorProposal。
 * AI 只做单次结构化推理（不走慢速多轮 tool-loop），完全兼容本机 Qwen3-4B-Instruct-2507
 * 与 OpenPencil 现有模型适配层。
 */

import type { ColorProposal, ExplorationIntent, PaletteSnapshot } from './types.ts';
import { buildPresetProposals } from './presets.ts';

export interface LlmRequest {
  systemPrompt: string;
  userPrompt: string;
  signal?: AbortSignal;
}

export interface LlmClient {
  completeJson(req: LlmRequest): Promise<string>;
}

export interface OpenAICompatibleConfig {
  /** 例如本地 Ollama: http://127.0.0.1:11434/v1 或 LM Studio: http://127.0.0.1:1234/v1 */
  baseUrl: string;
  model: string;
  apiKey?: string;
  temperature?: number;
}

export function createOpenAICompatibleClient(config: OpenAICompatibleConfig): LlmClient {
  const endpoint = `${config.baseUrl.replace(/\/$/, '')}/chat/completions`;
  return {
    async completeJson({ systemPrompt, userPrompt, signal }) {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (config.apiKey) {
        headers.Authorization = `Bearer ${config.apiKey}`;
      }

      const body: Record<string, unknown> = {
        model: config.model,
        temperature: config.temperature ?? 0.65,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      };

      const timeout = AbortSignal.timeout(45000);
      const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
      const send = () =>
        fetch(endpoint, {
          method: 'POST',
          headers,
          body: JSON.stringify(body),
          signal: combined,
          redirect: 'error',
        });
      let res = await send();
      if (!res.ok) {
        const msg = await res.text();
        if (
          [400, 422].includes(res.status) &&
          /response_format|json_object/i.test(msg) &&
          /not support|unsupported|unknown|不支持/i.test(msg)
        ) {
          delete body.response_format;
          res = await send();
        }
        if (!res.ok) throw Error('模型请求失败 (' + res.status + ')');
      }
      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content = data.choices?.[0]?.message?.content;
      if (!content || typeof content !== 'string') {
        throw new Error('模型返回内容为空');
      }
      return content;
    },
  };
}

export function buildColorExplorationPrompts(
  snapshot: PaletteSnapshot,
  intent: Extract<ExplorationIntent, { kind: 'text' | 'reference_image' }>
): { systemPrompt: string; userPrompt: string } {
  const compactTokens = snapshot.tokens.map((t) => ({
    id: t.id,
    role: t.role,
    hex: t.hex,
    area: t.areaRatio,
    ...(t.on ? { on: t.on } : {}),
  }));

  const systemPrompt = [
    '你是一位资深 UI 与平面色彩设计师。你的任务是为一张现有设计稿的语义色板生成 2 套差异鲜明、克制且可直接用于评审的配色重映射方案。',
    '严格遵守以下规则：',
    '1. 仅返回合法 JSON，不要包含解释性废话。',
    '2. 必须返回恰好 2 套方案（proposals 数组长度为 2），每套必须覆盖输入中的所有 token id。',
    '3. 两套方案必须在明暗基调或色彩氛围上拉开明显差异，避免雷同。',
    '4. 保持界面表面阶梯（canvas_bg 与 surface 有清晰微差，stroke 柔和不抢戏）。',
    '5. 每个 role="text" 的颜色必须与其 "on" 指向的背景色保持高可读性（WCAG 对比度 >= 4.5:1）。',
    '6. 所有颜色必须为 6 位十六进制格式（如 "#1A2B3C"）。',
    '输出 JSON 结构：',
    '{"proposals":[{"directionName":"浅色","tokenMap":{"t1":"#FFFFFF"}},{"directionName":"深色","tokenMap":{"t1":"#101011"}}]}',
  ].join('\n');

  const intentSection =
    intent.kind === 'text'
      ? `设计师意图：${intent.prompt.trim()}`
      : `参考图提取主色：${JSON.stringify(intent.swatches)}${
          intent.prompt ? `\n补充说明：${intent.prompt.trim()}` : ''
        }`;

  const userPrompt = [
    intentSection,
    `原稿语义色板（共 ${compactTokens.length} 个色桶）：`,
    JSON.stringify({ tokens: compactTokens }),
    '请直接输出包含 2 套方案的 JSON：',
  ].join('\n\n');

  return { systemPrompt, userPrompt };
}

/**
 * 容错提取模型输出中的 JSON：
 * 自动剥离 Qwen3 偶发的 <think>...</think> 块与 Markdown 代码围栏。
 */
export function extractJsonFromLlmOutput(raw: string): unknown {
  const withoutThink = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  const fenceMatch = withoutThink.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = (fenceMatch ? fenceMatch[1]! : withoutThink).trim();

  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) {
    throw new Error('模型输出中未找到有效 JSON 对象');
  }

  const jsonSlice = candidate.slice(firstBrace, lastBrace + 1);
  try {
    return JSON.parse(jsonSlice);
  } catch (err) {
    throw new Error(`模型 JSON 解析失败: ${(err as Error).message}`);
  }
}

export async function planExplorationProposals(
  snapshot: PaletteSnapshot,
  intent: ExplorationIntent,
  llmClient?: LlmClient,
  signal?: AbortSignal
): Promise<[ColorProposal, ColorProposal]> {
  if (intent.kind === 'preset') {
    return buildPresetProposals(snapshot, intent.presetPairId);
  }

  if (!llmClient) {
    throw new Error('尚未配置 AI 模型，请先配置本地或云端模型，或直接使用内置预设');
  }

  if (intent.kind === 'text' && !intent.prompt.trim()) {
    throw new Error('请输入想探索的氛围描述，例如「一版浅色花园，一版夜晚音乐节」');
  }

  const { systemPrompt, userPrompt } = buildColorExplorationPrompts(snapshot, intent);
  const raw = await llmClient.completeJson({ systemPrompt, userPrompt, signal });
  const parsed = extractJsonFromLlmOutput(raw) as {
    proposals?: Array<{
      directionName?: unknown;
      rationale?: unknown;
      tokenMap?: unknown;
    }>;
  };

  if (!Array.isArray(parsed.proposals) || parsed.proposals.length !== 2) {
    throw new Error('模型未按约定返回恰好 2 套方案，请重试');
  }

  const mapped = parsed.proposals.map((item, idx): ColorProposal => {
    if (!item || typeof item !== 'object' || !item.tokenMap || typeof item.tokenMap !== 'object') {
      throw new Error(`第 ${idx + 1} 套方案缺少 tokenMap 字段`);
    }
    const directionName =
      typeof item.directionName === 'string' && item.directionName.trim()
        ? item.directionName.trim().slice(0, 16)
        : `探索方向 ${idx + 1}`;
    const rationale = typeof item.rationale === 'string' ? item.rationale.trim().slice(0, 80) : '';

    const rawMap = item.tokenMap as Record<string, unknown>;
    const tokenMap: Record<string, string> = {};
    for (const [k, v] of Object.entries(rawMap)) {
      if (typeof v === 'string') {
        tokenMap[k] = v;
      }
    }

    return {
      directionName,
      rationale,
      source: 'ai',
      tokenMap,
    };
  });

  return [mapped[0]!, mapped[1]!];
}
