import assert from "node:assert/strict";
import test from "node:test";
import { createAssistantMessageEventStream } from "@mariozechner/pi-ai";
import { buildCanvasSnapshot } from "../src/core/assistantAgent.ts";
import type { CanvasEdge, CanvasNode, TechniqueItem } from "../src/core/types.ts";
import { runChatAgent } from "../server/harness/chatAgent.ts";

const mockCandidate = {
  url: "https://openrouter.ai/api/v1",
  key: "or-test-key",
  model: "google/gemini-2.5-flash",
  provider: "OpenRouter",
  units: 1,
  jsonSchema: false,
};

function makeAssistantMessage(content: unknown[], stopReason: "toolUse" | "stop" = "toolUse") {
  return {
    role: "assistant" as const,
    content,
    api: "openai-completions" as const,
    provider: "openrouter" as const,
    model: mockCandidate.model,
    usage: {
      input: 10,
      output: 10,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: 20,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    },
    stopReason,
    timestamp: Date.now(),
  };
}

function scriptedStream(responses: ReturnType<typeof makeAssistantMessage>[]) {
  let idx = 0;
  return () => {
    const stream = createAssistantMessageEventStream();
    const msg = responses[Math.min(idx++, responses.length - 1)]!;
    queueMicrotask(() => {
      stream.push({ type: "done", reason: msg.stopReason, message: msg as never });
      stream.end(msg as never);
    });
    return stream;
  };
}

test("buildCanvasSnapshot strips base64 image payloads and excludes disabled/group nodes", () => {
  const nodes: CanvasNode[] = [
    {
      id: 1,
      kind: "asset",
      x: 0,
      y: 0,
      width: 240,
      name: "香薰瓶主图",
      image: "data:image/png;base64,VERY_SECRET_RAW_PIXELS",
      analyzedColors: ["#EFE6D8", "#2B2622"],
    },
    {
      id: 2,
      kind: "generate",
      x: 320,
      y: 0,
      width: 400,
      status: "ready",
      directions: [
        {
          id: "d1",
          label: "A",
          concept: "暖沙极简",
          rationale: "光影干净",
          artwork: {
            mode: "visual",
            ratio: "1:1",
            colors: ["#191918", "#EEEEEC", "#D9B99B"],
            bg: "#191918",
            fg: "#EEEEEC",
            accent: "#D9B99B",
            layout: "hero",
            title: "",
            sub: "",
            cta: "",
            badge: "",
            image: "data:image/png;base64,ANOTHER_SECRET",
          },
        },
      ],
    },
    { id: 3, kind: "asset", x: 0, y: 300, width: 240, name: "已禁用", disabled: true },
  ];
  const edges: CanvasEdge[] = [
    { from: 1, to: 2 },
    { from: 3, to: 2 },
  ];
  const techniques: TechniqueItem[] = [
    {
      id: "tech-1",
      name: "暖沙棚拍",
      description: "纯视觉",
      badge: "视觉配方",
      mode: "visual",
      ratio: "1:1",
      layouts: [],
      tags: ["极简"],
      colors: ["#EFE6D8"],
      lockColor: "#EFE6D8",
    },
  ];

  const snapshot = buildCanvasSnapshot(nodes, edges, [1, 3], [1], techniques);
  const serialized = JSON.stringify(snapshot);
  assert.equal(serialized.includes("VERY_SECRET_RAW_PIXELS"), false);
  assert.equal(serialized.includes("ANOTHER_SECRET"), false);
  assert.deepEqual(
    snapshot.nodes.map((n) => n.id),
    [1, 2],
  );
  assert.equal(snapshot.nodes[0]?.hasImage, true);
  assert.equal(snapshot.nodes[1]?.directionCount, 1);
  assert.deepEqual(snapshot.edges, [{ from: 1, to: 2 }]);
  assert.deepEqual(snapshot.selectedIds, [1]);
  assert.deepEqual(snapshot.mentionedIds, [1]);
  assert.equal(snapshot.techniques.length, 1);
});

test("runChatAgent runs multi-step tool loop, records trace, and queues validated canvas actions", async () => {
  const snapshot = buildCanvasSnapshot(
    [
      {
        id: 10,
        kind: "asset",
        x: 0,
        y: 0,
        width: 240,
        name: "陶瓷香薰瓶",
        image: "data:image/png;base64,AAA",
      },
    ],
    [],
    [10],
    [10],
    [],
  );

  const streamFn = scriptedStream([
    makeAssistantMessage(
      [
        {
          type: "toolCall",
          id: "call-1",
          name: "inspect_node",
          arguments: { nodeId: 10 },
        },
      ],
      "toolUse",
    ),
    makeAssistantMessage(
      [
        {
          type: "toolCall",
          id: "call-2",
          name: "queue_extract_palette",
          arguments: { nodeId: 10 },
        },
        {
          type: "toolCall",
          id: "call-3",
          name: "queue_visual_explore",
          arguments: {
            prompt: "基于陶瓷香薰瓶生成暖沙清晨光影商品主图",
            targetNodeIds: [10],
          },
        },
      ],
      "toolUse",
    ),
    makeAssistantMessage(
      [
        {
          type: "text",
          text: "我已先从「陶瓷香薰瓶」提取了独立色板，并为你准备好了暖沙清晨光影的纯视觉探索链路。",
        },
      ],
      "stop",
    ),
  ]);

  const res = await runChatAgent({
    candidate: mockCandidate,
    input: {
      message: "先帮我提取这个瓶子的配色，再按清晨暖光做几组商品图",
      history: [{ role: "user", text: "我想做一组暖沙风商品图" }],
      canvas: snapshot,
      modeChoice: "auto",
    },
    streamFn: streamFn as never,
  });

  assert.equal(res.actions.length, 2);
  assert.deepEqual(res.actions[0], { type: "extract_palette", nodeId: 10 });
  assert.deepEqual(res.actions[1], {
    type: "generate_visual",
    prompt: "基于陶瓷香薰瓶生成暖沙清晨光影商品主图",
    targetNodeIds: [10],
  });
  assert.equal(res.trace.length, 3);
  assert.equal(res.trace[0]?.label, "查看画布节点");
  assert.equal(res.trace[1]?.label, "提取独立色板");
  assert.equal(res.trace[2]?.label, "准备纯视觉探索");
  assert.ok(res.reply.includes("陶瓷香薰瓶"));
});

test("runChatAgent rejects invalid target nodes inside tools instead of emitting broken actions", async () => {
  const snapshot = buildCanvasSnapshot(
    [{ id: 5, kind: "brief", x: 0, y: 0, width: 240, title: "活动文案" }],
    [],
    [5],
    [],
    [],
  );

  const streamFn = scriptedStream([
    makeAssistantMessage(
      [
        {
          type: "toolCall",
          id: "call-invalid",
          name: "queue_create_series",
          arguments: { sourceNodeId: 5 },
        },
      ],
      "toolUse",
    ),
    makeAssistantMessage(
      [
        {
          type: "text",
          text: "当前只选中了需求节点，请先生成一组探索稿件后再做系列尺寸延展。",
        },
      ],
      "stop",
    ),
  ]);

  const res = await runChatAgent({
    candidate: mockCandidate,
    input: {
      message: "帮我延展成多尺寸系列",
      canvas: snapshot,
    },
    streamFn: streamFn as never,
  });

  assert.equal(res.actions.length, 0);
  assert.ok(res.reply.includes("需求节点"));
});
