import assert from "node:assert/strict";
import test from "node:test";
import "./source.mjs";
import { compileBriefPacket } from "../src/core/briefPacket.ts";
import { imageInstruction, visualRequest } from "../src/core/imageTask.ts";
import type { CanvasNode } from "../src/core/types.ts";

const { collectExploreInputs } = await import("../src/store/explorationPipeline.ts");

const IMG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aN1sAAAAASUVORK5CYII=";

function makeAsset(role: CanvasNode["role"] = "作为主图", id = 1): CanvasNode {
  return { id, kind: "asset", x: 0, y: 0, width: 300, name: "主图", image: IMG, role };
}

function makePalette(id = 5): CanvasNode {
  return {
    id,
    kind: "palette",
    x: 0,
    y: 300,
    width: 360,
    name: "森林剪纸",
    colors: ["#143125", "#2D6A4F", "#E09F3E", "#84C7A5", "#F4F1E8"],
    lockColor: "#E09F3E",
    lockedColors: ["#143125", "#E09F3E"],
  };
}

function makeStyle(id = 6): CanvasNode {
  return {
    id,
    kind: "style",
    x: 0,
    y: 520,
    width: 360,
    name: "复古胶片",
    images: [IMG],
    tags: ["胶片感", "柔光"],
  };
}

function makeGen(patch: Partial<CanvasNode> = {}): CanvasNode {
  return {
    id: 10,
    kind: "generate",
    x: 420,
    y: 0,
    width: 668,
    mode: "poster",
    ratio: "3:4",
    status: "idle",
    ...patch,
  };
}

interface ContractCase {
  name: string;
  brief?: Partial<CanvasNode>;
  gen?: Partial<CanvasNode>;
  upstreamExtras?: CanvasNode[];
  expectMode: "visual" | "poster";
  expectScope?: "background" | "subject" | "region" | "both";
  expectInstructionIncludes?: RegExp;
  expectPromptIncludes?: RegExp;
  expectPromptExcludes?: RegExp;
  expectSummaryIncludes?: RegExp;
}

const CONTRACT_CASES: ContractCase[] = [
  {
    name: "1. 仅标题写「更换背景」+ 空 lockedFacts: {}",
    brief: { title: "更换背景", text: "", lockedFacts: {} },
    upstreamExtras: [makeAsset()],
    expectMode: "visual",
    expectScope: "background",
    expectInstructionIncludes: /更换背景/,
    expectPromptIncludes: /REPLACE THE BACKGROUND ONLY/,
    expectSummaryIncludes: /纯视觉 · 仅换背景/,
  },
  {
    name: "2. 仅正文写「更换背景」",
    brief: { title: "未命名探索", text: "更换背景" },
    upstreamExtras: [makeAsset()],
    expectMode: "visual",
    expectScope: "background",
    expectInstructionIncludes: /更换背景/,
    expectPromptIncludes: /REPLACE THE BACKGROUND ONLY/,
  },
  {
    name: "3. 旧模板标题含「海报示例」+ 新正文写「更换背景」",
    brief: { title: "海报示例", text: "更换背景为清晨阳光木桌" },
    upstreamExtras: [makeAsset()],
    expectMode: "visual",
    expectScope: "background",
    expectInstructionIncludes: /更换背景为清晨阳光木桌/,
    expectPromptIncludes: /REPLACE THE BACKGROUND ONLY/,
  },
  {
    name: "4. 带附件文档 + 补充正文共同进入 rawDirective",
    brief: {
      title: "商品图优化",
      text: "更换背景为极简水泥台面",
      document: {
        name: "brief.md",
        ext: "md",
        status: "ready",
        content: "保持玻璃瓶身反光清晰，突出高级质感",
        charCount: 17,
      },
    },
    upstreamExtras: [makeAsset()],
    expectMode: "visual",
    expectScope: "background",
    expectInstructionIncludes: /保持玻璃瓶身反光清晰/,
  },
  {
    name: "5. 「更换背景」+ 连入独立色板（禁止劫持为仅换色）",
    brief: { title: "更换背景", text: "更换背景为清新室内场景" },
    upstreamExtras: [makeAsset(), makePalette()],
    expectMode: "visual",
    expectScope: "background",
    expectInstructionIncludes: /更换背景为清新室内场景/,
    expectPromptIncludes: /REPLACE THE BACKGROUND ONLY/,
    expectPromptExcludes: /Recolor Image 1 using the target color palette/,
  },
  {
    name: "6. 「更换背景」+ 连入情绪板",
    brief: { title: "换景", text: "把背景换成暖光咖啡馆" },
    upstreamExtras: [makeAsset(), makeStyle()],
    expectMode: "visual",
    expectScope: "background",
    expectInstructionIncludes: /把背景换成暖光咖啡馆/,
    expectPromptIncludes: /REPLACE THE BACKGROUND ONLY/,
  },
  {
    name: "7. 「只改主体，保持背景不变」-> scope=subject",
    brief: { title: "图标换色", text: "把图标主体改成珊瑚橙，保持背景不变" },
    upstreamExtras: [makeAsset()],
    expectMode: "visual",
    expectScope: "subject",
    expectInstructionIncludes: /珊瑚橙/,
    expectSummaryIncludes: /纯视觉 · 仅改主体/,
  },
  {
    name: "8. 「去掉路人 / 局部移除」-> scope=region + 不被色板劫持",
    brief: { title: "精修", text: "移除画面左侧的路人" },
    upstreamExtras: [makeAsset(), makePalette()],
    expectMode: "visual",
    expectScope: "region",
    expectInstructionIncludes: /移除画面左侧的路人/,
    expectPromptExcludes: /Recolor Image 1 using the target color palette/,
  },
  {
    name: "9. 明确海报模式 + 非空 lockedFacts -> poster 模式且保留锁字",
    brief: {
      title: "纸上春天",
      text: "独立出版市集海报，4月18日，杭州良渚艺术中心，按钮：免费预约",
      lockedFacts: { title: "纸上春天", cta: "免费预约" },
    },
    upstreamExtras: [makePalette()],
    expectMode: "poster",
    expectSummaryIncludes: /版式海报 · 含锁定文案/,
  },
];

for (const tc of CONTRACT_CASES) {
  test(`BriefPacket contract: ${tc.name}`, () => {
    const briefNode: CanvasNode | undefined = tc.brief
      ? { id: 2, kind: "brief", x: 0, y: 200, width: 360, ...tc.brief }
      : undefined;
    const genNode = makeGen(tc.gen);
    const upstream = [...(briefNode ? [briefNode] : []), ...(tc.upstreamExtras ?? [])];
    const allNodes = [...upstream, genNode];
    const edges = upstream.map((u) => ({ from: u.id, to: genNode.id }));

    // 1. Direct compileBriefPacket (used by retryDirectionSlot & UI preview)
    const packet = compileBriefPacket(briefNode, genNode, upstream);
    assert.equal(packet.mode, tc.expectMode);
    if (tc.expectScope) assert.equal(packet.scope, tc.expectScope);
    if (tc.expectInstructionIncludes) {
      assert.match(packet.visualInstruction, tc.expectInstructionIncludes);
    }
    if (tc.expectSummaryIncludes) {
      assert.match(packet.intentSummary, tc.expectSummaryIncludes);
    }

    // 2. First-run collectExploreInputs must match compileBriefPacket 100%
    const collected = collectExploreInputs(allNodes, edges, genNode, new Map());
    assert.equal(collected.ok, true);
    if (collected.ok) {
      assert.equal(collected.data.resolvedMode, packet.mode);
      assert.equal(collected.data.scope, packet.scope);
      assert.equal(collected.data.instruction, packet.visualInstruction);
      assert.equal(collected.data.briefPacket.rawDirective, packet.rawDirective);
    }

    // 3. Final prompt contract when visual mode has a primary image
    if (packet.isVisual && packet.main) {
      const pal = upstream.find((n) => n.kind === "palette");
      const req = visualRequest(packet.visualInstruction, 0, "clean", 1, { scope: packet.scope });
      const prompt = imageInstruction(req, packet.scope, true, 0, {
        paletteColors: pal?.colors,
        paletteName: pal?.name,
      });
      if (tc.expectPromptIncludes) assert.match(prompt, tc.expectPromptIncludes);
      if (tc.expectPromptExcludes) assert.doesNotMatch(prompt, tc.expectPromptExcludes);
      // Core directive must never disappear from the final prompt
      if (tc.expectInstructionIncludes) assert.match(prompt, tc.expectInstructionIncludes);
    }
  });
}
