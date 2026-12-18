import assert from "node:assert/strict";
import test from "node:test";
import {
  applyTriggerReplacement,
  ASSISTANT_SKILLS,
  ASSISTANT_STARTER_CARDS,
  detectActiveTrigger,
  filterAssistantSkills,
  filterMentionableNodes,
  filterTechniques,
  formatNodeMentionLabel,
} from "../src/core/assistantSkills.ts";
import type { CanvasNode, TechniqueItem } from "../src/core/types.ts";

test("detectActiveTrigger matches @, /, # at start or after whitespace", () => {
  assert.deepEqual(detectActiveTrigger("@主图", 3), {
    trigger: "@",
    query: "主图",
    start: 0,
    end: 3,
  });

  assert.deepEqual(detectActiveTrigger("请帮我 /延展", 7), {
    trigger: "/",
    query: "延展",
    start: 4,
    end: 7,
  });

  assert.deepEqual(detectActiveTrigger("套用 #暖沙", 6), {
    trigger: "#",
    query: "暖沙",
    start: 3,
    end: 6,
  });

  // Trigger right after bare symbol
  assert.deepEqual(detectActiveTrigger("/", 1), {
    trigger: "/",
    query: "",
    start: 0,
    end: 1,
  });
});

test("detectActiveTrigger ignores mid-word symbols like emails and URLs", () => {
  assert.equal(detectActiveTrigger("hello@example.com", 10), null);
  assert.equal(detectActiveTrigger("https://app.flora.ai/projects", 29), null);
  assert.equal(detectActiveTrigger("color#fff", 9), null);
  assert.equal(detectActiveTrigger("@主图 后面已经加空格", 11), null);
});

test("applyTriggerReplacement replaces active slice cleanly", () => {
  const text = "基于 @主图 生成海报";
  const match = detectActiveTrigger(text, 6);
  assert.ok(match);

  const cleared = applyTriggerReplacement(text, match, "");
  assert.equal(cleared.nextText, "基于  生成海报");
  assert.equal(cleared.nextCaret, 3);

  const replaced = applyTriggerReplacement("请用 /海报", detectActiveTrigger("请用 /海报", 6)!, "/海报排版");
  assert.equal(replaced.nextText, "请用 /海报排版 ");
  assert.equal(replaced.nextCaret, 9);
});

test("filterMentionableNodes excludes disabled nodes and group sections", () => {
  const nodes: CanvasNode[] = [
    { id: 1, kind: "asset", x: 0, y: 0, width: 240, name: "香薰瓶主图" },
    { id: 2, kind: "brief", x: 0, y: 0, width: 240, title: "秋季咖啡市集" },
    { id: 3, kind: "asset", x: 0, y: 0, width: 240, name: "已禁用参考", disabled: true },
    { id: 4, kind: "groupSection" as CanvasNode["kind"], x: 0, y: 0, width: 400, name: "分组" },
  ];

  const all = filterMentionableNodes(nodes, "");
  assert.deepEqual(
    all.map((n) => n.id),
    [1, 2],
  );

  const byName = filterMentionableNodes(nodes, "香薰");
  assert.deepEqual(
    byName.map((n) => n.id),
    [1],
  );
  assert.equal(formatNodeMentionLabel(nodes[0]!), "主图 · 香薰瓶主图");
});

test("filterAssistantSkills matches Chinese and English keywords", () => {
  assert.equal(filterAssistantSkills("").length, ASSISTANT_SKILLS.length);
  assert.ok(filterAssistantSkills("尺寸").some((s) => s.id === "series"));
  assert.ok(filterAssistantSkills("palette").some((s) => s.id === "palette"));
  assert.ok(filterAssistantSkills("矩阵").some((s) => s.id === "matrix"));
});

test("filterTechniques matches by name, badge, description, and tags", () => {
  const techniques: TechniqueItem[] = [
    {
      id: "t1",
      name: "暖沙极简商品图",
      description: "纯视觉配方 · 柔光棚拍",
      badge: "视觉配方",
      mode: "visual",
      ratio: "1:1",
      layouts: [],
      tags: ["极简", "棚拍"],
      colors: ["#F2EDE4", "#22201E"],
      lockColor: "#22201E",
    },
    {
      id: "t2",
      name: "潮流展览海报",
      description: "海报配方 · 大图沉浸",
      badge: "海报配方",
      mode: "poster",
      ratio: "3:4",
      layouts: ["大图沉浸"],
      tags: ["高对比"],
      colors: ["#111110", "#FF6B5B"],
      lockColor: "#FF6B5B",
    },
  ];

  assert.deepEqual(
    filterTechniques(techniques, "棚拍").map((t) => t.id),
    ["t1"],
  );
  assert.deepEqual(
    filterTechniques(techniques, "海报").map((t) => t.id),
    ["t2"],
  );
});

test("starter cards reference valid skill ids when action is skill", () => {
  const skillIds = new Set(ASSISTANT_SKILLS.map((s) => s.id));
  for (const card of ASSISTANT_STARTER_CARDS) {
    if (card.action === "skill") {
      assert.ok(card.skillId && skillIds.has(card.skillId), `invalid skillId on ${card.id}`);
    }
  }
});
