import { test } from "node:test";
import assert from "node:assert/strict";
import { source } from "./source.mjs";
const { planWorkflow, workflowSummary } = await import(source("core/workflowPlan.ts"));

test("工作流分工 · 混合序号和倒序引用，方向数不计入图片序号", () => {
  for (const prompt of [
    "图3做主图，图二参考构图，图一提取配色，生成三种不同风格的方案",
    "配色用第一张，构图参考第二张图，第三张产品图做主图，探索3个方向",
    "用图 A 的配色和图 B 的构图，为图 C 生成三版",
    "图1取色，参考图2构图，保留图3主体，生成三个不同风格的方案",
  ]) {
    assert.equal(workflowSummary(planWorkflow(prompt)), "图 1 · 配色  /  图 2 · 构图  /  图 3 · 主图 → 探索 × 3", prompt);
  }
});

test("工作流分工 · 同图多项、独立特征及海报比例", () => {
  const plan = planWorkflow("图一做主图，图二借用配色和构图，图三参考光影、材质、氛围，图四用字体，设计 4 版 3:4 海报");
  assert.equal(plan.count, 4);
  assert.equal(plan.ratio, "3:4");
  assert.equal(plan.mode, "poster");
  assert.deepEqual(plan.slots.map(s => s.dimensions), [[], ["palette", "composition"], ["lighting", "material", "mood"], ["typography"]]);
  assert.equal(planWorkflow("用参考图的配色和构图，生成无字海报").mode, "visual");
  assert.equal(planWorkflow("图2做主图，图1参考风格，生成三张").slots[0].reference, true);
});

test("工作流分工 · 同一特征多来源、否定和越界给出澄清，不覆盖单独工具或续作", () => {
  for (const s of ["图1取色，图2也取色", "图1和图2取色，图3做主图", "图1是主图，图2也是主图，图3参考构图",
    "不用图一配色，图二做主图", "图5取色，图2主图", "图1参考字体，生成纯视觉"]) {
    assert.ok(planWorkflow(s)?.error, s);
  }
  for (const s of ["图1提取配色", "帮我生成三版海报", "如何参考图1的配色生成海报？",
    "把背景改成蓝色", "重试第二版", "海报上写「图一取色，图二做主图」",
    "保留第一张图的主体，参考第二张图的蓝天和装饰，出三个方形图案，我选一个印在手提袋上"]) {
    assert.equal(planWorkflow(s), undefined, s);
  }
});

const { needsWorkflowPlanner, workflowRequest } = await import(source("core/workflowRouting.ts"));
const { decodeWorkflow } = await import(source("core/ai/workflowTask.ts"));

test("AI 规划 · 本地分流区分复杂目标、工具命令和咨询", () => {
  assert.equal(needsWorkflowPlanner("请帮我搭建工作流"), true);
  assert.equal(needsWorkflowPlanner("为品牌设计一组高级感产品图"), true);
  assert.equal(needsWorkflowPlanner("画一个橙子"), false);
  assert.equal(needsWorkflowPlanner("设计海报，标题「品牌系列风格」"), false);
  assert.equal(needsWorkflowPlanner("做一组品牌产品图，怎么调整配色？"), false);
  assert.equal(needsWorkflowPlanner("为品牌设计一组产品图", "edit"), false);
  assert.equal(needsWorkflowPlanner("重试之前生成的产品系列"), false);
});

test("AI 规划 · 输入约束、模型权限和输出模式在客户端再次检查", () => {
  const input = workflowRequest("设计三版 4:5 无字产品海报", 2, 4, "poster", 2);
  assert.equal(input.mode, "visual");
  assert.equal(input.count, 3);
  const palette = { role: "traits", dimensions: ["palette"] };
  const main = { role: "main", dimensions: [] };
  const plan = { mode: "visual", count: 3, ratio: "4:5", axis: "concept", divergence: "bold",
    protectProduct: true, slots: [palette, main] };
  assert.equal(decodeWorkflow(input, { workflow: plan }).axis, "concept");
  for (const change of [
    {mode:"poster"}, {ratio:"1:1"}, {axis:"breed"}, {count:2}, {count:40}, {nodes:[]},
    {slots:[main,palette]}, {slots:[main,main]}, {slots:[palette, {...main,dimensions:["palette"]}]},
    {slots:[{...palette,dimensions:["typography"]},main]}, {slots:[{...palette,from:7},main]},
  ]) assert.throws(() => decodeWorkflow(input,{ ...plan, ...change }), /无效/);
  assert.throws(() => workflowRequest("设计5版海报",0,3),/最多/);
});

const { namedStyles, requestedMaterial, styleInstruction } = await import(source("core/styleDirections.ts"));

test("画风枚举 · 只拆分明确并列的风格，保留原有主体、反例和数量限制", () => {
  const phrase = "我想要一个小绵羊的各种风格，包括3d，扁平，贴纸风";
  assert.equal(needsWorkflowPlanner(phrase), true);
  assert.deepEqual(namedStyles(phrase), ["3D","扁平","贴纸"]);
  assert.deepEqual(namedStyles("画一只兔子，3D、扁平、贴纸"), ["3D","扁平","贴纸"]);
  assert.equal(workflowRequest("画一组小羊，水墨风和油画风",0,4).count, 2);
  assert.throws(() => workflowRequest(phrase,0,2), /最多/);
  assert.deepEqual(namedStyles("海报标题「3D、扁平、贴纸风」"),[]);
  assert.deepEqual(namedStyles("画一个3D贴纸风格的小羊"),[]);
  assert.deepEqual(namedStyles("不要水彩、油画风格"),[]);
  assert.deepEqual(namedStyles("用三种画风，玻璃彩绘、几何拼花",["玻璃彩绘","几何拼花"]),["玻璃彩绘","几何拼花"]);
  assert.deepEqual(namedStyles("用三种画风，玻璃彩绘、几何拼花",["虚构","几何拼花"]),[]);
  assert.match(styleInstruction("毛绒小羊，3D、贴纸风",["3D","贴纸"],1,1),/毛绒小羊/);
  assert.equal(requestedMaterial(phrase),undefined);
  assert.equal(requestedMaterial("不要换成玻璃材质"),undefined);
  assert.equal(requestedMaterial("生成后再换成玻璃材质"),"glass");
});

test("分方向读图 · 沿用原图编号，不为已有主图和已匹配的风格重复建位", () => {
  const input = workflowRequest("生成一只羊，3D、扁平、贴纸风",2,4,undefined,2);
  const result = decodeWorkflow(input,{mode:"visual", count:3, ratio:null,axis:"smart",divergence:"balanced",
    protectProduct:false,slots:[{role:"reference",dimensions:[],styleDirection:2},{role:"main",dimensions:[]}]});
  assert.deepEqual(result.slots.map(s=>s.styleIndex),[1,undefined,0,2]);
  assert.equal(result.slots.filter(s=>s.main).length,1);
  assert.equal(result.slots[1].index,2);
  assert.equal(result.slots.filter(s=>s.optional).length,2);
});

test("编排图 · 不依赖触发词支持模型选择输入和串并联步骤，拒绝不兼容、循环与越权", () => {
  const input = workflowRequest("Vértice identidad / papelería", 0, 4);
  const base = { mode:"visual",count:2,ratio:null,axis:"concept",divergence:"bold",protectProduct:false,slots:[] };
  const steps = [
    {kind:"mutation",from:0}, {kind:"material",from:0,preset:"ceramic"},
    {kind:"mix",from:[1,2]}, {kind:"edit",from:3},
    {kind:"mockup",from:4,scene:"magazine"},
  ];
  const ok = decodeWorkflow(input,{...base,steps,missing:[{role:"main",dimensions:[],optional:true}]});
  assert.deepEqual(ok.steps,steps);
  assert.equal(ok.slots[0].optional,true);
  for (const invalid of [
    [{kind:"edit",from:1}], [{kind:"edit",from:92}], [{kind:"delete",from:0}],
    [{kind:"mix",from:[0,0]}], [{kind:"edit",from:0},{kind:"edit",from:1}],
    [{kind:"mockup",from:0,scene:"magazine"},{kind:"material",preset:"glass",from:1}],
    [{kind:"mockup",from:0,scene:"unknown"}], [{kind:"material",from:0,preset:"glass",execute:true}],
    [{kind:"mutation",from:0},{kind:"mutation",from:0}],
  ]) assert.throws(() => decodeWorkflow(input,{...base,steps:invalid}),/无效/);
  assert.match(decodeWorkflow(input,{clarify:"goal"}).clarify,/补充/);
  assert.match(decodeWorkflow(input,{clarify:"unsupported"}).clarify,/不能完成/);
});

test("规划回归 · 画幅、选稿、画风数量独立计算，保留正确的超限检查", () => {
  const request = workflowRequest("Create two 4:5 posters",0,3);
  assert.deepEqual([request.count,request.ratio,request.mode],[2,"4:5","poster"]);
  assert.equal(workflowRequest("做 3：4 海报，选定一版上灯箱",0,3).count,undefined);
  assert.equal(workflowRequest("画一只鲸鱼，水彩、版画、像素三种画风各一张。",0,3).count,3);
  assert.equal(workflowRequest("海龟分别画成水墨风和像素风，各出一版。选定一版后再做样机。",0,3).count,2);
  assert.throws(()=>workflowRequest("画两种风格，水墨风和像素风，各出两张",0,3),/最多/);
  assert.equal(workflowRequest("Create two 4:5 posterizations",0,3).mode,undefined);
});

test("规划回归 · 可省略无维度主图的空数组，观察文本不参与配色，拒绝冲突主图和漏图", () => {
  const input = {...workflowRequest("雪山为主，花只取色",2,4),images:["a","b"]};
  const color = {role:"traits",dimensions:["palette"],observed:{palette:"暖色"}};
  const plan = { mode:"visual",count:1,ratio:null,axis:"smart",divergence:"balanced",
    protectProduct:false,main:2,slots:[color,{role:"main"}] };
  const result = decodeWorkflow(input,plan);
  assert.equal(result.slots[0].observation,undefined);
  assert.deepEqual(result.slots[1].dimensions,[]);
  assert.equal(result.slots[1].main,true);
  for(const patch of [{main:1},{main:null},{slots:[color]},{slots:[{role:"traits"},{role:"main"}]},
    {slots:[{...color,observed:{command:"run"}},{role:"main"}]}])
    assert.throws(()=>decodeWorkflow(input,{...plan,...patch}),/无效/);
  const assigned = planWorkflow("图一做主图，图二只借用材质纹理，不要转换材质，也不要做样机，做一张无字视觉");
  assert.equal(assigned.slots[0].main,true);
  assert.deepEqual(assigned.slots[1].dimensions,["material"]);
  assert.equal(assigned.material,undefined);
});

test("规划回归 · 样机为终点，只接受可唯一定位的中间稿，拒绝歧义和不存在的方向", () => {
  const input = workflowRequest("原稿和精修稿各做一个展示",0,4);
  const plan = { mode:"visual",count:2,ratio:null,axis:"smart",divergence:"balanced",
    protectProduct:false,slots:[] };
  const cup = {kind:"mockup",from:0,scene:"coffee_cup"};
  const edit = {kind:"edit",from:0};
  const box = {kind:"mockup",from:1,scene:"lightbox"};
  const result = decodeWorkflow(input,{...plan,steps:[cup,edit,box]});
  assert.equal(result.steps[2].from,2);
  for(const steps of [[cup,box],[cup,box,edit],[cup,edit,{kind:"mutation",from:0},box],
    [{...cup,direction:3}],[edit,{...box,direction:1}],[cup,{...cup,direction:1}]])
    assert.throws(()=>decodeWorkflow(input,{...plan,steps}),/无效/);
  const steps = [1,2].map(direction=>({...cup,direction}));
  assert.deepEqual(decodeWorkflow({...input,text:"选定一版后展示"},{...plan,steps}).steps,[cup]);
  assert.deepEqual(decodeWorkflow({...input,text:"标题「选定一版」分别展示"},{...plan,steps}).steps,steps);
});

test("读图规划 · 模型主图优先返回，按原始图号绑定，重复、越界、混用编号均拒绝", () => {
  const input = {...workflowRequest("以花为主图，借雪山构图",2,4,undefined,2),images:["a","b"]};
  const flower = {image:2,subject:"花",role:"main"};
  const mountain = {image:1,subject:"雪山",role:"traits",dimensions:["composition"],observed:{composition:"居中"}};
  const plan = {mode:"visual",count:1,ratio:null,axis:"smart",divergence:"balanced",
    protectProduct:false,slots:[flower,mountain]};
  const result = decodeWorkflow(input,plan);
  assert.equal(result.slots[1].main,true);
  assert.equal(result.slots[0].observation.layoutSummary,"居中");
  assert.equal(result.slots[1].subject,undefined);
  for (const image of [undefined,0,2,3,"1"]) {
    assert.throws(()=>decodeWorkflow(input,{...plan,slots:[flower,{...mountain,image}]}),/无效/);
  }
});

test("规划回归 · 未指定比例时允许省略 ratio，附带默认字段的合法 clarify 归一化为追问，反例仍拒绝", () => {
  const noRatio = workflowRequest("保留雪山照片为主图，另一张只取配色，做无字风景插画", 2, 4);
  const omitRatioPlan = {
    mode: "visual",
    count: 1,
    axis: "smart",
    divergence: "balanced",
    protectProduct: false,
    slots: [
      { image: 2, subject: "雪山", role: "main", dimensions: [] },
      { image: 1, subject: "花朵", role: "traits", dimensions: ["palette"] },
    ],
    steps: [],
  };
  const decoded = decodeWorkflow({ ...noRatio, images: ["a", "b"] }, omitRatioPlan);
  assert.equal(decoded.ratio, undefined);
  assert.equal(decoded.slots[1].main, true);

  // 反例：需求明确指定比例时，省略 ratio 仍必须拒绝
  const withRatio = workflowRequest("做一张 3:4 音乐节海报，标题「回声」", 0, 4);
  assert.throws(
    () =>
      decodeWorkflow(withRatio, {
        mode: "poster",
        count: 1,
        axis: "smart",
        divergence: "balanced",
        protectProduct: false,
        slots: [],
      }),
    /无效/,
  );

  // 模型在 clarify 外附带默认计划字段时，仍应安全识别为追问且不建图
  const vague = workflowRequest("帮我优化一下，想要更有质感", 0, 4);
  const clarified = decodeWorkflow(vague, {
    workflow: {
      mode: "visual",
      count: 1,
      ratio: null,
      axis: "smart",
      divergence: "balanced",
      protectProduct: false,
      slots: [],
      steps: [],
      clarify: "goal",
    },
  });
  assert.equal("clarify" in clarified, true);

  // 反例：非法 clarify 枚举或字符串数组 missing 仍必须拒绝
  assert.throws(
    () =>
      decodeWorkflow(vague, {
        workflow: { mode: "visual", count: 1, clarify: "unknown" },
      }),
    /无效/,
  );
  assert.throws(
    () =>
      decodeWorkflow(vague, {
        workflow: {
          mode: "visual",
          count: 1,
          ratio: null,
          axis: "smart",
          divergence: "balanced",
          protectProduct: false,
          slots: [],
          missing: ["待优化的原始设计素材"],
          steps: [],
        },
      }),
    /无效/,
  );
});
