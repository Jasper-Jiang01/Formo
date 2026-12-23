import type { AiConfig } from "./aiConfig.ts";
import { fingerprintParts, imageFingerprint } from "./inputSignature.ts";
import {
  creditShortfall,
  isUnlimitedCredits,
  needsCloudAuth,
  quoteExploreRun,
  type Capabilities,
} from "./platform.ts";
import { tierAllowsDirectionCount, tierMaxDirections } from "./subscriptions.ts";
import type { CanvasEdge, CanvasNode, Kind } from "./types.ts";
import { workflowInputs, workflowMissingInput } from "./workflowPlan.ts";
import { collectUpstreamNodes } from "../store/graphHelpers.ts";
import { collectExploreInputs } from "../store/explorationPipeline.ts";

export type PreflightSeverity = "blocking" | "decision" | "warning" | "ready";

export type PreflightActionKind =
  | "focus_node"
  | "upload_asset"
  | "check_wires"
  | "select_branch"
  | "pick_direction"
  | "edit_settings"
  | "refresh_quote"
  | "top_up_credits"
  | "login";

export interface PreflightIssue {
  code: string;
  severity: PreflightSeverity;
  nodeId?: number;
  title: string;
  detail: string;
  impact: string;
  action?: { kind: PreflightActionKind; label: string; nodeId?: number };
}

export interface PreflightStep {
  nodeId: number;
  kind: Kind;
  label: string;
  status: "ready" | "blocked" | "needs_decision" | "reusable" | "deferred";
  dependsOn: number[];
  /** Exact credit cost if known right now; null means deferred ("选稿后报价") or unavailable. */
  credits: number | null;
  costNote: string;
  outboundAssetIds: number[];
  summary: string;
}

export interface PreflightBranchOption {
  id: number;
  label: string;
  hasDirections: boolean;
}

export interface WorkflowPreflightReport {
  entryNodeId: number;
  generateId?: number;
  branchOptions?: PreflightBranchOption[];
  scope: {
    upstreamIds: number[];
    downstreamIds: number[];
    allNodeIds: number[];
    hasCycle: boolean;
  };
  issues: PreflightIssue[];
  steps: PreflightStep[];
  quotes: {
    immediateCredits: number | null;
    hasDeferredQuotes: boolean;
    availableCredits: number | null;
    isUnlimited: boolean;
    isLocalOnly: boolean;
    missingPlatformQuote: boolean;
    modelLabel?: string;
  };
  /** Pure content fingerprint — intentionally excludes x/y/width/height so layout drags never invalidate quotes. */
  inputFingerprint: string;
  canStart: boolean;
}

export interface PreflightInput {
  nodes: CanvasNode[];
  edges: CanvasEdge[];
  entryNodeId: number;
  branchGenerateId?: number;
  aiConfig: AiConfig;
  service?: Capabilities;
  fileReads?: { has(id: number): boolean };
}

const STEP_LABELS: Partial<Record<Kind, string>> = {
  generate: "视觉探索",
  edit: "局部精修",
  mockup: "样机预览",
  material: "材质转换",
  mutation: "形态变体",
  mix: "跨稿混搭",
};

function stepLabel(node: CanvasNode): string {
  if (node.kind === "mockup" && node.mockup?.sceneId) {
    const dir = node.upstreamDirectionLabel ? `（${node.upstreamDirectionLabel} 稿）` : "";
    return `${node.name || "样机预览"}${dir}`;
  }
  if (node.kind === "material" && node.materialSettings?.preset) {
    return `${node.name || "材质转换"}`;
  }
  return node.name || STEP_LABELS[node.kind] || node.kind;
}

function detectCycleAndOrder(
  nodeIds: Set<number>,
  edges: CanvasEdge[],
): { hasCycle: boolean; ordered: number[] } {
  const inDegree = new Map<number, number>();
  const adj = new Map<number, number[]>();
  for (const id of nodeIds) {
    inDegree.set(id, 0);
    adj.set(id, []);
  }
  for (const e of edges) {
    if (!nodeIds.has(e.from) || !nodeIds.has(e.to)) continue;
    adj.get(e.from)!.push(e.to);
    inDegree.set(e.to, (inDegree.get(e.to) ?? 0) + 1);
  }
  const queue: number[] = [];
  for (const [id, deg] of inDegree) {
    if (deg === 0) queue.push(id);
  }
  const ordered: number[] = [];
  while (queue.length) {
    const id = queue.shift()!;
    ordered.push(id);
    for (const next of adj.get(id) ?? []) {
      const deg = (inDegree.get(next) ?? 1) - 1;
      inDegree.set(next, deg);
      if (deg === 0) queue.push(next);
    }
  }
  return { hasCycle: ordered.length !== nodeIds.size, ordered };
}

function collectDownstreamIds(
  nodes: CanvasNode[],
  edges: CanvasEdge[],
  startId: number,
): number[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const visited = new Set<number>();
  const queue = [startId];
  while (queue.length) {
    const current = queue.shift()!;
    for (const e of edges) {
      if (e.from !== current) continue;
      const target = byId.get(e.to);
      if (!target || target.disabled || visited.has(target.id)) continue;
      visited.add(target.id);
      queue.push(target.id);
    }
  }
  return [...visited];
}

function computeInputFingerprint(
  scopeIds: number[],
  nodes: CanvasNode[],
  edges: CanvasEdge[],
  aiConfig: AiConfig,
): string {
  const idSet = new Set(scopeIds);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const nodeParts = scopeIds
    .slice()
    .sort((a, b) => a - b)
    .map((id) => {
      const n = byId.get(id);
      if (!n) return `${id}:missing`;
      return [
        n.id,
        n.kind,
        n.disabled ? "1" : "0",
        n.text ?? "",
        n.note ?? "",
        n.image ? imageFingerprint(n.image) : "",
        n.role ?? "",
        n.mode ?? "",
        n.ratio ?? "",
        String(n.directionCount ?? ""),
        n.exploreDimension ?? "",
        n.productProtectionMode ?? "",
        (n.colors ?? []).join(","),
        (n.styleDirections ?? []).join(","),
        n.upstreamDirectionLabel ?? "",
        n.mockup?.sceneId ?? "",
        n.materialSettings?.preset ?? "",
      ].join("|");
    });
  const edgeParts = edges
    .filter((e) => idSet.has(e.from) && idSet.has(e.to))
    .map((e) =>
      [e.from, e.to, e.imageRole ?? "", e.dimension ?? "", e.workflowSlot ?? "", e.styleIndex ?? "", e.optionalInput ? "1" : "0"].join(":"),
    )
    .sort();
  return fingerprintParts([
    ...nodeParts,
    ...edgeParts,
    aiConfig.enabled ? "ai:1" : "ai:0",
    aiConfig.model ?? "",
    aiConfig.platform?.quality ?? "",
  ]);
}

/**
 * Pure, read-only preflight inspection for a planned or manual workflow branch.
 * Never mutates canvas state and never issues network or model requests.
 */
export function runWorkflowPreflight(input: PreflightInput): WorkflowPreflightReport {
  const { nodes, edges, entryNodeId, branchGenerateId, aiConfig, service } = input;
  const fileReads = input.fileReads ?? new Set<number>();
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const entry = byId.get(entryNodeId);
  const issues: PreflightIssue[] = [];
  const steps: PreflightStep[] = [];

  const emptyQuotes = {
    immediateCredits: null as number | null,
    hasDeferredQuotes: false,
    availableCredits: service?.usage ? service.usage.available : null,
    isUnlimited: isUnlimitedCredits(service?.usage?.available),
    isLocalOnly: !aiConfig.enabled,
    missingPlatformQuote: false,
  };

  if (!entry) {
    issues.push({
      code: "ENTRY_NOT_FOUND",
      severity: "blocking",
      title: "未找到入口节点",
      detail: "当前检查的节点已不存在或已被删除。",
      impact: "无法确定运行范围。",
    });
    return {
      entryNodeId,
      scope: { upstreamIds: [], downstreamIds: [], allNodeIds: [], hasCycle: false },
      issues,
      steps,
      quotes: emptyQuotes,
      inputFingerprint: fingerprintParts([String(entryNodeId), "missing"]),
      canStart: false,
    };
  }

  // 1. Resolve target generate node (handle brief with multiple branches explicitly).
  let gen: CanvasNode | undefined;
  let branchOptions: PreflightBranchOption[] | undefined;
  if (entry.kind === "generate") {
    gen = entry;
  } else if (entry.kind === "brief") {
    const branches = edges
      .filter((e) => e.from === entry.id)
      .map((e) => byId.get(e.to))
      .filter((n): n is CanvasNode => !!n && n.kind === "generate" && !n.disabled);
    if (branches.length > 1) {
      branchOptions = branches.map((b, idx) => ({
        id: b.id,
        label: b.name || `探索分支 ${idx + 1}（#${b.id}）`,
        hasDirections: Boolean(b.directions?.length),
      }));
      gen = branchGenerateId ? branches.find((b) => b.id === branchGenerateId) : undefined;
      if (!gen) {
        issues.push({
          code: "BRANCH_SELECTION_REQUIRED",
          severity: "decision",
          nodeId: entry.id,
          title: "请选择要运行的探索分支",
          detail: `当前设计需求连接了 ${branches.length} 条探索分支，系统不会自动批量运行历史分支。`,
          impact: "选定一条分支后即可查看精确素材与积分报价。",
          action: { kind: "select_branch", label: "选择分支", nodeId: entry.id },
        });
        return {
          entryNodeId,
          branchOptions,
          scope: { upstreamIds: [entry.id], downstreamIds: [], allNodeIds: [entry.id], hasCycle: false },
          issues,
          steps,
          quotes: emptyQuotes,
          inputFingerprint: computeInputFingerprint([entry.id], nodes, edges, aiConfig),
          canStart: false,
        };
      }
    } else {
      gen = branches[0];
    }
  }

  if (!gen) {
    issues.push({
      code: "NO_GENERATE_NODE",
      severity: "blocking",
      nodeId: entry.id,
      title: "尚未连接探索节点",
      detail: "当前设计需求还没有下游探索节点，请先点击「自动规划」或连接一个探索节点。",
      impact: "无法开始生成。",
      action: { kind: "focus_node", label: "定位需求卡", nodeId: entry.id },
    });
    return {
      entryNodeId,
      scope: { upstreamIds: [entry.id], downstreamIds: [], allNodeIds: [entry.id], hasCycle: false },
      issues,
      steps,
      quotes: emptyQuotes,
      inputFingerprint: computeInputFingerprint([entry.id], nodes, edges, aiConfig),
      canStart: false,
    };
  }

  // 2. Scope & cycle detection (strictly connected upstream + downstream of this branch).
  const upstreamNodes = collectUpstreamNodes(nodes, edges, gen.id);
  const upstreamIds = upstreamNodes.map((n) => n.id);
  const downstreamIds = collectDownstreamIds(nodes, edges, gen.id);
  const allIdSet = new Set<number>([...upstreamIds, gen.id, ...downstreamIds]);
  const allNodeIds = [...allIdSet];
  const { hasCycle, ordered } = detectCycleAndOrder(allIdSet, edges);
  if (hasCycle) {
    issues.push({
      code: "CYCLE_DETECTED",
      severity: "blocking",
      nodeId: gen.id,
      title: "检测到循环连线",
      detail: "当前工作流存在首尾相连的循环依赖，无法按顺序执行。",
      impact: "必须断开循环边后才能运行。",
      action: { kind: "check_wires", label: "检查连线", nodeId: gen.id },
    });
  }

  // 3. Assets, roles & upstream readiness (reusing workflowMissingInput + collectExploreInputs).
  const missingInputMsg = workflowMissingInput(nodes, edges, gen.id);
  const wiredSlots = workflowInputs(nodes, edges, gen.id);
  const emptyOptionalSlots = wiredSlots.filter((e) => {
    const src = byId.get(e.from);
    return e.optionalInput && src?.kind === "asset" && !src.image;
  });
  const emptyRequiredSlots = wiredSlots.filter((e) => {
    const src = byId.get(e.from);
    return !e.optionalInput && src?.kind === "asset" && !src.image;
  });

  if (emptyRequiredSlots.length > 0) {
    for (const slot of emptyRequiredSlots) {
      const src = byId.get(slot.from);
      issues.push({
        code: "MISSING_REQUIRED_ASSET",
        severity: "blocking",
        nodeId: slot.from,
        title: `缺少必需素材：${src?.name || `图 ${slot.workflowSlot ?? ""}`}`,
        detail: missingInputMsg || "该素材槽位尚未上传图片。",
        impact: "在上传图片前无法提交探索任务。",
        action: { kind: "upload_asset", label: "上传图片", nodeId: slot.from },
      });
    }
  } else if (missingInputMsg) {
    issues.push({
      code: "WORKFLOW_INPUT_MISSING",
      severity: "blocking",
      nodeId: gen.id,
      title: "缺少必需输入",
      detail: missingInputMsg,
      impact: "补齐输入后即可运行。",
      action: { kind: "focus_node", label: "定位节点", nodeId: gen.id },
    });
  }

  if (emptyOptionalSlots.length > 0) {
    issues.push({
      code: "OPTIONAL_SLOTS_EMPTY",
      severity: "warning",
      nodeId: emptyOptionalSlots[0]!.from,
      title: `${emptyOptionalSlots.length} 个可选参考位未上传图片`,
      detail: "这些槽位为可选项，不上传图片仍可按文字需求直接探索。",
      impact: "不影响继续运行。",
      action: { kind: "upload_asset", label: "去补图（可选）", nodeId: emptyOptionalSlots[0]!.from },
    });
  }

  const exploreInputs = collectExploreInputs(nodes, edges, gen, fileReads);
  if (!exploreInputs.ok && !missingInputMsg && emptyRequiredSlots.length === 0) {
    const isMissingMainForRef = /缺少.*主图|先上传主图|参考图/.test(exploreInputs.error);
    issues.push({
      code: isMissingMainForRef ? "MISSING_MAIN_FOR_STYLE_REFS" : "EXPLORE_INPUT_INVALID",
      severity: "blocking",
      nodeId: gen.id,
      title: isMissingMainForRef ? "已有参考图但缺少主图" : "探索输入不完整",
      detail: exploreInputs.error,
      impact: "请补充主图或调整连线后再运行，系统不会擅自把参考图当主图。",
      action: { kind: "check_wires", label: "检查输入", nodeId: gen.id },
    });
  }

  // Palette pending check
  for (const up of upstreamNodes) {
    if (up.kind === "palette" && up.pendingSample && !(up.colors?.length)) {
      const palSourceEdge = edges.find((e) => e.to === up.id);
      const palSource = palSourceEdge ? byId.get(palSourceEdge.from) : undefined;
      if (!palSource?.image) {
        issues.push({
          code: "PALETTE_SOURCE_EMPTY",
          severity: "blocking",
          nodeId: palSource?.id ?? up.id,
          title: "取色来源尚未上传图片",
          detail: `${up.name || "色板"} 正在等待上游图片以提取配色。`,
          impact: "上传取色源图后可自动在本地提取色板（0 积分）。",
          action: { kind: "upload_asset", label: "上传取色图", nodeId: palSource?.id ?? up.id },
        });
      }
    }
  }

  // 4. Constraints: direction limit & mode conflict
  const dirCount = gen.directionCount ?? 3;
  const tierId = service?.tier?.id;
  if (!tierAllowsDirectionCount(tierId, dirCount)) {
    issues.push({
      code: "DIRECTION_LIMIT_EXCEEDED",
      severity: "blocking",
      nodeId: gen.id,
      title: "方向数超过当前方案上限",
      detail: `当前设置了 ${dirCount} 个方向，超过当前方案上限（最多 ${tierMaxDirections(tierId)} 个）。`,
      impact: "请手动调低方向数或升级方案，系统不会擅自减少方向。",
      action: { kind: "edit_settings", label: "调整方向数", nodeId: gen.id },
    });
  }

  const brief = upstreamNodes.find((n) => n.kind === "brief");
  if (
    gen.mode === "visual" &&
    brief?.lockedFacts &&
    Object.values(brief.lockedFacts).some((v) => typeof v === "string" && v.trim())
  ) {
    issues.push({
      code: "MODE_FACT_CONFLICT",
      severity: "decision",
      nodeId: gen.id,
      title: "纯视觉模式与锁定海报文案存在冲突",
      detail: "当前探索为纯视觉无字模式，但需求卡包含锁定文案（标题/日期/按钮）。纯视觉模式绝不会叠加海报文字。",
      impact: "如需保留文字请切为海报模式；如只要无字画面可直接继续。",
      action: { kind: "edit_settings", label: "核对模式", nodeId: gen.id },
    });
  }

  // 5. Outbound assets (strictly connected image assets going to the model — never palette-only or unconnected assets!)
  const outboundAssetIds: number[] = [];
  if (exploreInputs.ok) {
    const directAssetEdges = edges.filter(
      (e) => e.to === gen!.id && byId.get(e.from)?.kind === "asset" && byId.get(e.from)?.image,
    );
    for (const e of directAssetEdges) {
      if (!outboundAssetIds.includes(e.from)) outboundAssetIds.push(e.from);
    }
  }

  // 6. Model & credit quote calculation (strictly read-only!)
  const hasReusableGen = Boolean(!gen.stale && gen.directions?.length && gen.status !== "running");
  let immediateCredits: number | null = hasReusableGen ? 0 : null;
  let missingPlatformQuote = false;
  let modelLabel: string | undefined;

  if (!hasReusableGen) {
    if (!aiConfig.enabled) {
      immediateCredits = 0;
      modelLabel = "本机离线模式";
    } else if (aiConfig.platform) {
      if (needsCloudAuth(service)) {
        issues.push({
          code: "AUTH_REQUIRED",
          severity: "blocking",
          nodeId: gen.id,
          title: "请先登录后再使用云端生成",
          detail: "当前未登录平台账号，无法获取积分余额或提交云端生图。",
          impact: "登录后即可恢复报价与生成。",
          action: { kind: "login", label: "前往登录" },
        });
      } else if (!service?.maxTask) {
        missingPlatformQuote = true;
        issues.push({
          code: "QUOTE_UNAVAILABLE",
          severity: "blocking",
          nodeId: gen.id,
          title: "平台报价暂不可用",
          detail: "尚未获取到实时云端报价，未知费用不会显示为 0 积分。",
          impact: "请先点击刷新报价再开始。",
          action: { kind: "refresh_quote", label: "刷新报价" },
        });
      } else {
        const hasSourceImg = Boolean(exploreInputs.ok && exploreInputs.data.img);
        const quoteResult = quoteExploreRun(aiConfig.platform, {
          isVisual: (gen.mode ?? "visual") === "visual",
          hasMainImage: hasSourceImg,
          hasRefs: outboundAssetIds.length > (hasSourceImg ? 1 : 0),
          refCount: Math.max(0, outboundAssetIds.length - (hasSourceImg ? 1 : 0)),
          count: dirCount,
        });
        if (!quoteResult) {
          missingPlatformQuote = true;
          issues.push({
            code: "MODEL_UNAVAILABLE",
            severity: "blocking",
            nodeId: gen.id,
            title: "当前画质暂无可用云端模型",
            detail: "所选画质档位在服务端未配置可用模型。",
            impact: "请切换画质档位后再试。",
            action: { kind: "edit_settings", label: "切换画质", nodeId: gen.id },
          });
        } else {
          immediateCredits = quoteResult.cost;
          modelLabel = quoteResult.label;
          if (outboundAssetIds.length > 1 && quoteResult.offer.multiImage === false) {
            issues.push({
              code: "MULTI_IMAGE_UNSUPPORTED",
              severity: "decision",
              nodeId: gen.id,
              title: "当前模型不支持同时传入多张参考图",
              detail: `已接入 ${outboundAssetIds.length} 张图片，但当前模型单次仅支持主图。`,
              impact: "继续可能会丢弃额外参考图，建议切换模型或调整连线。",
              action: { kind: "edit_settings", label: "检查模型", nodeId: gen.id },
            });
          }
          const shortfall = creditShortfall(quoteResult.cost, service.usage.available);
          if (shortfall > 0) {
            issues.push({
              code: "INSUFFICIENT_CREDITS",
              severity: "blocking",
              nodeId: gen.id,
              title: "可用积分不足",
              detail: `本次探索预计消耗 ${quoteResult.cost} 积分，当前可用 ${service.usage.available} 积分（还差 ${shortfall} 积分）。`,
              impact: "充值积分或减少方向数后即可运行。",
              action: { kind: "top_up_credits", label: "去充值积分" },
            });
          }
        }
      }
    } else {
      modelLabel = aiConfig.model || "自定义 API";
      immediateCredits = null;
    }
  }

  // 7. Build step-by-step execution plan (generate + ordered downstream).
  const genBlocked = issues.some((i) => i.severity === "blocking");
  steps.push({
    nodeId: gen.id,
    kind: "generate",
    label: `探索 ${dirCount} 个方向`,
    status: hasReusableGen ? "reusable" : genBlocked ? "blocked" : "ready",
    dependsOn: upstreamIds,
    credits: immediateCredits,
    costNote: hasReusableGen
      ? "复用当前有效方向（0 积分）"
      : immediateCredits === 0
        ? "本机生成（0 积分）"
        : immediateCredits !== null
          ? `预计 ${immediateCredits} 积分`
          : aiConfig.platform
            ? "待刷新报价"
            : "按自配 API 计费",
    outboundAssetIds,
    summary: hasReusableGen
      ? `已有 ${gen.directions?.length ?? 0} 个有效方向，可直接选稿`
      : `将生成 ${dirCount} 个方向${outboundAssetIds.length ? `，发送 ${outboundAssetIds.length} 张已连接图片` : "，纯文字探索"}`,
  });

  let hasDeferredQuotes = false;
  const downstreamOrdered = ordered.filter((id) => downstreamIds.includes(id));
  for (const id of downstreamOrdered) {
    const node = byId.get(id);
    if (!node) continue;
    const deps = edges
      .filter((e) => e.to === id && allIdSet.has(e.from))
      .map((e) => e.from);
    if (node.kind === "mockup") {
      const fixedDir = node.upstreamDirectionLabel;
      const needsPick = !fixedDir && dirCount > 1 && !hasReusableGen;
      steps.push({
        nodeId: node.id,
        kind: node.kind,
        label: stepLabel(node),
        status: needsPick ? "deferred" : "ready",
        dependsOn: deps,
        credits: 0,
        costNote: "本地预览（0 积分），付费增强另行确认",
        outboundAssetIds: [],
        summary: fixedDir
          ? `绑定 ${fixedDir} 稿进行本地样机预览`
          : needsPick
            ? "待上游选稿/精修完成后生成本地样机预览"
            : "上游就绪后自动完成本地样机预览",
      });
    } else if (node.kind === "edit") {
      hasDeferredQuotes = true;
      const hasNote = Boolean(node.note?.trim());
      steps.push({
        nodeId: node.id,
        kind: node.kind,
        label: stepLabel(node),
        status: hasReusableGen && !hasNote ? "needs_decision" : "deferred",
        dependsOn: deps,
        credits: null,
        costNote: "选稿后报价",
        outboundAssetIds: [],
        summary: hasNote
          ? `选定方向后按「${node.note!.trim().slice(0, 18)}」精修`
          : "探索完成后请选稿并填写精修要求",
      });
    } else {
      hasDeferredQuotes = true;
      steps.push({
        nodeId: node.id,
        kind: node.kind,
        label: stepLabel(node),
        status: "deferred",
        dependsOn: deps,
        credits: null,
        costNote: "上游就绪后报价",
        outboundAssetIds: [],
        summary: "等待上游节点完成后确认执行",
      });
    }
  }

  // If generate already has multiple directions ready and downstream needs a pick, flag decision.
  if (hasReusableGen && (gen.directions?.length ?? 0) > 1 && downstreamOrdered.length > 0) {
    const hasUnboundDownstream = downstreamOrdered.some((id) => {
      const n = byId.get(id);
      return n && (n.kind === "edit" || (n.kind === "mockup" && !n.upstreamDirectionLabel));
    });
    if (hasUnboundDownstream) {
      issues.push({
        code: "DIRECTION_PICK_REQUIRED",
        severity: "decision",
        nodeId: gen.id,
        title: "请先在画布上选定一个方向",
        detail: `探索已生成 ${gen.directions!.length} 个方向，下游步骤需要明确基于哪一稿继续。`,
        impact: "选定方向后才会继续精修或上样机，系统不会替你默认选 A。",
        action: { kind: "pick_direction", label: "去选稿", nodeId: gen.id },
      });
    }
  }

  const canStart = !issues.some((i) => i.severity === "blocking") && !hasCycle;
  return {
    entryNodeId,
    generateId: gen.id,
    branchOptions,
    scope: { upstreamIds, downstreamIds, allNodeIds, hasCycle },
    issues,
    steps,
    quotes: {
      immediateCredits,
      hasDeferredQuotes,
      availableCredits: service?.usage ? service.usage.available : null,
      isUnlimited: isUnlimitedCredits(service?.usage?.available),
      isLocalOnly: !aiConfig.enabled,
      missingPlatformQuote,
      modelLabel,
    },
    inputFingerprint: computeInputFingerprint(allNodeIds, nodes, edges, aiConfig),
    canStart,
  };
}
