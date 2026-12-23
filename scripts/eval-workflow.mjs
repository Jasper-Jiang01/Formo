// Explicit opt-in. Only synthetic briefs and repository preview JPEGs go to chat/completions.
import "../tests/source.mjs";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { buildCatalog } from "../server/catalog.ts";
import { prepareChat, responseFormat, validatedContent } from "../server/prompts/v1.ts";
import { adaptChatPayload } from "../src/core/ai/providerAdapters.ts";
import { workflowRequest } from "../src/core/workflowRouting.ts";
import { decodeWorkflow } from "../src/core/ai/workflowTask.ts";
const { assembleWorkflow } = await import("../src/store/creativeGraph.ts");

const cases = [
  ["sheep", "我想要一个小绵羊的各种风格，包括3d，扁平，贴纸风"],
  ["illustration", "画一只坐在咖啡杯里的猫，背景有一排手提袋，只要一张无字插画，不做样机"],
  ["poster", "做一张3:4音乐节海报，标题「回声」，日期6月18日，按钮「立即购票」"],
  ["product", "我会上传一张香水瓶照片，瓶子和标签保持原样，仅替换背景为雪地，出两版电商主图"],
  ["roles", "图1只提取配色，图2做主图保留产品原貌，图3只参考构图和光影，做一张无字产品图"],
  ["brand", "海獭品牌图标，先精修，再分别做咖啡杯和帆布袋样机"],
  ["material", "设计一个星形徽章，完成后换成玻璃材质，再放到杂志样机上"],
  ["texture", "图一做主图，图二只借用材质纹理，不要转换材质，也不要做样机，做一张无字视觉"],
  ["mix", "做一张树叶图标，从原稿并行做金属和木质两个材质版本，再把这两个成品混搭"],
  [
    "english",
    "Create two 4:5 posters for a jazz club. Headline “Blue Hour”. Show each on a street wall.",
  ],
  ["empty", "再高级一点"],
  ["video", "请交付一段15秒的产品旋转视频，要有背景音乐，输出MP4"],
  ["negative", "只用文字生成，不要主图，不要参考图。画一只鲸鱼，水彩、版画、像素三种画风各一张。"],
  ["variation", "给我一个小狐狸头像，接着基于它出变体，挑一个变体再精修"],
  ["vision", "保留雪山照片为主图，另一张只取配色，做无字风景插画", ["poppy", "alps"]],
  ["lighting", "以鲜花照片为主图，只从另一张借构图和光影，出一张无字插画", ["alps", "poppy"]],
  ["reverse", "雪山做主图，用花朵的色彩重新表现它。只做一张无字封面。", ["alps", "poppy"]],
  ["trade", "独立书店 / 开业邀请函 / 9:16 / 主标题「春分」/ 一版 / 手机屏幕样机"],
  ["single", "复古手绘风的柠檬汽水贴纸，只有一张，不要文字和样机"],
  ["pair", "海龟吉祥物，分别画成水墨风和像素风，各出一版。选定一版后再做帆布袋样机。"],
  ["hints", "帮我优化一下，想要更有质感"],
  ["branch", "给茶馆画个无字印章，原稿直接上咖啡杯，另外把原稿精修后展示在灯箱上"],
];

// Expectations describe edges, independent of coordinates, node IDs and sibling order.
// ? means an optional input, # marks a style-specific reference, @ binds a mockup.
const plain = ["visual", 1, ""];
const tones = "1>palette palette>generate";
const expected = {
  sheep: [
    "visual",
    3,
    "1>main? 2>reference#1? 3>reference#2? 4>reference#3?",
    null,
    "3D,扁平,贴纸",
  ],
  illustration: plain,
  poster: ["poster", 1, "", "3:4"],
  product: ["visual", 2, "1>main"],
  roles: [
    "visual",
    1,
    tones +
      " 2>main 3>dna:composition 3>dna:lighting dna>generate:composition dna>generate:lighting",
  ],
  brand: ["visual", 1, "generate>edit edit>coffee_cup edit>tote_bag"],
  material: ["visual", 1, "generate>glass glass>magazine"],
  texture: ["visual", 1, "1>main 2>dna:material dna>generate:material"],
  mix: ["visual", 1, "generate>chrome generate>wood chrome>mix wood>mix"],
  english: ["poster", 2, "generate>street_wall@A generate>street_wall@B", "4:5"],
  empty: "goal",
  video: "unsupported",
  negative: ["visual", 3, "", null, "水彩,版画,像素"],
  variation: ["visual", 1, "generate>mutation mutation>edit"],
  vision: ["visual", 1, tones + " 2>main"],
  lighting: [
    "visual",
    1,
    "1>dna:composition 1>dna:lighting dna>generate:composition dna>generate:lighting 2>main",
  ],
  reverse: ["visual", 1, "1>main 2>palette palette>generate"],
  trade: ["poster", 1, "generate>phone_screen", "9:16"],
  single: plain,
  pair: ["visual", 2, "1>main? 2>reference#1? 3>reference#2? generate>tote_bag", null, "水墨,像素"],
  hints: "goal",
  branch: ["visual", 1, "generate>coffee_cup generate>edit edit>lightbox"],
};
function describeGraph({ nodes, edges }, images) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const gen = nodes.find((n) => n.kind === "generate");
  const name = (n) => n.materialSettings?.preset ?? n.mockup?.sceneId ?? n.kind;
  let slotError = null;
  let roleError = null;
  const actual = edges
    .map((e) => {
      const from = byId.get(e.from),
        to = byId.get(e.to);
      if (e.workflowSlot && images.length && images[e.workflowSlot - 1]?.id !== from.id)
        slotError = "素材编号错位";
      if (e.imageRole && to !== gen) roleError = "素材没有直连探索";
      const target = e.imageRole ?? name(to);
      const suffix =
        (e.dimension ? ":" + e.dimension : "") +
        (e.styleIndex == null ? "" : "#" + (e.styleIndex + 1)) +
        (e.optionalInput ? "?" : "") +
        (to.mockup && to.upstreamDirectionLabel ? "@" + to.upstreamDirectionLabel : "");
      return (e.workflowSlot ?? name(from)) + ">" + target + suffix;
    })
    .sort();
  const visited = new Set(edges.flatMap((e) => [e.from, e.to]));
  const mockups = nodes
    .filter((n) => n.mockup)
    .map((n) => ({
      sceneId: n.mockup.sceneId,
      direction: n.upstreamDirectionLabel ?? null,
    }))
    .sort((a, b) => (a.sceneId + (a.direction ?? "")).localeCompare(b.sceneId + (b.direction ?? "")));
  const summary = {
    mode: gen?.mode ?? null,
    count: gen?.directionCount ?? null,
    ratio: gen?.ratio ?? null,
    styles: gen?.styleDirections ?? null,
    axis: gen?.exploreDimension ?? null,
    divergence: gen?.divergence ?? null,
    protectProduct: gen?.productProtectionMode ?? null,
    nodeCount: nodes.length,
    visitedCount: visited.size,
    edgeCount: edges.length,
    duplicateEdges: actual.length !== new Set(actual).size,
    directionsCount: gen?.directions?.length ?? 0,
    mockups,
    edges: actual,
  };
  const description = [
    gen?.mode,
    gen?.directionCount,
    gen?.ratio,
    gen?.styleDirections?.join(","),
    ...actual,
  ]
    .filter(Boolean)
    .join(" ");
  return { summary, description, slotError, roleError };
}

function verifyGraph(id, state, images) {
  const { summary, description, slotError, roleError } = describeGraph(state, images);
  if (slotError) return { ok: false, error: slotError, summary, description };
  if (roleError) return { ok: false, error: roleError, summary, description };
  const [mode, count, wires, ratio, styles] = expected[id] instanceof Array ? expected[id] : [];
  const wanted = ("brief>generate " + wires).trim().split(" ").sort();
  if (
    summary.mode !== mode ||
    summary.count !== count ||
    (ratio && summary.ratio !== ratio) ||
    summary.styles?.join(",") !== styles ||
    summary.edges.join() !== wanted.join() ||
    summary.visitedCount !== summary.nodeCount ||
    summary.directionsCount ||
    !summary.axis ||
    (["roles", "product"].includes(id) && summary.protectProduct !== "ai_preserve")
  ) {
    return { ok: false, error: "画布不符 " + description, summary, description };
  }
  return { ok: true, summary, description };
}

const [, , action, run, ...args] = process.argv;
const mini = args.includes("--mini");
const select = args.filter((arg) => arg !== "--mini");
if (!["--live", "--replay"].includes(action) || !/^[a-z0-9-]+$/.test(run ?? ""))
  throw new Error("指定 --live 或 --replay 及批次名，例如 --replay baseline");
const dir = "eval-out/workflow-" + run;
mkdirSync(dir, { recursive: true });
const { catalog, plans } = buildCatalog(process.env);
const fatalErrorPattern = /ModelNotOpen|方舟 HTTP (401|403|404|429)|fetch failed|ECONN|ENOTFOUND/;
const digestFiles = [
  "scripts/eval-workflow.mjs",
  "src/core/ai/workflowTask.ts",
  "src/core/ai/workflowSteps.ts",
  "src/core/workflowRouting.ts",
  "src/store/creativeGraph.ts",
  "server/prompts/v1.ts",
];
function fileDigests() {
  const out = {};
  for (const file of digestFiles) {
    if (existsSync(file)) {
      out[file] = createHash("sha256").update(readFileSync(file)).digest("hex").slice(0, 12);
    }
  }
  return out;
}
async function chat(task, plan) {
  const provider = plans.get(catalog.balanced[task]?.version)?.primary;
  if (provider?.url !== "https://ark.cn-beijing.volces.com/api/v3")
    throw new Error("需要项目配置的方舟规划模型");
  // Override only this test request. Never change the product catalog or fall back to Lite.
  const model = mini ? "doubao-seed-2-0-mini-260428" : provider.model;
  const body = adaptChatPayload(provider.url, { ...plan.payload, model }).body;
  if (provider.jsonSchema) body.response_format = responseFormat(plan.schema);
  const response = await fetch(provider.url + "/chat/completions", {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(60000),
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + provider.key },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error("方舟 HTTP " + response.status + " " + (error.error?.code ?? ""));
  }
  const answer = await response.json();
  return {
    model: answer.model,
    input: answer.usage?.prompt_tokens,
    output: answer.usage?.completion_tokens,
    cached: answer.usage?.prompt_tokens_details?.cached_tokens,
    tokens: answer.usage?.total_tokens,
    content: answer.choices[0].message.content,
  };
}

async function check([id, text, photos = []]) {
  const startedAt = Date.now();
  const task = photos.length ? "vision" : "plan";
  const record = {
    id,
    task,
    photos: photos.length,
    status: "pending",
    stage: null,
    error: null,
    model: null,
    input: null,
    output: null,
    cached: null,
    tokens: null,
    durationMs: 0,
    clarify: null,
    graph: null,
    description: null,
  };
  try {
    const input = workflowRequest(text, photos.length, 4);
    if (photos.length)
      input.images = photos.map(
        (name) =>
          "data:image/jpeg;base64," +
          readFileSync("public-assets/website/previews/" + name + ".jpg", "base64"),
      );
    const plan = prepareChat(task, input, "balanced");
    const file = dir + "/" + id + ".json";
    if (action === "--live" && existsSync(file)) throw new Error("已有记录，请更换批次名");
    record.stage = "http";
    const result =
      action === "--live" ? await chat(task, plan) : JSON.parse(readFileSync(file, "utf8"));
    record.model = result.model ?? null;
    record.input = result.input ?? null;
    record.output = result.output ?? null;
    record.cached = result.cached ?? null;
    record.tokens = result.tokens ?? null;
    if (action === "--live") writeFileSync(file, JSON.stringify(result), { flag: "wx" });
    record.stage = "validate";
    const valid = validatedContent(plan, result.content);
    if (!valid) {
      record.status = "validation_error";
      record.error = "校验拒绝 " + result.content;
      return record;
    }
    record.stage = "decode";
    const parsed = JSON.parse(valid);
    const decoded = decodeWorkflow(input, parsed);
    if ("clarify" in decoded) {
      record.clarify = {
        reason: parsed.workflow?.clarify ?? null,
        message: decoded.clarify,
      };
      if (parsed.workflow?.clarify !== expected[id]) {
        record.status = "clarify_mismatch";
        record.error = decoded.clarify;
        return record;
      }
      record.status = "pass";
      record.description = decoded.clarify;
      return record;
    }
    record.rawModel = {
      axis: parsed.workflow?.axis ?? null,
      protectProduct: parsed.workflow?.protectProduct ?? null,
    };
    record.stage = "assemble";
    const brief = { id: 1, kind: "brief", x: 0, y: 0, width: 320, text };
    const images = photos.map((_, i) => ({
      id: i + 2,
      kind: "asset",
      x: -600,
      y: i * 600,
      width: 320,
      image: input.images[i],
    }));
    const state = { nodes: [brief, ...images], edges: [], aiConfig: {} };
    const ctx = {
      get: () => state,
      set: (patch) => Object.assign(state, patch),
      pushHistory: () => ({}),
    };
    assembleWorkflow(
      ctx,
      decoded,
      text,
      images.map((n) => n.id),
      { brief },
    );
    record.stage = "verify";
    const verdict = verifyGraph(id, state, images);
    record.graph = verdict.summary;
    record.description = verdict.description;
    if (!verdict.ok) {
      record.status = "graph_mismatch";
      record.error = verdict.error;
      return record;
    }
    record.status = "pass";
    return record;
  } catch (error) {
    record.status =
      record.stage === "http"
        ? "http_error"
        : record.stage === "decode"
          ? "decode_error"
          : record.stage === "assemble"
            ? "assemble_error"
            : "error";
    record.error = [error.message, error.cause?.code].filter(Boolean).join(" ");
    return record;
  } finally {
    record.durationMs = Date.now() - startedAt;
  }
}
const queue = cases.filter(([id]) => !select.length || select.includes(id));
if (!queue.length || select.some((id) => !cases.some((c) => c[0] === id)))
  throw new Error("未知案例");
const total = queue.length;
let passed = 0;
let aborted = false;
const results = [];
await Promise.all(
  Array.from({ length: 2 }, async () => {
    while (queue.length && !aborted) {
      const item = queue.shift();
      const record = await check(item);
      results.push(record);
      if (record.status === "pass") {
        console.log("PASS", record.id, record.description);
        passed++;
      } else {
        console.error(record.id, record.error);
        process.exitCode = 1;
        if (action === "--live" && record.stage === "http" && fatalErrorPattern.test(record.error ?? "")) {
          aborted = true;
          console.error("检测到权限/配额/网络错误，提前终止剩余队列");
        }
      }
    }
  }),
);
const order = new Map(cases.map(([id], index) => [id, index]));
results.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
const summarySuffix =
  action === "--replay" ? (select.length ? "-replay-subset" : "-replay") : select.length ? "-subset" : "";
const summaryFile = "eval-out/summary-" + run + summarySuffix + ".json";
writeFileSync(
  summaryFile,
  JSON.stringify(
    {
      run,
      action,
      mini,
      timestamp: new Date().toISOString(),
      total,
      completed: results.length,
      passed,
      aborted,
      digests: fileDigests(),
      results,
    },
    null,
    2,
  ),
);
console.log("通过", passed, "/", total);
