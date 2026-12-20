import assert from "node:assert/strict";
import test from "node:test";
import { parseCreativePlan } from "../src/core/creativePlan.ts";

const empty = { hasImages: false, hasTask: false };
const images = { hasImages: true, hasTask: false, imageCount: 2 };
const active = { ...images, hasTask: true };

test("只搭流程和直接探索都拆出三个方向并在选定后接手提袋", () => {
  const draft = parseCreativePlan("只搭流程，保留主体，生成三个插画方向，选好后印在手提袋上", {
    ...images,
    imageCount: 1,
  })!;
  assert.equal(draft.draft, true);
  assert.equal(draft.prompt, "保留主体，生成三个插画方向");
  const direct = parseCreativePlan(
    "保留第一张图的主体，参考第二张图的蓝天和装饰，出三个方形图案，我选一个印在手提袋上",
    images,
  )!;
  assert.equal(direct.main, 0);
  assert.equal(direct.draft, false);
  for (const plan of [draft, direct]) {
    assert.equal(plan.intent, "explore");
    assert.equal(plan.count, 3);
    assert.equal(plan.scene, "tote_bag");
    assert.equal(plan.mode, "visual");
    assert.doesNotMatch(plan.prompt, /选|手提袋/);
  }
});

test("助手把选稿后的手提袋留给下游，不把样机写进插画提示词", () => {
  const brief = "保留紫色和黄色两只小羊，参考第二张图的蓝天和装饰，先出三个方形图案";
  const plan = parseCreativePlan(brief + "，我选一个印在手提袋上。", images)!;
  assert.equal(plan.intent, "explore");
  assert.equal(plan.main, 0);
  assert.equal(plan.count, 3);
  assert.equal(plan.ratio, "1:1");
  assert.equal(plan.prompt, brief);
  assert.equal(plan.scene, "tote_bag");
  assert.equal(plan.direction, undefined);
  assert.equal(plan.mode, "visual");
  assert.equal(plan.draft, false);
  const en = parseCreativePlan(
    "Use image 2 as the subject, generate three different square designs then print on a tote bag",
    images,
  )!;
  assert.equal(en.main, 1);
  assert.equal(en.scene, "tote_bag");
  assert.equal(en.count, 3);
  assert.doesNotMatch(en.prompt, /tote/);
});

test("图序号和主体数量不改变方向数量，明确的素材角色优先", () => {
  const p = parseCreativePlan(
    "第二张作为主图，第一张只参考风格，保留两只羊，生成三个不同的设计方向，选好后做成手提袋样机",
    images,
  )!;
  assert.equal(p.count, 3);
  assert.equal(p.main, 1);
  assert.equal(p.scene, "tote_bag");
  assert.equal(parseCreativePlan("参考第一张的配色，生成两版", images)?.main, 1);
  assert.equal(parseCreativePlan("图二为主，图一参考，出两版", images)?.main, 1);
  assert.equal(parseCreativePlan("都只作为风格参考，做海报", images)?.main, null);
  assert.equal(parseCreativePlan("参考第二张，保留两只羊，生成插画", images)?.count, 1);
  assert.equal(parseCreativePlan("保留这两只小羊，做三版", images)?.main, undefined);
});

test("海报锁定文案不参与工作流解析，无字与样机分开判断", () => {
  const brief = "生成两张活动海报，标题「手提袋样机」，地点上海，时间 10 月 8 号，比例 3：4";
  const p = parseCreativePlan(brief + "，然后做咖啡杯样机", empty)!;
  assert.equal(p.intent, "explore");
  assert.equal(p.prompt, brief);
  assert.equal(p.ratio, "3:4");
  assert.equal(p.mode, "poster");
  assert.equal(p.scene, "coffee_cup");
  assert.equal(parseCreativePlan("画海报底图，不要文字", empty)?.mode, "visual");
  assert.equal(parseCreativePlan("生成产品图 4:5", empty)?.ratio, "4:5");
  assert.equal(parseCreativePlan("画一张湖面上的白船插画", empty)?.count, 1);
  assert.equal(parseCreativePlan("生成一张咖啡杯商品图", active)?.scene, undefined);
  assert.equal(parseCreativePlan("生成15张插画", empty)?.count, 15);
  assert.equal(parseCreativePlan("先帮我搭一个商品图流程，先别生成", empty)?.draft, true);
  assert.equal(parseCreativePlan("另起一套海报，先不要生图", active)?.fresh, true);
});

test("已有稿件走本地样机，追加与换场景分开", () => {
  for (const [text, scene] of [
    ["制作样机", "lightbox"],
    ["把这张印在手提袋上", "tote_bag"],
    ["再来一个杯子", "coffee_cup"],
    ["选 B 做手机屏幕样机", "phone_screen"],
    ["做一张海报墙样机", "street_wall"],
    ["放到杂志封面上", "magazine"],
    ["Put it on a mug", "coffee_cup"],
  ]) {
    const plan = parseCreativePlan(text!, active)!;
    assert.equal(plan.intent, "mockup", text);
    assert.equal(plan.scene, scene, text);
    assert.equal(plan.replace, false);
  }
  assert.equal(parseCreativePlan("换成杯子", active)?.replace, true);
  assert.equal(parseCreativePlan("把手提袋换成咖啡杯", active)?.scene, "coffee_cup");
  assert.equal(parseCreativePlan("把这个手提袋放在桌上", active)?.intent, "edit");
  assert.equal(parseCreativePlan("第二版做成手提袋", active)?.direction, 1);
  assert.equal(parseCreativePlan("延展横竖版尺寸", active), null);
  assert.equal(parseCreativePlan("第一版做系列延展", active), null);
});

test("编辑、选稿、重试和任务控制只引用当前任务", () => {
  assert.equal(parseCreativePlan("保留主体不变，把背景换成海边", images)?.intent, "edit");
  assert.equal(parseCreativePlan("第二版再可爱一点", active)?.intent, "edit");
  assert.equal(parseCreativePlan("第二版再可爱一点", active)?.direction, 1);
  assert.equal(parseCreativePlan("我选 B", active)?.intent, "pick");
  assert.equal(parseCreativePlan("我选择B", active)?.direction, 1);
  assert.equal(parseCreativePlan("Use B", active)?.direction, 1);
  assert.equal(parseCreativePlan("选第三版", active)?.direction, 2);
  assert.equal(parseCreativePlan("重试 B 方向", active)?.intent, "retry");
  assert.equal(parseCreativePlan("重试 B 方向", active)?.direction, 1);
  assert.equal(parseCreativePlan("停止任务", active)?.intent, "stop");
  assert.equal(parseCreativePlan("继续生成", active)?.intent, "resume");
  assert.equal(parseCreativePlan("撤销", active)?.intent, "undo");
  assert.equal(parseCreativePlan("选 B", empty), null);
});

test("不劫持咨询、闲聊、已有工具与英文关键词的子串", () => {
  for (const text of [
    "你好",
    "请问怎么制作一张海报",
    "这张图片适合做什么？",
    "这套设计有什么建议",
    "从主图提取配色",
    "保存为技法",
    "创建参考组",
    "/提取色板",
    "生成变量矩阵",
    "定位到探索节点",
    "连接主图和探索节点",
    "How do I design a poster?",
    "credit",
    "posterior",
    "redesigning",
    "makeup",
  ])
    assert.equal(parseCreativePlan(text, active), null, text);
});

test("继续已选方向时识别简写数量", () => {
  assert.equal(parseCreativePlan("这个方向不错，再做三个", active)?.count, 3);
});
