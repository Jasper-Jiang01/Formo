// Offline regression checks for the React canvas. Run via npm test.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { setImmediate as tick } from "node:timers/promises";
import { source } from "./source.mjs";
const replace = (key, value) =>
  Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
function storage() {
  const data = new Map();
  return {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k),
  };
}
replace("localStorage", storage());
replace("sessionStorage", storage());
replace("indexedDB", undefined);
const calls = [];
const reply = (obj) => Response.json({ choices: [{ message: { content: JSON.stringify(obj) } }] });
let respond;
replace("fetch", async (_url, init) => {
  const request = JSON.parse(init.body);
  calls.push(request);
  return respond(request);
});
const { useCanvasStore: S } = await import(source("store/canvasStore.ts"));
const { buildRecipeFile } = await import(source("core/recipe.ts"));
const { renderArtworkSvg } = await import(source("core/posterSvg.ts"));
const { contrastRatio } = await import(source("features/exploration/colorUtils.ts"));
const { saveWorkspaceToIndexedDb, loadWorkspaceFromIndexedDb } = await import(
  source("core/persistence.ts")
);
const state = S.getState;
const initial = S.getInitialState();
const find = (id) => state().nodes.find((n) => n.id === id);
const gen = () => find(6);
function patch(id, fields) {
  S.setState({ nodes: state().nodes.map((n) => (n.id === id ? { ...n, ...fields } : n)) });
}
function cloud(images = false) {
  S.setState({
    aiConfig: {
      ...initial.aiConfig,
      enabled: true,
      baseUrl: "https://offline.invalid/v1",
      apiKey: "fixture",
      model: "mock-chat",
      imageModel: images ? "mock-image" : "",
    },
  });
}
const workspace = (savedAt, nodes = initial.nodes) => ({
  schema: "altera.workspace.v1",
  nodes,
  edges: nodes.length ? initial.edges : [],
  techniques: initial.techniques,
  projectName: "测试",
  savedAt,
});
beforeEach(() => {
  S.setState(initial, true);
  calls.length = 0;
  replace("localStorage", storage());
  replace("indexedDB", undefined);
  respond = (req) =>
    req.endpointPath === "/images/generations"
      ? Response.json({
          data: [{ b64_json: Buffer.from("image-" + calls.length).toString("base64") }],
        })
      : reply({ directions: ["A", "B", "C"].map((concept) => ({ concept })) });
});
test("C1 对照 · 本地运行不发请求，锁定标题原样保留", async () => {
  await state().runExplore(6);
  assert.equal(calls.length, 0);
  assert.ok(gen().directions.every((d) => d.artwork.title === find(1).lockedFacts.title));
});
test("C2 对照 · 导出配方剔除节点文案、原图和备注", () => {
  const json = JSON.stringify(buildRecipeFile("模板", state().nodes, state().edges));
  assert.ok(![find(1).text, find(2).image, gen().note].some((x) => json.includes(x)));
});
test("R01 生成后撤销不应回到无人执行的 running", async () => {
  const before = gen().status;
  await state().runExplore(6);
  state().undo();
  assert.equal(gen().status, before);
});
test("R02 在途请求不应把后来改过需求的节点标为最新", async () => {
  cloud();
  const task = state().runExplore(6);
  state().updateNode(1, { title: "新版", lockedFacts: { title: "新版" } });
  await task;
  assert.ok(
    gen().stale || gen().directions.every((d) => d.artwork.title === "新版"),
    "旧标题为 " + gen().directions[0].artwork.title + "，结束状态为 " + gen().status,
  );
});
test("R03 参考拆解期间新增的节点不能消失", async () => {
  cloud();
  respond = () => reply({ paletteName: "测试", moodTags: ["新标签"] });
  const task = state().decomposeAsset(2);
  const id = state().addNode("brief");
  await task;
  assert.equal(find(id)?.kind, "brief");
});
test("R04 云端待更新时保留已生成的原图版本", async () => {
  cloud(true);
  patch(6, { mode: "visual" });
  await state().runExplore(6);
  const before = gen().directions[0].artwork.image;
  assert.notEqual(before, find(2).image);
  state().updateNode(4, { name: "新色板名" });
  assert.equal(gen().directions[0].artwork.image, before);
});
test("R05 删除需求应使旧结果失效或重算", async () => {
  cloud();
  state().selectNode(1);
  state().deleteSelected();
  await tick();
  assert.ok(gen().stale || !gen().directions[0].artwork.title, "仍以 ready 展示旧需求");
});
test("R06 技法卡脱敏后不能保留原始指令", () => {
  const phrase = "仅供离线核验的客户代号ALPHA";
  state().selectNode(null);
  state().quickExploreFromPrompt(phrase);
  state().saveCurrentAsTechnique(state().selectedIds[0]);
  assert.ok(!JSON.stringify(state().techniques[0]).includes(phrase));
});
test("R07 只套用技法不应自动请求云端生成", async () => {
  cloud(true);
  state().applyTechnique(state().techniques[0].id);
  await tick();
  assert.deepEqual(
    calls.map((c) => c.endpointPath),
    [],
  );
});
test("R08 仅作参考的原图不应直接入稿", async () => {
  patch(2, { role: "只作参考", image: "data:image/png;base64,QUJD" });
  patch(6, { mode: "visual" });
  await state().runExplore(6);
  assert.notEqual(gen().directions[0].artwork.image, find(2).image);
  assert.match(state().toast, /需要主图/);
});
test("本地自动刷新缺少主图时保持安静，手动修图只提示用途，补齐后可继续生成", async () => {
  S.setState({ edges: [{ from: 2, to: 6 }], toast: null });
  patch(2, { role: "只作参考", dimensions: ["palette"] });
  patch(6, { note: "把杯子改成红色，背景不变", mode: "visual", status: "idle", directions: [] });
  await state().runExplore(6, "automatic");
  assert.equal(state().toast, null);
  assert.equal(gen().status, "idle");
  await state().runExplore(6);
  assert.match(state().toast, /作为主图/);
  assert.doesNotMatch(state().toast, /重试|混搭|积分/);
  assert.equal(gen().lastRunMeta, undefined);
  assert.equal(gen().directions.length, 0);
  patch(2, { role: "作为主图" });
  await state().runExplore(6);
  assert.equal(gen().status, "ready");
  assert.equal(gen().directions[0].artwork.image, find(2).image);
  assert.equal(calls.length, 0);
});
test("平台离线且仅有文字或情绪板时保留旧稿，提供重新连接入口", async () => {
  const meta = { engine: "local", model: "old" };
  const previous = gen().directions;
  patch(6, { status: "stale", stale: true, mode: "visual", lastRunMeta: meta });
  for (const note of ["湖边的风", ""]) {
    S.setState({ edges: note ? [] : [{ from: 3, to: 6 }], toast: null });
    patch(6, { note });
    await state().runExplore(6, "automatic");
    assert.equal(state().toast, null);
    await state().runExplore(6);
    assert.match(state().toast, /平台生图暂不可用/);
    assert.equal(gen().directions, previous);
    assert.equal(gen().lastRunMeta, meta);
    assert.equal(gen().status, "stale");
  }
  assert.equal(state().toastAction.label, "重新连接平台");
  assert.equal(state().settingsOpen, false);
  assert.equal(state().aiConfig.enabled, false);
  assert.equal(calls.length, 0);
});
test("登录服务断网时保留 AI 原图，重连恢复模型且不自动生成", async (t) => {
  const requests = [];
  const error = "无法解析登录服务域名（ENOTFOUND），请检查服务端 DNS";
  const edit = { model: "fixture", provider: "mock", version: "v1", units: 4 };
  t.mock.method(globalThis, "fetch", async (url) => {
    requests.push(url);
    return requests.length === 1 ? Response.json({ error }, { status: 503 }) : Response.json({
      catalog: { fast: {}, balanced: { edit }, high: {} },
      maxTask: 40, usage: { available: 40 }, authRequired: true, authenticated: true,
    });
  });
  S.setState({ edges: [{ from: 2, to: 6 }] });
  patch(2, { role: "作为主图" });
  const previous = [{ label: "A", artwork: { image: "original", isAiGeneratedImage: true } }];
  patch(6, { mode: "visual", directions: previous, status: "ready", note: "把杯子改成红色" });
  await state().refreshPlatform();
  await state().runExplore(6);
  assert.match(state().toast, /ENOTFOUND.*已保留原图/);
  assert.equal(state().toastAction.label, "重新连接平台");
  await state().toastAction.onClick();
  assert.equal(state().serviceError, undefined);
  assert.equal(state().aiConfig.imageModel, edit.model);
  assert.match(state().toast, /平台已连接/);
  assert.equal(gen().directions, previous);
  assert.deepEqual(requests, ["/api/v1/capabilities", "/api/v1/capabilities"]);
});
test("文生图可仅用关键词、配色参考或情绪板，换版也不把参考图当成底图", async () => {
  cloud(true);
  patch(2, { role: "只作参考", dimensions: ["palette"], analyzedMoodTags: ["不该借用"] });
  for (const [from, note, feature] of [
    [null, "湖边的风", "湖边的风"],
    [2, "林间薄雾", "#0D1229"],
    [3, "", "暗调氛围"],
  ]) {
    S.setState({ edges: from ? [{ from, to: 6 }] : [] });
    patch(6, { mode: "visual", note, directions: [], directionCount: 1 });
    calls.length = 0;
    await state().runExplore(6);
    assert.equal(gen().status, "ready");
    await state().retryDirectionSlot(6, 0);
    const images = calls.filter((c) => c.endpointPath === "/images/generations");
    assert.equal(images.length, 2);
    for (const { body } of images) {
      assert.equal(body.image, undefined);
      assert.ok(body.prompt.includes(feature));
      assert.doesNotMatch(body.prompt, /不该借用/);
    }
  }
});
test("恢复项目只清除旧版输入警告，保留原方向和真实失败原因", async () => {
  const warning = "视觉处理需要主图，请将一张目标素材设为「作为主图」或「已有原稿」，不消耗积分。可以点击重试，或先体验本机混搭。";
  const errorNode = (id, error, directions) => ({
    ...gen(), id, status: "error", directions, lastRunMeta: { engine: "fallback", error },
  });
  const nodes = [errorNode(6, warning, []), errorNode(7, warning, gen().directions), errorNode(8, "未返回有效图片", [])];
  await saveWorkspaceToIndexedDb({ ...workspace(10, nodes), graphVersion: 2, edges: [] });
  const restored = await loadWorkspaceFromIndexedDb();
  assert.equal(restored.nodes[0].status, "idle");
  assert.equal(restored.nodes[0].lastRunMeta, undefined);
  assert.equal(restored.nodes[1].status, "stale");
  assert.deepEqual(restored.nodes[1].directions, gen().directions);
  assert.equal(restored.nodes[2].status, "error");
  assert.equal(restored.nodes[2].lastRunMeta.error, "未返回有效图片");
});
test("R09 仅锁定模块网格时禁止使用其他骨架", async () => {
  patch(6, { layouts: ["模块网格"] });
  await state().runExplore(6);
  assert.deepEqual(
    gen().directions.map((d) => d.artwork.layout),
    ["grid", "grid", "grid"],
  );
});
test("R10 全部海报方向遵循锁定主色", async () => {
  await state().runExplore(6);
  assert.deepEqual(
    gen().directions.map((d) => d.artwork.accent),
    Array(3).fill(find(4).lockColor),
  );
});
test("R11 本地海报不应展示图标校色说明", async () => {
  await state().runExplore(6);
  const labels = gen().directions.map((d) => d.concept);
  assert.ok(
    !labels.some((x) => /色彩还原增强|主色精准重塑|暖调通透校色/.test(x)),
    labels.join(" / "),
  );
});
test("R12 画布配方导出再导入应保留比例、骨架和方向数", async () => {
  patch(6, { ratio: "16:9", layouts: ["模块网格"], directions: gen().directions.slice(0, 2) });
  const recipe = buildRecipeFile("模板", state().nodes, state().edges);
  await state().importRecipeFile(new Blob([JSON.stringify(recipe)]));
  const imported = state().nodes.find(
    (n) => n.kind === "generate" && state().selectedIds.includes(n.id),
  );
  await state().runExplore(imported.id);
  const n = find(imported.id);
  assert.deepEqual([n.ratio, n.layouts, n.directions.length], ["16:9", ["模块网格"], 2]);
});
test("R13 未知节点类型不能写入画布", async () => {
  const file = {
    schema: "altera.recipe.v1",
    nodes: [{ id: 1, kind: "unknown", x: 1, y: 1 }],
    edges: [],
  };
  const old = state().nodes.length;
  await state().importRecipeFile(new Blob([JSON.stringify(file)]));
  assert.equal(state().nodes.length, old);
});
test("R14 加载已保存的空画布应保持空白", async () => {
  await saveWorkspaceToIndexedDb(workspace(1, []));
  await state().hydrateFromStorage();
  assert.equal(state().nodes.length, 0);
});
test("R15 主存储恢复后不应回退到更旧的版本", async () => {
  await saveWorkspaceToIndexedDb(workspace(2));
  // 只模拟主库成功读到旧记录的情况。新版之前已经写入备用存储。
  replace("indexedDB", {
    open() {
      const req = {
        result: {
          close() {},
          transaction() {
            return {
              objectStore() {
                return {
                  get() {
                    const r = { result: workspace(1) };
                    queueMicrotask(() => r.onsuccess());
                    return r;
                  },
                };
              },
            };
          },
        },
      };
      queueMicrotask(() => req.onsuccess());
      return req;
    },
  });
  assert.equal((await loadWorkspaceFromIndexedDb()).savedAt, 2);
});
test("R16 加载中断的任务不应复原成运行中", async () => {
  patch(6, { status: "running", runMessage: "处理中" });
  await saveWorkspaceToIndexedDb(workspace(1, state().nodes));
  S.setState(initial, true);
  await state().hydrateFromStorage();
  assert.notEqual(gen().status, "running");
});
test("R17 一张生图失败时应记录局部失败原因", async () => {
  cloud(true);
  patch(6, { mode: "visual" });
  const normal = respond;
  let index = 0;
  respond = (req) =>
    req.endpointPath === "/images/generations" && ++index === 2
      ? Response.json({ error: "图B失败" }, { status: 500 })
      : normal(req);
  await state().runExplore(6);
  assert.equal(gen().directions.filter((d) => d.artwork.isAiGeneratedImage).length, 2);
  assert.match(gen().lastRunMeta?.error || "", /图B失败/);
});
test("R18 已有 AI 图时单版重试应改变该版画面", async () => {
  cloud(true);
  patch(6, { mode: "visual" });
  await state().runExplore(6);
  const before = renderArtworkSvg(gen().directions[0].artwork);
  await state().retryDirectionSlot(6, 0);
  assert.notEqual(renderArtworkSvg(gen().directions[0].artwork), before);
});
test("R19 副标题按实际透明度与白底合成后的对比度应达到 4.5", () => {
  const svg = renderArtworkSvg({
    ...gen().directions[0].artwork,
    image: undefined,
    bg: "#FFFFFF",
    fg: "#767676",
  });
  const sub = svg.match(/<text data-layer="sub"[^>]+>/)[0];
  const hex = sub.match(/fill="(#[A-Fa-f0-9]{6})"/)[1];
  const opacity = Number(sub.match(/fill-opacity="([^"]+)"/)?.[1] ?? 1);
  const blended =
    "#" +
    hex
      .slice(1)
      .match(/../g)
      .map((c) =>
        Math.round(parseInt(c, 16) * opacity + 255 * (1 - opacity))
          .toString(16)
          .padStart(2, "0"),
      )
      .join("");
  const ratio = contrastRatio(blended, "#FFFFFF");
  assert.ok(ratio >= 4.5, blended + " 为 " + ratio.toFixed(2));
});
test("R20 横向网格海报的副标题不能被后绘制的按钮覆盖", () => {
  const svg = renderArtworkSvg({ ...gen().directions[0].artwork, ratio: "16:9", layout: "grid" });
  const subY = Number(svg.match(/data-layer="sub"[^>]+ y="(\d+)"/)[1]);
  const ctaY = Number(svg.match(/data-layer="cta"[^>]*>\s*<rect[^>]+ y="(\d+)"/)[1]);
  assert.ok(subY < ctaY, "副标题基线 " + subY + "，按钮上缘 " + ctaY);
});
test("R21 本地排队的自动刷新不能因切换配置而变成云端请求", async () => {
  state().selectIdea(1, "城市观星");
  cloud();
  await new Promise((r) => setTimeout(r, 350));
  assert.equal(calls.length, 0);
});
test("R22 拆解另一张参考图不能让同一探索同时接入两套色板和情绪板", async () => {
  cloud();
  const id = state().addNode("asset");
  patch(id, { image: "/moon.png", analyzedColors: ["#FFFFFF"], analyzedLock: "#FFFFFF" });
  state().connectNodes(id, 6);
  await state().decomposeAsset(id);
  const counts = ["palette", "style"].map(
    (kind) => state().edges.filter((e) => e.to === 6 && find(e.from)?.kind === kind).length,
  );
  assert.deepEqual(counts, [1, 1]);
});
test("R23 打开另一方向再取消，应保留之前已手改的编辑稿", () => {
  patch(7, { artwork: { ...find(7).artwork, title: "已确认手稿" } });
  state().adoptToEdit(6, 0);
  state().closeEditor();
  assert.equal(find(7).artwork.title, "已确认手稿");
});
test("R24 套用已保存的技法时，历史私有备注不应进入模型请求", async () => {
  patch(6, { note: "测试用私有备注XYZ" });
  state().saveCurrentAsTechnique(6);
  cloud();
  state().applyTechnique(state().techniques[0].id);
  await tick();
  if (!calls.length) await state().runExplore(state().selectedIds[0]);
  assert.ok(!JSON.stringify(calls).includes("测试用私有备注XYZ"));
});
test("R25 本地刷新排队期间撤销，不应在稍后丢掉重做记录", async () => {
  state().selectIdea(1, "城市观星");
  state().undo();
  assert.equal(state().future.length, 1);
  await new Promise((r) => setTimeout(r, 350));
  assert.equal(state().future.length, 1);
});

test("保存采用方向后只新增一个副本，并保留原编辑稿", () => {
  const original = find(7);
  state().adoptToEdit(6, 0);
  const pending = state().pendingEdit;
  assert.equal(state().nodes.length, 6);
  state().selectNode(null);
  state().updateNode(pending.id, { artwork: { ...pending.artwork, title: "验收新稿" } });
  const copy = state().selectedIds[0];
  assert.equal(find(copy).artwork.title, "验收新稿");
  assert.equal(
    state().edges.some((e) => e.from === 6 && e.to === copy),
    true,
  );
  assert.equal(find(7), original);
  state().undo();
  assert.equal(find(copy), undefined);
  assert.equal(find(7), original);
});

test("多个候选稿时按选区选稿，歧义时不默认导出第一份", async () => {
  const { chooseNode } = await import(source("store/graphHelpers.ts"));
  const eligible = (n) => n.kind === "edit";
  state().duplicateNode(7);
  const id = state().selectedIds[0];
  assert.equal(chooseNode(state(), eligible).id, id);
  state().setSelectedIds([7, id]);
  assert.equal(chooseNode(state(), eligible), undefined);
  state().selectNode(null);
  assert.equal(chooseNode(state(), eligible), undefined);
  assert.equal(chooseNode(state(), eligible, 7).id, 7);
});

test("配置会话密钥与接口绑定，默认不持久化", async () => {
  const { saveAiConfig, loadAiConfig } = await import(source("core/aiClient.ts"));
  const cfg = { ...initial.aiConfig, apiKey: "fixture-value" };
  assert.ok(saveAiConfig(cfg));
  assert.equal(loadAiConfig().apiKey, "fixture-value");
  const raw = localStorage.getItem("altera_v1_ai_config");
  assert.ok(!raw.includes("fixture-value"));
  localStorage.setItem(
    "altera_v1_ai_config",
    JSON.stringify({ ...JSON.parse(raw), baseUrl: "https://other.invalid" }),
  );
  assert.equal(loadAiConfig().apiKey, "");
});

test("代理只对指定供应商的精确服务地址加载对应密钥", async () => {
  const { resolveEnvApiKey } = await import("../server/modelKeys.ts");
  const env = { SILICONFLOW_API_KEY: "one", OPENAI_API_KEY: "two", ALTERA_API_KEY: "fallback" };
  assert.equal(resolveEnvApiKey("https://api.siliconflow.cn/v1", env), "one");
  assert.equal(resolveEnvApiKey("https://api.openai.com/v1", env), "two");
  for (const url of [
    "http://127.0.0.1:11434/v1",
    "https://custom.invalid/v1",
    "https://api.siliconflow.cn/v2",
  ]) {
    assert.equal(resolveEnvApiKey(url, env), "");
  }
});

test("云端请求过期后不再启动付费生图", async () => {
  cloud(true);
  patch(6, { mode: "visual" });
  let release;
  respond = () =>
    new Promise((r) => {
      release = r;
    });
  const task = state().runExplore(6);
  await tick();
  state().updateNode(1, { text: "修改后的需求" });
  release(reply({ directions: ["A", "B", "C"].map((concept) => ({ concept })) }));
  await task;
  assert.equal(calls.length, 1);
  assert.equal(gen().status, "stale");
});

test("模型规划失败时保留旧稿并停止后续生图", async () => {
  cloud(true);
  patch(6, { mode: "visual" });
  const old = gen().directions;
  respond = () => Response.json({ error: "测试故障" }, { status: 503 });
  await state().runExplore(6);
  assert.equal(gen().directions, old);
  assert.match(gen().lastRunMeta.error, /测试故障/);
  assert.equal(calls.length, 1);
});

test("配方拒绝重复编号、环、缺失端点及非数值坐标", async () => {
  const { parseRecipeJson } = await import(source("core/recipe.ts"));
  const item = { id: 1, x: 0, y: 0, kind: "generate" };
  const valid = [item, { ...item, id: 2 }];
  for (const [nodes, edges] of [
    [[item, item], []],
    [[{ ...item, ratio: 5 }], []],
    [[{ ...item, role: -1 }], []],
    [
      valid,
      [
        { from: 1, to: 2 },
        { from: 2, to: 1 },
      ],
    ],
    [valid, [{ from: 9, to: 2 }]],
    [[{ ...item, x: "x" }], []],
  ])
    assert.throws(() =>
      parseRecipeJson(JSON.stringify({ schema: "altera.recipe.v1", nodes, edges })),
    );
});

test("新工作区兼容仅支持本地备用存储的环境，写满时报告错误", async () => {
  assert.equal(await loadWorkspaceFromIndexedDb(), null);
  replace("localStorage", {
    ...storage(),
    setItem() {
      throw new Error("QuotaExceeded");
    },
  });
  await assert.rejects(saveWorkspaceToIndexedDb(workspace(1)), /QuotaExceeded/);
});

test("同页海报不会共享渐变 ID，各画幅各骨架均有按钮留白", () => {
  for (const ratio of ["1:1", "3:4", "16:9", "9:16"]) {
    for (const layout of ["hero", "grid", "split", "ticket"]) {
      const art = {
        ...gen().directions[0].artwork,
        mode: "poster",
        image: "/moon.png",
        sub: "说明",
        cta: "报名",
        ratio,
        layout,
      };
      const svg = renderArtworkSvg(art, null, "card-1");
      const other = renderArtworkSvg(art, null, "card-2");
      const references = [...svg.matchAll(/url\(#([^)]+)\)/g)];
      assert.ok(references.length);
      for (const [, id] of references) {
        assert.ok(svg.includes(`id="${id}"`));
        assert.ok(!other.includes(`id="${id}"`));
      }
      const y = Number(svg.match(/data-layer="sub"[^>]+ y="(\d+)"/)[1]);
      const button = Number(svg.match(/data-layer="cta"[^>]*>\s*<rect[^>]+ y="(\d+)"/)[1]);
      assert.ok(button - y >= 20);
    }
  }
});

const { referencePlan, boardItems, readImages } = await import(source("core/references.ts"));
const { planLayouts } = await import(source("core/directions.ts"));
const images = ["one", "two", "three"].map((name, i) => ({
  name,
  image: "/" + name + ".png",
  dimensions: [["palette", "composition", "texture"][i]],
  analyzedColors: ["#112233"],
  analyzedLayouts: ["模块网格"],
  analyzedMoodTags: ["未勾选的氛围"],
}));
test("多图导入顺序稳定，读取失败单列，画布整批撤销", async () => {
  const files = images.map((r) => ({ name: r.name, type: "image/png" }));
  const batch = await readImages(files, async (f) => {
    if (f.name === "two") throw Error();
    return { name: f.name, dataUrl: f.name };
  });
  assert.deepEqual(batch.failed, ["two"]);
  state().insertImages(batch.images, { x: 0, y: 0 }, batch.failed);
  assert.deepEqual(
    state().selectedIds.map((id) => find(id).name),
    ["one", "three"],
  );
  assert.equal(find(state().selectedIds[0]).x, 0);
  state().undo();
  assert.equal(state().nodes.length, initial.nodes.length);
});
test("情绪板支持单张参考图，跳过重复，超出的图放在旁边", () => {
  const existing = boardItems(find(3))[0];
  state().insertImages([existing, ...images, { image: "/extra.jpg" }], { boardId: 3 });
  assert.equal(boardItems(find(3)).length, 1);
  assert.equal(state().nodes.at(-1).image, "/extra.jpg");
  assert.match(state().toast, /重复/);
  state().undo();
  assert.equal(find(3).images.length, 1);
});
test("仅借色、未选维度或 Logo 不发送图像，单图标注优先于组内旧副本", () => {
  const refs = images.map((item) => ({ ...item, kind: "asset" }));
  const plan = referencePlan([
    ...refs,
    { kind: "asset", image: "off", dimensions: [] },
    { kind: "asset", image: "logo", role: "Logo" },
    { kind: "style", images: images.map((i) => i.image) },
  ]);
  assert.equal(plan.color.name, "one");
  assert.equal(plan.composition.name, "two");
  assert.deepEqual(plan.moods, []);
  assert.deepEqual(
    plan.photos.map((r) => r.image),
    ["/two.png", "/three.png"],
  );
});
test("三张图参与模型规划和单版重试，维度逐图标注，原图不会自动入稿", async () => {
  cloud();
  state().insertImages(
    images.map((r) => ({ ...r, dimensions: ["composition"] })),
    { x: 0, y: 0 },
  );
  const ids = state().selectedIds;
  S.setState({ edges: [{ from: 1, to: 6 }, ...ids.map((from) => ({ from, to: 6 }))] });
  await state().runExplore(6);
  await state().retryDirectionSlot(6, 0);
  assert.equal(calls.length, 2);
  for (const call of calls) {
    const content = call.body.messages.at(-1).content;
    assert.deepEqual(
      content.slice(1).map((r) => r.image_url.url),
      images.map((r) => r.image),
    );
    assert.match(content[0].text, /图 3 · 只作参考 · 构图/);
  }
  assert.equal(gen().directions[0].artwork.image, undefined);
});
test("底栏从整批参考建链，未选维度不发送", () => {
  state().insertImages(images, { x: 12, y: 32 });
  const ids = state().selectedIds;
  state().quickExploreFromPrompt("夏日音乐节");
  const created = find(state().selectedIds[0]);
  assert.equal(created.directions.length, 3);
  assert.ok(ids.every((id) => state().edges.some((e) => e.from === id && e.to === created.id)));
  assert.equal(created.directions[0].artwork.bg, "#112233");
  assert.equal(created.directions[0].artwork.layout, "grid");
});
test("底栏识别标题和按钮作候选，用户确认前可随需求更新", async () => {
  state().selectNode(null);
  state().quickExploreFromPrompt("做一张夏日音乐节海报，标题为夏日回声，按钮写立即购票");
  await tick();
  const created = find(state().selectedIds[0]);
  const brief = state().nodes.find((n) => n.kind === "brief" && n.id === created.id - 1);
  assert.equal(brief.title, "夏日回声");
  assert.equal(brief.lockedFacts, undefined);
  assert.equal(brief.lockedCount, 0);
  assert.equal(created.directions[0].artwork.title, "夏日回声");
  assert.equal(created.directions[0].artwork.cta, "立即购票");
  state().updateBriefText(brief.id, "海报，标题为冬日新声");
  await state().runExplore(created.id);
  assert.equal(find(created.id).directions[0].artwork.title, "冬日新声");
  assert.equal(find(created.id).directions[0].artwork.cta, "");
  assert.doesNotMatch(find(created.id).note || "", /夏日回声/);
  const { extractBriefFacts, briefSummary } = await import(source("core/briefFacts.ts"));
  assert.deepEqual(
    extractBriefFacts("12 月 19 日 19:30 · 佘山天文台集合，给第一次参加观星的人设计报名卡"),
    { sub: "12 月 19 日 19:30 · 佘山天文台" },
  );
  assert.deepEqual(extractBriefFacts("在海报上突出主视觉"), {});
  assert.equal(briefSummary("做一张夏日音乐节海报"), "夏日音乐节海报");
});
test("方向转参考不会盖住右侧已有的编辑卡", () => {
  state().promoteDirectionToAsset(6, 0);
  const created = find(state().selectedIds[0]);
  const card = find(7);
  const overlaps =
    created.x < card.x + card.width && card.x < created.x + created.width &&
    created.y < card.y + 400 && card.y < created.y + 300;
  assert.equal(overlaps, false);
});
test("取消模型读图授权保留旧稿且不发请求", async () => {
  cloud();
  const dirs = gen().directions;
  replace("document", {});
  try {
    const task = state().runExplore(6);
    assert.equal(state().approval.photos.length, 1);
    state().approval.resolve(false);
    await task;
    assert.equal(calls.length, 0);
    assert.equal(gen().directions, dirs);
    assert.equal(state().approval, null);
  } finally {
    delete globalThis.document;
  }
});
test("组合选择和取消不入历史，换版不改变已选颜色，来源快照可持久化", async () => {
  const orig = gen().directions[0];
  const before = state().past.length;
  state().setMixSelection(6, "borrow", 0);
  state().clearCrossMix();
  state().setMixSelection(6, "borrow", 0);
  state().setMixSelection(6, "keep", 1);
  assert.equal(state().past.length, before);
  await state().retryDirectionSlot(6, 0);
  assert.notEqual(gen().directions[0].artwork.bg, orig.artwork.bg);
  state().composeCrossBranchMix();
  const copy = find(state().selectedIds[0]);
  assert.equal(copy.artwork.bg, orig.artwork.bg);
  assert.equal(copy.origins.color.directionId, orig.id);
  assert.equal(copy.origins.layout.label, "B");
  assert.equal(gen().directions[0].version, 2);
  await saveWorkspaceToIndexedDb({ ...workspace(4, state().nodes), edges: state().edges });
  assert.deepEqual((await loadWorkspaceFromIndexedDb()).nodes.at(-1).origins, copy.origins);
  assert.ok(
    !JSON.stringify(buildRecipeFile("分享", state().nodes, state().edges)).includes("origins"),
  );
  state().undo();
  assert.equal(find(copy.id), undefined);
});
test("跨分支组合保留两个版本，删除来源不删除组合稿", () => {
  state().branchDirection(6, 1);
  const id = state().selectedIds[0];
  state().setMixSelection(6, "borrow", 0);
  state().setMixSelection(id, "keep", 1);
  state().composeCrossBranchMix();
  const copy = find(state().selectedIds[0]);
  assert.equal(state().edges.filter((e) => e.to === copy.id).length, 0);
  assert.equal(copy.origins.color.nodeId, 6);
  state().selectNode(id);
  state().deleteSelected();
  assert.equal(find(copy.id).origins.layout.nodeId, id);
  assert.equal(find(copy.id).origins.layout.detached, true);
  state().undo();
  assert.ok(!find(copy.id).origins.layout.detached);
});
test("模型首轮版式和解释与最终画面一致，缺失与冲突的建议让位给有效的版式", async () => {
  cloud();
  const layouts = ["split", "hero", "ticket"];
  respond = () =>
    reply({
      directions: layouts.map((layout) => ({ layout, concept: layout, rationale: layout })),
    });
  await state().runExplore(6);
  assert.deepEqual(
    gen().directions.map((d) => d.artwork.layout),
    layouts,
  );
  assert.ok(gen().directions.every((d) => d.artwork.layout === d.rationale));
  patch(6, { layouts: ["模块网格"] });
  await state().runExplore(6);
  assert.ok(gen().directions.every((d) => d.artwork.layout === "grid" && d.rationale !== "split"));
  assert.deepEqual(planLayouts(layouts, 3, [{}, { layout: "split" }, { layout: "split" }]), [
    "hero",
    "split",
    "ticket",
  ]);
});

test("评审选稿保留多选顺序，编辑稿内部备注不进入评审", async () => {
  patch(7, { reason: "内部修改指令", note: "隐私" });
  state().setSelectedIds([7, 6]);
  await state().exportReviewBoard();
  assert.deepEqual(
    state().review.map((r) => r.label),
    ["编辑 #7", "A", "B", "C"],
  );
  assert.ok(!JSON.stringify(state().review).includes("内部修改指令"));
  state().closeReview();
  assert.equal(state().review, null);
});
test("本机收藏与画布副本相互独立，重复使用不传入配方", () => {
  const board = state().addNode("style");
  state().insertImages([images[0]], { boardId: board });
  state().saveCollection(board);
  const [entry] = state().collections;
  state().deleteSelected();
  state().restoreCollection(entry.id, 10, 20);
  const copy = find(state().selectedIds[0]);
  assert.deepEqual(boardItems(copy), [images[0]]);
  state().removeCollection(entry.id);
  assert.deepEqual(boardItems(copy), [images[0]]);
  assert.ok(
    !JSON.stringify(buildRecipeFile("示例", state().nodes, state().edges)).includes("/one.png"),
  );
  assert.equal(calls.length, 0);
});
test("图片存储按内容去重，来源快照和收藏均可恢复，不转换用户文字", async () => {
  const { packWorkspace, unpackWorkspace, makeBlob } = await import(source("core/assetStorage.ts"));
  const image = "data:image/png;base64,QUJD";
  const doc = workspace(2, [
    {
      id: 9,
      kind: "edit",
      x: 0,
      y: 0,
      width: 280,
      title: image,
      artwork: { image },
      images: [image],
      origins: { color: { artwork: { image } } },
    },
  ]);
  doc.collections = [{ name: "示例", items: [{ image }] }];
  const { packed, urls } = await packWorkspace(doc);
  assert.equal(urls.size, 1);
  assert.equal(packed.workspace.nodes[0].title, image);
  assert.notEqual(packed.workspace.nodes[0].artwork.image, image);
  assert.deepEqual(
    await unpackWorkspace(packed, new Map([[packed.keys[0], makeBlob(image)]])),
    doc,
  );
  await assert.rejects(unpackWorkspace(packed, new Map()), /缺失/);
});
test("12 套版式组合保留锁定长标题和文本图层，复制 SVG 不带画布选择器", async () => {
  const { editableSvg } = await import(source("core/exportImage.ts"));
  const title = "夏日音乐节与独立创作者的城市夜间音乐派对";
  for (const typography of ["display", "compact", "balanced"]) {
    for (const layout of ["grid", "hero", "ticket", "split"]) {
      const art = { ...gen().directions[0].artwork, title, layout, typography, image: undefined };
      const svg = await editableSvg(art);
      assert.ok(svg.includes('id="altera-title"'));
      assert.ok(!svg.includes("data-layer="));
      assert.ok(svg.replace(/<[^>]+>/g, "").includes(title));
      if (layout === "split") assert.ok(svg.includes("<tspan"));
    }
  }
});
test("配方往返保留排版风格且不接受任意字符串", async () => {
  const { parseRecipeJson, decodeConfiguration } = await import(source("core/recipe.ts"));
  patch(6, { typography: "compact" });
  const recipe = buildRecipeFile("示例", state().nodes, state().edges);
  assert.equal(
    decodeConfiguration(parseRecipeJson(JSON.stringify(recipe)).nodes.find((n) => n.id === 6))
      .typography,
    "compact",
  );
  recipe.nodes[0].typography = "private";
  assert.throws(() => parseRecipeJson(JSON.stringify(recipe)));
});

test("自动构图建议只影响顺序，单独换版优先选择其他稿未用的版式", async () => {
  patch(2, { analyzedLayouts: ["模块网格", "杂志分栏"] });
  patch(6, { layouts: undefined, directionCount: 3 });
  await state().runExplore(6);
  const layouts = () => gen().directions.map((d) => d.artwork.layout);
  assert.deepEqual(layouts(), ["grid", "split", "hero"]);
  cloud();
  respond = () => reply({ directions: [{ layout: "split", concept: "分栏", rationale: "分栏" }] });
  await state().retryDirectionSlot(6, 0);
  assert.deepEqual(layouts(), ["ticket", "split", "hero"]);
  assert.doesNotMatch(gen().directions[0].concept, /分栏/);
  patch(6, { layouts: ["票面分区", "杂志分栏", "大图沉浸"] });
  await state().retryDirectionSlot(6, 0);
  assert.equal(new Set(layouts()).size, 3);
});

test("规划和换版仅发送勾选的图片，原稿不会被同图的其他用途隐藏", async () => {
  cloud();
  const source = "/main.png";
  const plan = referencePlan([
    { kind: "asset", image: source, role: "Logo" },
    { kind: "asset", image: source, role: "已有原稿" },
  ]);
  assert.equal(plan.photos[0].required, true);
  const s2 = state().addNode("style");
  const s3 = state().addNode("style");
  patch(3, { images: ["/one"] });
  patch(s2, { images: ["/two"] });
  patch(s3, { images: ["/three"] });
  S.setState({
    edges: [
      { from: 3, to: 6 },
      { from: s2, to: 6 },
      { from: s3, to: 6 },
      { from: 1, to: 6 },
    ],
  });
  for (const run of [() => state().runExplore(6), () => state().retryDirectionSlot(6, 0)]) {
    replace("document", {});
    try {
      const task = run();
      assert.equal(state().approval.photos.length, 3);
      state().approval.resolve(true, [0, 2]);
      delete globalThis.document;
      await task;
      assert.deepEqual(
        calls
          .at(-1)
          .body.messages.at(-1)
          .content.slice(1)
          .map((r) => r.image_url.url),
        ["/one", "/three"],
      );
    } finally {
      delete globalThis.document;
    }
  }
});
test("组合快捷入口先预览，取消不落稿也不增加撤销历史", () => {
  const before = state().nodes;
  state().adoptToEdit(6);
  assert.equal(state().pendingEdit, null);
  assert.equal(state().crossMix.color.label, "A");
  assert.equal(state().crossMix.layout.label, "B");
  state().clearCrossMix();
  assert.equal(state().nodes, before);
  assert.equal(state().past.length, 0);
});

const { composePixels, suggestedAdjustments } = await import(source("core/pixelEdit.ts"));
const { resolveTask, editScope, requestedColor } = await import(source("core/imageTask.ts"));
const { generateImageWithAi } = await import(source("core/aiClient.ts"));
const { inferExploreMode } = await import(source("store/graphHelpers.ts"));
const imagePng = "data:image/png;base64,QQ==";
test("修图词、否定语义和画布文字分开处理", () => {
  for (const request of [
    "把杯子改成红色，背景不变",
    "把这张图调亮一点",
    "只改主体，背景不动，不加字",
    "修图，只改主体，背景不动，不要文字",
    "仅改产品颜色，标题不变",
  ]) {
    assert.equal(resolveTask(request), "edit", request);
    assert.equal(inferExploreMode({ text: request }, { mode: "poster" }), "visual", request);
  }
  for (const request of [
    "海报不要文字",
    "只要图不加字",
    "纯视觉，无文字",
    "poster without text",
    "不要做海报",
  ]) {
    assert.equal(inferExploreMode({ text: request }, { mode: "poster" }), "visual", request);
  }
  assert.equal(resolveTask("给海报增加标题"), "poster");
  assert.equal(resolveTask("给产品做一张活动报名卡", "auto", true), "poster");
  assert.equal(resolveTask("画一张海滩插画"), "visual");
  assert.equal(resolveTask("不加字", "poster"), "visual");
  assert.equal(resolveTask("多种风格"), "style");
  assert.equal(editScope("别动背景，只改杯子", "background"), "subject");
  assert.equal(editScope("主体保持不变，更换背景"), "background");
  assert.equal(requestedColor("保持蓝色背景，杯子改成红色"), "#EF4444");
});
test("单图与编辑稿都先预览修图，原稿没有任何副作用", () => {
  cloud(true);
  patch(2, { role: "只作参考" });
  for (const id of [2, 7, 6]) {
    if (id === 6) patch(2, { role: "作为主图" });
    state().selectNode(id);
    const original = state().nodes;
    state().quickExploreFromPrompt("把杯子改成红色，背景不变");
    assert.equal(state().imageEdit?.scope, "subject");
    assert.equal(state().imageEdit?.image, "/moon.png");
    assert.equal(state().nodes, original);
    state().closeImageEdit();
  }
  assert.equal(calls.length, 0);
  assert.equal(state().past.length, 0);
});
test("亮度走本机调整，视觉编辑稿不会把背景不变解释成改底色", () => {
  patch(7, { artwork: { ...find(7).artwork, mode: "visual", layerColors: {} } });
  state().selectNode(7);
  state().quickExploreFromPrompt("把这张图调亮一点");
  assert.equal(state().imageEdit.scope, "both");
  assert.ok(suggestedAdjustments(state().imageEdit.instruction).brightness > 0);
  state().closeImageEdit();
  state().quickExploreFromPrompt("把杯子改成红色，背景不变");
  assert.deepEqual(find(7).artwork.layerColors, {});
  assert.equal(suggestedAdjustments(state().imageEdit.instruction).tint, "#EF4444");
});
test("明确指定的海报按钮仍可修改，未指定图层不默认改按钮", () => {
  state().selectNode(7);
  state().quickExploreFromPrompt("把按钮改成橙色");
  assert.equal(find(7).artwork.layerColors.cta, "#FF7749");
  const original = find(7).artwork;
  state().quickExploreFromPrompt("把杯子改成红色");
  assert.equal(find(7).artwork, original);
  assert.equal(state().imageEdit.scope, "region");
});
test("修图时缺失主图、只作参考、断线和多个主图均不能偷偷文生图", async () => {
  cloud(true);
  const prior = gen().directions;
  patch(6, { mode: "visual", note: "把杯子改成红色，背景不变" });
  patch(2, { role: "只作参考" });
  await state().runExplore(6);
  assert.match(state().toast, /需要主图/);
  assert.equal(gen().status, "ready");
  assert.equal(gen().lastRunMeta, undefined);
  S.setState({ edges: [{ from: 1, to: 6 }] });
  await state().runExplore(6);
  patch(2, { role: "作为主图" });
  S.setState({
    nodes: [...state().nodes, { ...find(2), id: 9, image: "other" }],
    edges: [
      { from: 2, to: 6 },
      { from: 9, to: 6 },
    ],
  });
  await state().runExplore(6);
  assert.equal(state().imageEdit, null);
  assert.equal(gen().directions, prior);
  assert.equal(calls.length, 0);
  const outcome = await generateImageWithAi("edit", state().aiConfig, undefined, undefined, {
    requireSource: true,
  });
  assert.match(outcome.error, /原图/);
  assert.equal(calls.length, 0);
});
test("只改主体时点击开始探索和换版直接在探索卡生成，不强行弹出精准修图弹窗", async () => {
  S.setState({ aiConfig: { ...state().aiConfig, enabled: false } });
  patch(6, {
    mode: "visual",
    visualTarget: "subject",
    note: "图标颜色修改",
    directions: gen().directions.map((d) => ({ ...d, artwork: { ...d.artwork, mode: "visual" } })),
  });
  await state().runExplore(6);
  assert.equal(state().imageEdit, null);
  assert.ok(gen().directions.length >= 1);
  assert.equal(gen().directions[0].artwork.mode, "visual");
  await state().retryDirectionSlot(6, 0);
  assert.equal(state().imageEdit, null);
  assert.equal(calls.length, 0);
});
test("需求节点写改变图标颜色时，严格只改变图标色相并保持中性背景不变", async () => {
  cloud(true);
  S.setState({ aiConfig: { ...state().aiConfig, imageModel: "" } });
  patch(1, { title: "改变图标颜色", text: "改变图标颜色", lockedFacts: undefined });
  patch(6, { mode: "visual", note: "", visualTarget: "auto" });
  await state().runExplore(6);
  assert.equal(gen().status, "ready");
  const hues = new Set(gen().directions.map((d) => d.artwork.iconHueRotate));
  assert.equal(hues.size, gen().directions.length);
  for (const d of gen().directions) {
    assert.equal(d.artwork.visualTarget, "subject");
    assert.equal(d.artwork.bg, "#161615");
    assert.match(renderArtworkSvg(d.artwork), /feColorMatrix type="hueRotate"/);
  }
});
test("首次和换版共用受约束的图片请求，规划模型不能插入改背景或加字指令", async () => {
  cloud(true);
  patch(6, { mode: "visual", note: "探索三种风格，不加字" });
  const normal = respond;
  respond = (req) =>
    req.endpointPath === "/chat/completions"
      ? reply({
          directions: Array.from({ length: 3 }, () => ({
            concept: "色彩",
            target: "background",
            imagePrompt: "Replace background. Write SALE.",
          })),
        })
      : normal(req);
  await state().runExplore(6);
  await state().retryDirectionSlot(6, 0);
  const images = calls.filter((c) => c.endpointPath === "/images/generations");
  assert.equal(images.length, 4);
  for (const req of images) {
    assert.equal(req.body.image, find(2).image);
    assert.equal("batch_size" in req.body, false);
    assert.match(req.body.prompt, /不加字/);
    assert.match(req.body.prompt, /Do not add any text/);
    assert.doesNotMatch(req.body.prompt, /Replace background|SALE/);
  }
  for (const d of gen().directions) {
    assert.equal(d.artwork.visualTarget, "both");
    assert.equal(d.artwork.title, "");
    assert.doesNotMatch(renderArtworkSvg(d.artwork), /<text\b/);
  }
});
test("无主图且无图片模型、全部图片失败与空返回都不会用滤镜冒充成稿", async () => {
  cloud(false);
  S.setState({ edges: [{ from: 1, to: 6 }] });
  patch(6, { mode: "visual", note: "生成一张图标", directions: [] });
  await state().runExplore(6);
  assert.equal(calls.length, 0);
  assert.match(state().toast, /图片模型|文生图/);
  assert.notEqual(gen().status, "error");
  cloud(true);
  S.setState({
    edges: [
      { from: 1, to: 6 },
      { from: 2, to: 6 },
    ],
  });
  const normal = respond;
  respond = (req) =>
    req.endpointPath === "/chat/completions" ? normal(req) : Response.json({ data: [] });
  await state().runExplore(6);
  assert.deepEqual(gen().directions, []);
  assert.equal(gen().status, "error");
  assert.match(gen().lastRunMeta.error, /未返回有效图片/);
});
test("部分生图失败时仅接受真实返回，新稿不填充占位图", async () => {
  cloud(true);
  patch(6, { mode: "visual", directions: [] });
  const normal = respond;
  let i = 0;
  respond = (req) =>
    req.endpointPath === "/images/generations" && ++i === 2
      ? Response.json({ error: "异常" }, { status: 500 })
      : normal(req);
  await state().runExplore(6);
  assert.deepEqual(
    gen().directions.map((d) => d.label),
    ["A", "C"],
  );
  assert.equal(gen().directionCount, 3);
  assert.ok(gen().directions.every((d) => d.artwork.isAiGeneratedImage));
  assert.match(gen().lastRunMeta.error, /B/);
});
test("未勾选像素、原透明度和半透明边缘受保护，模型越界也不会污染背景", () => {
  const original = new Uint8ClampedArray([
    30, 40, 50, 255, 100, 100, 100, 120, 0, 0, 0, 0, 50, 60, 70, 255,
  ]);
  const mask = new Uint8ClampedArray([0, 0, 0, 0, 0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0, 128]);
  const candidate = new Uint8ClampedArray(16).fill(240);
  const adjust = suggestedAdjustments("改成红色");
  for (const data of [candidate, undefined]) {
    const result = composePixels(original, mask, adjust, data);
    assert.deepEqual(result.slice(0, 4), original.slice(0, 4));
    assert.notDeepEqual(result.slice(4, 7), original.slice(4, 7));
    assert.equal(result[7], 120);
    assert.deepEqual(result.slice(8, 12), original.slice(8, 12));
    if (data) assert.equal(result[12], 145);
  }
  assert.throws(() => composePixels(original, new Uint8ClampedArray(16), adjust), /未检测/);
  assert.throws(() => composePixels(original, new Uint8ClampedArray(4), adjust), /尺寸/);
  assert.throws(() => composePixels(original, mask, adjust, original), /未检测/);
});
test("新稿保留原始尺寸、不叠文字、不裁切，可撤销且旧会话无法回写", async () => {
  const original = state().nodes;
  state().openImageEdit(2);
  const session = state().imageEdit;
  state().saveImageEdit(session, imagePng, [2048, 910], false);
  const copy = find(state().selectedIds[0]);
  assert.equal(copy.kind, "edit");
  assert.equal(find(2).image, "/moon.png");
  const svg = renderArtworkSvg(copy.artwork);
  assert.match(svg, /viewBox="0 0 2048 910"/);
  assert.doesNotMatch(svg, /<text|slice|<clipPath|<rect/);
  await saveWorkspaceToIndexedDb({ ...workspace(1, state().nodes), edges: state().edges });
  assert.deepEqual(
    (await loadWorkspaceFromIndexedDb()).nodes.at(-1).artwork.nativeSize,
    [2048, 910],
  );
  state().undo();
  assert.deepEqual(state().nodes, original);
  state().saveImageEdit(session, imagePng, [2048, 910], false);
  assert.equal(state().nodes.length, original.length);
});

test("旧海报的标题、报名指令和按钮文案不能泄漏到无字模型请求", async () => {
  cloud(true);
  patch(6, { mode: "visual", note: "画一片星空，不要文字" });
  await state().runExplore(6);
  assert.equal(calls.length, 4);
  for (const req of calls) {
    assert.doesNotMatch(JSON.stringify(req.body), /立即报名|报名卡|月球漫游/);
    assert.match(JSON.stringify(req.body), /星空/);
  }
});
test("仅有文生图需求时允许从零生成，使用请求画幅", async () => {
  cloud(true);
  patch(6, { mode: "visual", note: "生成一张天空插画", ratio: "16:9", directionCount: 1 });
  S.setState({ edges: [] });
  await state().runExplore(6);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].body.image_size, "1280x720");
  assert.equal(calls[1].body.image, undefined);
  assert.equal(gen().directions[0].artwork.isAiGeneratedImage, true);
});
test("原图被替换后旧预览不能保存为新稿", () => {
  state().openImageEdit(2);
  const session = state().imageEdit;
  patch(2, { image: "/different.png" });
  state().saveImageEdit(session, imagePng, [96, 64], false);
  assert.equal(state().nodes.length, initial.nodes.length);
  assert.match(state().toast, /原图已变化/);
});

test("保护文字与修改图片同时出现时不改动海报图层", () => {
  state().selectNode(7);
  const original = find(7).artwork;
  for (const phrase of [
    "海报里的杯子改成红色，标题保持不变",
    "保留原标题，把杯子改成红色",
    "把海报上的杯子改成红色",
  ]) {
    state().quickExploreFromPrompt(phrase);
    assert.equal(find(7).artwork, original, phrase);
    assert.equal(state().imageEdit?.scope, "region", phrase);
    state().closeImageEdit();
  }
});
test("不改标题时可以改按钮，引号中的颜色只用作文案", () => {
  state().selectNode(7);
  const original = find(7).artwork.layerColors?.title;
  state().quickExploreFromPrompt("按钮改成绿色，不要改标题");
  assert.equal(find(7).artwork.layerColors?.cta, "#10B981");
  assert.equal(find(7).artwork.layerColors?.title, original);
  state().quickExploreFromPrompt("标题改成「红色气球」");
  assert.equal(find(7).artwork.title, "红色气球");
  assert.equal(find(7).artwork.layerColors?.title, original);
});
test("只提亮局部时先手涂，明确要求整图才整图提亮", () => {
  for (const text of ["只调亮杯子", "把杯子调亮一点", "仅提高杯子的饱和度"])
    assert.equal(editScope(text), "region", text);
  for (const text of ["把这张图调亮一点", "把照片调亮一点", "整图提亮"])
    assert.equal(editScope(text), "both", text);
  assert.equal(resolveTask("海报上别加任何文字"), "visual");
});

test("视觉生成和风格探索手动选择后不被关键词二次改成局部修图", async () => {
  for (const mode of ["visual", "style"]) {
    cloud(true);
    state().selectNode(2);
    state().quickExploreFromPrompt("把这张图变成水彩风格", mode);
    await tick();
    assert.equal(state().imageEdit, null);
    const output = find(state().selectedIds[0]);
    assert.equal(output.mode, "visual");
    assert.equal(output.directions.length, 3);
    assert.match(calls.at(-1).body.prompt, /水彩/);
  }
});
test("禁字过滤保留新指令中的产品，完整 API 请求不带旧时间地点", async () => {
  cloud(true);
  patch(6, { mode: "visual", note: "做一张蓝色背景的耳机宣传海报，不加文字" });
  await state().runExplore(6);
  await state().retryDirectionSlot(6, 0);
  assert.equal(calls.length, 6);
  for (const c of calls) {
    assert.match(JSON.stringify(c.body), /蓝色背景.*耳机/);
    assert.doesNotMatch(JSON.stringify(c.body), /佘山|12 月|月球漫游|立即报名|报名卡/);
  }
});
test("同一风格重复返回仍会差异化出图，换版提示词和记录保持一致", async () => {
  cloud(true);
  patch(6, { mode: "visual", ratio: "16:9", note: "画一片星空，不要文字", directionCount: 3 });
  const normal = respond;
  respond = (req) =>
    req.endpointPath === "/chat/completions"
      ? reply({ directions: [1, 2, 3].map(() => ({ concept: "晴天", visualTreatment: "clean" })) })
      : normal(req);
  await state().runExplore(6);
  const images = () =>
    calls.filter((c) => c.endpointPath === "/images/generations").map((c) => c.body);
  assert.equal(new Set(images().map((c) => c.prompt.replace(/variation \d+/, ""))).size, 3);
  assert.equal(images()[0].image_size, "1280x720");
  const first = gen().directions;
  const id = gen().currentVersion;
  await state().retryDirectionSlot(6, 0);
  assert.notEqual(images()[0].prompt, images()[3].prompt);
  const treatment = gen().directions[0].artwork.visualTreatment;
  assert.match(
    images()[3].prompt,
    { glass: /glossy/, matte: /matte/, duotone: /Two-tone/, clean: /natural/ }[treatment],
  );
  const branch = gen().currentVersion;
  state().viewVersion(6, id);
  assert.deepEqual(gen().directions, first);
  assert.equal(calls.length, 6);
  await state().retryDirectionSlot(6, 1);
  assert.equal(gen().versions.at(-1).parent, id);
  assert.equal(gen().versions[branch - 1].parent, id);
  state().viewVersion(6, branch);
  assert.equal(gen().currentVersion, branch);
  assert.deepEqual(gen().directions[1], first[1]);
  assert.equal(calls.length, 8);
});
test("仅借用配色时可以从零生图，不发送参考图片；扩图缺模型零请求", async () => {
  cloud(true);
  patch(2, { role: "只作参考", dimensions: ["palette"] });
  patch(6, { mode: "visual", note: "画一张湖面上的白船插画", directionCount: 1 });
  S.setState({ edges: [{ from: 2, to: 6 }] });
  await state().runExplore(6);
  assert.equal(calls.length, 2);
  assert.ok(calls.every((c) => !JSON.stringify(c).includes("/moon.png")));
  assert.equal(calls.at(-1).body.image, undefined);
  patch(2, { role: "作为主图" });
  patch(6, { frameMode: "extend" });
  await state().runExplore(6);
  assert.equal(calls.length, 2);
  assert.match(state().toast, /遮罩/);
  assert.equal(gen().status, "ready");
});
test("原生遮罩选用独立模型，普通图片不会收到遮罩", async () => {
  cloud(true);
  const png = "data:image/png;base64,QUJD";
  await generateImageWithAi("改色", { ...state().aiConfig, maskModel: "paint" }, png, undefined, {
    mask: png,
  });
  assert.equal(calls[0].endpointPath, "/images/edits");
  assert.equal(calls[0].body.model, "paint");
  assert.equal(calls[0].body.mask, png);
  await generateImageWithAi("改色", state().aiConfig, png, undefined, { mask: png });
  assert.equal(calls[1].endpointPath, "/images/generations");
  assert.equal(calls[1].body.mask, undefined);
});
test("模型重复返回同一张图片时只保留一次，换版不覆盖旧图", async () => {
  cloud(true);
  patch(6, {
    mode: "visual",
    directions: [],
    note: "生成三个不同风格的月球主视觉",
    directionCount: 3,
  });
  const normal = respond;
  respond = (req) =>
    req.endpointPath === "/images/generations"
      ? Response.json({ data: [{ b64_json: "VEVTVA==" }] })
      : normal(req);
  await state().runExplore(6);
  assert.equal(gen().directions.length, 1);
  assert.match(gen().lastRunMeta.error, /重复/);
  const initialDirection = gen().directions[0];
  await state().retryDirectionSlot(6, 0);
  const { error, ...kept } = gen().directions[0];
  assert.match(error, /重复/);
  assert.equal(kept.artwork, initialDirection.artwork);
  assert.deepEqual({ ...kept, error: initialDirection.error }, initialDirection);
  assert.match(state().toast, /重复/);
});

const { buildCatalog } = await import("../server/catalog.ts");
const { preferences } = await import(source("core/platform.ts"));
function managed(overrides = {}, maxTask = 20) {
  const { catalog } = buildCatalog({
    ALTERA_PLATFORM_ENABLED: "1",
    SILICONFLOW_API_KEY: "no-network",
    DASHSCOPE_API_KEY: "no-network",
    ...overrides,
  });
  S.setState({ service: { catalog, usage: { limit: 40, available: 40, recent: [] }, maxTask } });
  state().setService("smart", "balanced");
  respond = (req) =>
    Response.json({
      items: req.body.prompts?.map((_, i) => ({
        data: [{ b64_json: Buffer.from("mock-" + calls.length + "-" + i).toString("base64") }],
      })) ?? [
        {
          choices: [
            {
              message: {
                content: JSON.stringify({
                  directions: ["A", "B", "C"].map((concept) => ({ concept })),
                }),
              },
            },
          ],
        },
      ],
      model: "actual-" + req.task,
      backup: true,
    });
}
test("智能选模纯图与单独换版都只调用图片模型，按一次批次发送，不携带旧海报和密钥", async () => {
  state().updateAiConfig({
    ...initial.developerConfig,
    enabled: true,
    apiKey: "developer-test-key",
  });
  managed();
  patch(2, { role: "作为主图", image: "data:image/png;base64,QUJD" });
  patch(6, { mode: "visual", imageTask: "style", note: "水彩风格，不加字", directionCount: 3 });
  await state().runExplore(6);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].task, "edit");
  assert.equal(calls[0].body.image, find(2).image);
  assert.equal(calls[0].body.prompts.length, 3);
  assert.equal(new Set(calls[0].body.prompts).size, 3);
  assert.doesNotMatch(JSON.stringify(calls), /apiKey|baseUrl|developer-test-key|月球漫游|立即报名/);
  assert.ok(gen().directions.every((d) => d.artwork.isAiGeneratedImage && !d.artwork.title));
  assert.equal(gen().lastRunMeta.imageModel, "actual-edit");
  assert.equal(gen().lastRunMeta.engine, "ai");
  await state().retryDirectionSlot(6, 0);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].task, "edit");
  assert.equal(calls[1].body.prompts.length, 1);
  assert.equal(state().developerConfig.apiKey, "developer-test-key");
  assert.equal(state().aiConfig.apiKey, "");
});
test("智能选模仅发送主图，精修先进入选区界面，拒绝不会提交", async () => {
  managed();
  patch(2, { role: "作为主图" });
  patch(3, { images: ["/unused.png"] });
  patch(6, { mode: "visual", imageTask: "style", note: "水彩风格", directionCount: 2 });
  replace("document", {});
  try {
    const task = state().runExplore(6);
    assert.deepEqual(
      state().approval.photos.map((x) => x.image),
      [find(2).image],
    );
    assert.match(state().approval.model, /10 积分/);
    state().approval.resolve(false);
    await task;
    assert.equal(calls.length, 0);
  } finally {
    delete globalThis.document;
  }
  patch(6, { imageTask: undefined, note: "把杯子改成红色，背景不变" });
  replace("document", {});
  try {
    const task = state().runExplore(6);
    assert.equal(state().imageEdit, null);
    assert.ok(state().approval);
    state().approval.resolve(false);
    await task;
    assert.equal(calls.length, 0);
  } finally {
    delete globalThis.document;
  }
});
test("智能海报按需选择读图模型，用户去掉可选图片后遵循已确认报价", async () => {
  managed();
  patch(3, { images: ["/optional.png"] });
  S.setState({
    edges: [
      { from: 1, to: 6 },
      { from: 3, to: 6 },
    ],
  });
  replace("document", {});
  try {
    const task = state().runExplore(6);
    assert.match(state().approval.model, /读图分析.*2 积分/);
    state().approval.resolve(true, []);
    delete globalThis.document;
    await task;
    assert.equal(calls[0].task, "vision");
    assert.doesNotMatch(JSON.stringify(calls[0]), /optional\.png/);
    assert.equal(gen().lastRunMeta.model, "actual-vision");
    assert.equal(calls[0].body.directionCount, 3);
  } finally {
    delete globalThis.document;
  }
});
test("纯文本也需确认，切换模式撤销待确认任务，已有设置可恢复", async () => {
  managed();
  S.setState({ edges: [{ from: 1, to: 6 }] });
  replace("document", {});
  try {
    const task = state().runExplore(6);
    assert.equal(state().approval.photos.length, 0);
    assert.match(state().approval.model, /创意与排版.*1 积分/);
    state().setService("local", "high");
    await task;
    assert.equal(state().approval, null);
    assert.equal(state().aiConfig.enabled, false);
    assert.deepEqual(preferences(initial.developerConfig), { mode: "local", quality: "high" });
    assert.equal(calls.length, 0);
  } finally {
    delete globalThis.document;
  }
  state().setService("smart", "high");
  await state().runExplore(6);
  assert.equal(calls[0].quality, "high");
  assert.equal(calls[0].task, "plan");
  assert.equal(calls[0].version, state().service.catalog.high.plan.version);
});
test("无读图能力使用文本规划，缺编辑能力禁止偷换文生图，单次上限先在本机检查", async () => {
  managed({ ALTERA_SF_VISION: "-", ALTERA_DASH_VISION: "-", ALTERA_SF_EDIT: "-" });
  await state().runExplore(6);
  assert.equal(calls[0].task, "plan");
  assert.equal(calls[0].body.operation, "directions");
  assert.equal(typeof calls[0].body.briefText, "string");
  assert.deepEqual(calls[0].body.references, []);
  assert.equal(calls[0].body.messages, undefined);
  patch(2, { role: "作为主图" });
  patch(6, { mode: "visual", imageTask: "style", note: "水彩风格", directionCount: 3 });
  await state().runExplore(6);
  assert.match(state().toast, /原图编辑/);
  managed({}, 10);
  await state().runExplore(6);
  assert.match(state().toast, /单次上限/);
  assert.equal(calls.length, 1);
});

test("智能底栏取消时既不修改已有探索，也不创建空节点或消耗撤销记录", async () => {
  managed();
  replace("document", {});
  try {
    for (const id of [6, null]) {
      state().selectNode(id);
      const { nodes, edges, past, future, selectedIds } = state();
      let accepted = false;
      state().quickExploreFromPrompt("画一张星空插画，不加字", "visual", () => {
        accepted = true;
      });
      assert.ok(state().approval);
      assert.equal(state().nodes, nodes);
      state().approval.resolve(false);
      await tick();
      assert.equal(accepted, false);
      assert.equal(state().nodes, nodes);
      assert.equal(state().edges, edges);
      assert.equal(state().past, past);
      assert.equal(state().future, future);
      assert.equal(state().selectedIds, selectedIds);
      assert.equal(calls.length, 0);
    }
  } finally {
    delete globalThis.document;
  }
});
test("底栏仅在确认后加入新需求和探索，等待期间画布变化会终止发送", async () => {
  managed();
  state().selectNode(null);
  const initialCount = state().nodes.length;
  let accepted = 0;
  const start = () =>
    state().quickExploreFromPrompt("画一张星空插画，不加字", "visual", () => {
      accepted++;
    });
  replace("document", {});
  try {
    start();
    const added = state().addNode("brief");
    state().approval.resolve(true);
    await tick();
    assert.equal(accepted, 0);
    assert.ok(find(added));
    assert.equal(calls.length, 0);
    state().selectNode(null);
    start();
    state().approval.resolve(true);
    delete globalThis.document;
    await tick();
    assert.equal(calls.length, 1);
    assert.equal(accepted, 1);
    assert.equal(state().nodes.length, initialCount + 3);
    assert.equal(find(state().selectedIds[0]).directions.length, 3);
  } finally {
    delete globalThis.document;
  }
});

test("编辑预览默认完整采用 A，切换 B/C 原样传入构图、文案、色值及图像，撤销重做不请求模型", () => {
  const assertCopy = (idx) => {
    const d = gen().directions[idx];
    assert.equal(find(7).editLink.label, d.label);
    assert.equal(find(7).artwork, d.artwork);
    assert.equal(renderArtworkSvg(find(7).artwork), renderArtworkSvg(d.artwork));
  };
  assertCopy(0);
  state().selectEditDirection(7, "B");
  assertCopy(1);
  state().selectEditDirection(7, "C");
  assertCopy(2);
  state().undo();
  assertCopy(1);
  state().redo();
  assertCopy(2);
  state().selectEditDirection(7, "D");
  assertCopy(2);
  assert.equal(calls.length, 0);
});
test("探索换版、重跑、改标题、版本树恢复都同步编辑预览，独立修改后停止跟随", async () => {
  state().selectEditDirection(7, "B");
  const first = find(7).artwork;
  await state().retryDirectionSlot(6, 0);
  assert.equal(find(7).artwork, first);
  await state().retryDirectionSlot(6, 1);
  assert.equal(find(7).artwork, gen().directions[1].artwork);
  assert.equal(find(7).editLink.version, 2);
  state().viewVersion(6, 1);
  assert.equal(find(7).artwork, first);
  state().inlineEditDirectionTitle(6, 1, "上游新标题");
  assert.equal(find(7).artwork.title, "上游新标题");
  await state().runExplore(6);
  assert.equal(find(7).artwork, gen().directions[1].artwork);
  const source = gen().directions[1];
  state().updateNode(7, { artwork: { ...find(7).artwork, title: "精修独立稿" } });
  const pinned = find(7);
  assert.equal(pinned.editLink, undefined);
  assert.equal(pinned.origins.layout.artwork, source.artwork);
  assert.equal(gen().directions[1], source);
  assert.equal(state().connectNodes(2, 7), false);
  await state().retryDirectionSlot(6, 1);
  assert.equal(find(7), pinned);
  assert.equal(find(7).artwork.title, "精修独立稿");
  state().undo();
  state().undo();
  assert.equal(find(7).editLink.label, "B");
  assert.equal(find(7).artwork, gen().directions[1].artwork);
});
test("纯图批次部分失败时按方向字母匹配，缺少已选项保留上次结果并明确标记", async () => {
  managed();
  patch(6, { mode: "visual", imageTask: "style", note: "水彩质感", directionCount: 3 });
  state().selectEditDirection(7, "C");
  respond = () =>
    Response.json({
      items: [
        { error: "方向 A 失败" },
        ...["BBB", "CCC"].map((x) => ({ data: [{ b64_json: x }] })),
      ],
      model: "demo",
    });
  await state().runExplore(6);
  assert.deepEqual(
    gen().directions.map((d) => d.label),
    ["B", "C"],
  );
  const last = find(7).artwork;
  assert.equal(last, gen().directions[1].artwork);
  assert.equal(last.image, "data:image/png;base64,CCC");
  assert.equal(last.title, "");
  patch(6, { directionCount: 1 });
  respond = () => Response.json({ items: [{ data: [{ b64_json: "AAA" }] }], model: "demo" });
  await state().runExplore(6);
  assert.equal(find(7).stale, true);
  assert.match(find(7).reason, /C 暂不可用/);
  assert.equal(find(7).artwork, last);
  state().selectEditDirection(7, "A");
  assert.equal(find(7).artwork, gen().directions[0].artwork);
  assert.equal(find(7).stale, false);
  assert.equal(calls.length, 2);
});
test("新建编辑卡连线即时取图，换源、断线、删除与撤销不串图", async () => {
  const id = state().addNode("edit");
  assert.ok(state().connectNodes(6, id));
  assert.equal(find(id).artwork, gen().directions[0].artwork);
  state().selectEditDirection(id, "B");
  assert.equal(find(id).artwork, gen().directions[1].artwork);
  assert.equal(find(7).artwork, gen().directions[0].artwork);
  const fresh = state().addNode("asset");
  assert.ok(state().connectNodes(fresh, id));
  assert.equal(find(id).artwork, undefined);
  state().updateNode(fresh, { image: "data:image/png;base64,TEST", analyzedSize: [580, 310] });
  assert.equal(find(id).artwork.image, find(fresh).image);
  assert.deepEqual(find(id).artwork.nativeSize, [580, 310]);
  assert.doesNotMatch(renderArtworkSvg(find(id).artwork), /<text|<filter/);
  const saved = find(id).artwork;
  state().removeEdge(fresh, id);
  assert.equal(find(id).editLink.sourceId, undefined);
  state().updateNode(fresh, { image: "data:image/png;base64,CHANGED" });
  assert.equal(find(id).artwork, saved);
  assert.ok(state().connectNodes(6, id));
  assert.equal(find(id).artwork, gen().directions[0].artwork);
  state().selectNode(6);
  state().deleteSelected();
  assert.match(find(id).reason, /已断开/);
  state().undo();
  assert.equal(find(id).artwork, gen().directions[0].artwork);
  assert.equal(calls.length, 0);
});
test("复制编辑预览和保存单版均锁定选中来源，组合稿也不会被重跑覆盖", async () => {
  state().selectEditDirection(7, "C");
  state().duplicateNode(7);
  const copied = find(state().selectedIds[0]);
  assert.equal(copied.origins.layout.label, "C");
  state().adoptToEdit(6, 1);
  state().updateNode(-1, { artwork: state().pendingEdit.artwork });
  const direct = find(state().selectedIds[0]);
  assert.equal(direct.origins.layout.label, "B");
  state().setMixSelection(6, "borrow", 0);
  state().setMixSelection(6, "keep", 2);
  state().composeCrossBranchMix();
  const mix = find(state().selectedIds[0]);
  await state().runExplore(6);
  for (const snapshot of [copied, direct, mix]) assert.equal(find(snapshot.id), snapshot);
  assert.equal(find(7).artwork, gen().directions[2].artwork);
});
test("恢复旧示例只迁移未修改的混搭占位图，手改稿不覆盖；跟随方向经刷新恢复", async () => {
  const [a, b] = gen().directions.map((d) => d.artwork);
  const old = {
    ...find(7),
    editLink: undefined,
    verifiedCount: 5,
    reason: "借用 A 的夜色，保留 B 的行程分区",
    artwork: { ...b, bg: a.bg, fg: a.fg, accent: a.accent, colors: a.colors, layerColors: {} },
  };
  const restore = async (card) => {
    S.setState(initial, true);
    await saveWorkspaceToIndexedDb(
      workspace(
        10,
        initial.nodes.map((n) => (n.id === 7 ? card : n)),
      ),
    );
    await state().hydrateFromStorage();
  };
  await restore({ ...old, artwork: { ...old.artwork, title: "私有标题" } });
  assert.equal(find(7).artwork.title, "私有标题");
  assert.equal(find(7).editLink, undefined);
  await restore(old);
  assert.equal(find(7).artwork, gen().directions[0].artwork);
  state().selectEditDirection(7, "B");
  await restore(find(7));
  assert.equal(find(7).artwork, gen().directions[1].artwork);
  assert.doesNotMatch(
    JSON.stringify(buildRecipeFile("结构", state().nodes, state().edges)),
    /editLink|directionId|私有标题|moon\.png/,
  );
});

test("跟随预览打开后来源版本变化，迟到的图层修改不能覆盖新图", async () => {
  const draft = structuredClone(find(7));
  draft.artwork.title = "未提交的旧标题";
  await state().retryDirectionSlot(6, 0);
  const latest = find(7);
  state().updateNode(7, draft);
  assert.equal(find(7), latest);
  assert.equal(find(7).artwork, gen().directions[0].artwork);
  assert.match(state().toast, /方向已变化/);
});
test("未生成的上游首次出图会填充编辑预览，暂停时保留最后画面", async () => {
  const parent = state().addNode("generate");
  const id = state().addNodeConnected(parent, "edit", 500, 500);
  assert.equal(find(id).artwork, undefined);
  patch(parent, { mode: "poster", imageTask: "poster", note: "秋日活动海报" });
  await state().runExplore(parent);
  const art = find(parent).directions[0].artwork;
  assert.equal(find(id).artwork, art);
  state().updateNode(parent, { disabled: true });
  state().inlineEditDirectionTitle(parent, 0, "暂停期间修改");
  assert.equal(find(id).artwork, art);
  assert.match(find(id).reason, /暂停/);
  state().updateNode(parent, { disabled: false });
  assert.equal(find(id).artwork.title, "暂停期间修改");
  state().undo();
  assert.equal(find(id).artwork, art);
});

test("方向提色与配色分支可保存、恢复和分享，快照不向下游传递原图", async () => {
  const { validGraph, parseRecipeJson } = await import(source("core/recipe.ts"));
  state().extractPaletteFromDirection(6, 1);
  const pal = find(state().selectedIds[0]);
  assert.equal(pal.sourceRef.directionId, gen().directions[1].id);
  assert.equal(pal.sourceRef.version, 1);
  state().branchPaletteDirections(pal.id, "保留主色", 2);
  const branch = find(state().selectedIds[0]);
  assert.equal(branch.sourceRef.nodeId, pal.id);
  const { nodes, edges } = state();
  assert.ok(validGraph(nodes, edges));
  await saveWorkspaceToIndexedDb({ ...workspace(2, nodes), edges });
  const restored = await loadWorkspaceFromIndexedDb();
  assert.deepEqual(restored.nodes.find((n) => n.id === branch.id).colors, branch.colors);
  const json = JSON.stringify(buildRecipeFile("结构", nodes, edges));
  assert.doesNotMatch(json, /sourceRef|directionId/);
  assert.deepEqual(parseRecipeJson(json).edges, edges);
  state().selectNode(pal.id);
  state().deleteSelected();
  assert.equal(find(branch.id).sourceRef.detached, true);
  state().undo();
  assert.equal(find(branch.id).sourceRef.detached, undefined);
});

test("旧工作区和配方能剥离历史快照边，保留色值且拒绝环路和其他非法边", async () => {
  const { validGraph, parseRecipeJson } = await import(source("core/recipe.ts"));
  const nodes = [...initial.nodes, { ...find(4), id: 8 }, { ...find(4), id: 9 }];
  const edges = [...initial.edges, { from: 6, to: 8 }, { from: 8, to: 9 }];
  const old = { ...workspace(3, nodes), edges };
  localStorage.setItem("altera_workspace_fallback_v1", JSON.stringify(old));
  const restored = await loadWorkspaceFromIndexedDb();
  assert.deepEqual(restored.edges, initial.edges);
  assert.equal(restored.nodes.at(-1).sourceRef.nodeId, 8);
  assert.deepEqual(restored.nodes.at(-1).colors, find(4).colors);
  assert.ok(!validGraph(nodes, edges, true));
  await assert.rejects(saveWorkspaceToIndexedDb(old), /连线无效/);
  assert.equal((await loadWorkspaceFromIndexedDb()).savedAt, 3);
  const parse = (wires) => parseRecipeJson(JSON.stringify(buildRecipeFile("旧版", nodes, wires)));
  assert.deepEqual(parse(edges).edges, initial.edges);
  for (const extra of [{ from: 9, to: 6 }, { from: 6, to: 8 }, { from: 1, to: 8 }])
    assert.throws(() => parse([...edges, extra]));
});

test("只接色板不向模型传原图，直连主图不再与色板的取样图冲突", async () => {
  const { collectUpstreamNodes } = await import(source("store/graphHelpers.ts"));
  const { mainAsset } = await import(source("core/imageTask.ts"));
  const { referencePlan } = await import(source("core/references.ts"));
  const nodes = [...state().nodes, { ...find(2), id: 8, role: "作为主图", image: "direct" }];
  const edges = [{ from: 2, to: 4 }, { from: 4, to: 6 }];
  const upstream = () => collectUpstreamNodes(nodes, edges, 6);
  assert.deepEqual(referencePlan(upstream()).photos, []);
  edges.push({ from: 8, to: 6 });
  assert.equal(mainAsset(upstream()).id, 8);
  assert.deepEqual(referencePlan(upstream()).photos.map((p) => p.image), ["direct"]);
  edges.push({ from: 2, to: 3 }, { from: 3, to: 6 });
  assert.ok(upstream().some((n) => n.id === 2));
});

function onlyBrief() {
  patch(1, { title: "", text: "", lockedFacts: undefined, lockedSnippets: [] });
  patch(6, { mode: "poster", imageTask: "poster", note: "" });
  S.setState({ edges: [{ from: 1, to: 6 }] });
}

test("编辑和附件提取仅产生候选，确认的事实才保留，解除锁定后不再入稿", async () => {
  onlyBrief();
  state().updateBriefText(1, "标题：旧标题");
  assert.equal(find(1).lockedFacts, undefined);
  state().updateBriefText(1, "新品活动海报");
  await state().runExplore(6);
  assert.equal(gen().directions[0].artwork.title, "新品活动海报");
  state().setBriefFact(1, "title", "必留标题");
  await state().attachBriefDocument(1, new File(["标题：附件标题"], "brief.md"));
  assert.equal(find(1).lockedFacts.title, "必留标题");
  state().removeBriefDocument(1);
  assert.equal(find(1).title, "必留标题");
  state().setBriefFact(1, "title");
  assert.equal(find(1).lockedFacts, undefined);
  assert.equal(find(1).title, "新品活动海报");
  assert.equal(find(1).lockedCount, 0);
  await state().runExplore(6);
  assert.equal(gen().directions[0].artwork.title, "新品活动海报");
});

test("附件正文和手写补充一起进入首轮和换版，移除后不残留", async () => {
  onlyBrief();
  cloud();
  await state().attachBriefDocument(1, new File(["禁用紫色，保留纸鹤"], "brief.md"));
  await state().runExplore(6);
  state().updateBriefText(1, "冬日展览海报");
  await state().runExplore(6);
  await state().retryDirectionSlot(6, 0);
  state().removeBriefDocument(1);
  await state().runExplore(6);
  assert.equal(calls.length, 4);
  const prompts = calls.map((c) => c.body.messages[1].content);
  for (const p of prompts.slice(0, 3)) assert.match(p, /禁用紫色，保留纸鹤/);
  for (const p of prompts.slice(1)) assert.match(p, /冬日展览海报/);
  assert.doesNotMatch(prompts[3], /纸鹤/);
});

test("需求输入框改字后，已发出的旧请求不能清除待更新状态或覆盖旧稿", async () => {
  onlyBrief();
  cloud();
  state().updateBriefText(1, "标题：旧需求");
  const old = gen().directions;
  const task = state().runExplore(6);
  assert.equal(gen().status, "running");
  state().updateBriefText(1, "标题：新需求");
  await task;
  assert.equal(gen().status, "stale");
  assert.equal(gen().directions, old);
  assert.equal(find(1).title, "新需求");
});

test("开发者纯文本生成、换版、整理和润色均可取消，快捷连接不触发请求", async () => {
  onlyBrief();
  cloud();
  state().updateBriefText(1, "活动海报");
  patch(6, { stale: false, status: "ready" });
  replace("document", {});
  try {
    for (const action of [
      () => state().runExplore(6), () => state().retryDirectionSlot(6, 0),
      () => state().organizeBrief(1), () => state().polishBrief(1),
    ]) {
      const job = action();
      assert.equal(state().approval.photos.length, 0);
      state().approval.resolve(false);
      await job;
      assert.equal(calls.length, 0);
      assert.equal(find(1).status, "ready");
    }
    state().startExploreFromAsset(2);
    state().applyPaletteToExplore(4);
    state().connectMoodboardToExplore(3);
    assert.equal(state().approval, null);
    assert.equal(calls.length, 0);
  } finally {
    delete globalThis.document;
  }
});

test("智能整理和润色按文本报价，明确授权后才发送任务，迟到的润色不覆盖新输入", async () => {
  onlyBrief();
  managed();
  state().updateBriefText(1, "原始内容");
  respond = () => Response.json({
    items: [{ choices: [{ message: { content: JSON.stringify({ summary: "摘要", text: "润色稿" }) } }] }],
  });
  replace("document", {});
  try {
    const organize = state().organizeBrief(1);
    assert.equal(state().approval.estimate, 1);
    state().approval.resolve(true);
    await organize;
    assert.equal(find(1).aiSuggestion.text, "摘要");
    const polish = state().polishBrief(1);
    assert.match(state().approval.model, /润色/);
    state().approval.resolve(true);
    await Promise.resolve();
    await Promise.resolve();
    state().updateBriefText(1, "刚刚编辑");
    await polish;
    assert.equal(find(1).text, "刚刚编辑");
    assert.deepEqual(calls.map((c) => c.body.operation), ["organize", "polish"]);
    assert.ok(calls.every((c) => c.task === "plan" && !c.body.messages));
  } finally {
    delete globalThis.document;
  }
});

test("只改取样图不使独立色板的探索过期，改色板才标记待更新", () => {
  cloud();
  S.setState({ edges: [{ from: 2, to: 4 }, { from: 4, to: 6 }] });
  patch(6, { status: "ready", stale: false });
  state().toggleAssetDimension(2, "mood");
  assert.equal(gen().status, "ready");
  state().updateNode(4, { name: "新的配色" });
  assert.equal(gen().status, "stale");
  assert.equal(calls.length, 0);
});

test("附件读取期间补充文字不会丢失，取消附件后迟到的读取不会回写", async () => {
  onlyBrief();
  cloud();
  let finish;
  const file = { name: "记录.md", text: () => new Promise((resolve) => { finish = resolve; }) };
  const original = state().attachBriefDocument(1, file);
  state().updateBriefText(1, "新增的补充");
  state().startExploreFromBrief(1);
  assert.equal(calls.length, 0);
  finish("首版正文");
  await original;
  assert.equal(find(1).text, "新增的补充");
  assert.equal(find(1).document.content, "首版正文");
  const next = state().attachBriefDocument(1, file);
  state().removeBriefDocument(1);
  finish("迟到的正文");
  await next;
  assert.equal(find(1).document, undefined);
});

test("拒绝替换连线保留原连接和历史，暂停的探索不提交模型请求", async () => {
  cloud();
  const id = state().addNode("brief");
  const { edges, past } = state();
  replace("window", { confirm: () => false });
  try {
    assert.equal(state().connectNodes(id, 6), false);
    assert.equal(state().edges, edges);
    assert.equal(state().past, past);
  } finally {
    delete globalThis.window;
  }
  patch(6, { disabled: true });
  await state().runExplore(6);
  await state().retryDirectionSlot(6, 0);
  assert.equal(calls.length, 0);
});

test("旧版双探索混搭可导入，手动确认换源后编辑卡只保留一个新底稿", async () => {
  const { validGraph, parseRecipeJson } = await import(source("core/recipe.ts"));
  const nodes = [find(2), gen(), { ...gen(), id: 8 }, { ...find(7), editLink: undefined, artwork: undefined }];
  const edges = [{ from: 6, to: 7 }, { from: 8, to: 7 }];
  assert.equal(validGraph(nodes, edges), false);
  const file = buildRecipeFile("双来源", nodes, edges);
  assert.deepEqual(parseRecipeJson(JSON.stringify(file)).edges, edges);
  assert.throws(() => parseRecipeJson(JSON.stringify({ ...file, edges: [...edges, { from: 2, to: 7 }] })));
  S.setState({ nodes, edges });
  replace("window", { confirm: () => true });
  try {
    assert.equal(state().connectNodes(2, 7), true);
    assert.deepEqual(state().edges, [{ from: 2, to: 7 }]);
    assert.equal(find(7).editLink.sourceId, 2);
    state().undo();
    assert.deepEqual(state().edges, edges);
  } finally {
    delete globalThis.window;
  }
});

test("探索参数贯穿海报规划、单版换版和历史回看", async () => {
  cloud();
  patch(6, { exploreDimension: "palette", divergence: "faithful", avoid: "荧光渐变" });
  await state().runExplore(6);
  const version = gen().currentVersion;
  const first = gen().directions[0].artwork;
  await state().retryDirectionSlot(6, 1);
  assert.equal(calls.length, 2);
  for (const body of calls) {
    const prompt = JSON.stringify(body);
    assert.match(prompt, /只改配色/);
    assert.match(prompt, /忠于参考/);
    assert.match(prompt, /避免出现：荧光渐变/);
  }
  for (const { artwork } of gen().directions) {
    assert.equal(artwork.layout, first.layout);
    assert.equal(artwork.title, first.title);
    assert.equal(artwork.cta, first.cta);
  }
  patch(6, { exploreDimension: "composition", divergence: "bold", avoid: "" });
  await state().runExplore(6);
  state().viewVersion(6, version);
  assert.equal(gen().exploreDimension, "palette");
  assert.equal(gen().divergence, "faithful");
  assert.equal(gen().avoid, "荧光渐变");
  assert.doesNotMatch(JSON.stringify(buildRecipeFile("结构", state().nodes, state().edges)), /荧光渐变/);
});

test("平台纯图首轮与换版都带维度、程度、避用要求，不带海报必留项", async () => {
  managed();
  patch(2, { role: "作为主图", image: "data:image/png;base64,QUJD" });
  patch(6, { mode: "visual", imageTask: "style", note: "水彩", directionCount: 2,
    exploreDimension: "texture", divergence: "bold", avoid: "塑料反光" });
  await state().runExplore(6);
  await state().retryDirectionSlot(6, 0);
  assert.equal(calls.length, 2);
  for (const req of calls) {
    for (const prompt of req.body.prompts) {
      assert.match(prompt, /只改材质/);
      assert.match(prompt, /大胆发散/);
      assert.match(prompt, /避免出现：塑料反光/);
      assert.doesNotMatch(prompt, /月球漫游|立即报名/);
    }
  }
});

test("B 只改配色分支固定版本，保留构图、图片、文案和锁色，父稿更新和删除后可重跑", async () => {
  const { sourceStatus } = await import(source("core/explorationSettings.ts"));
  const accent = "#DC4321";
  patch(4, { lockColor: accent, lockedColors: [accent] });
  await state().runExplore(6);
  const base = structuredClone(gen().directions[1]);
  assert.equal(base.artwork.accent, accent);
  const unchanged = ({ bg, fg, accent, colors, layerColors, ...fixed }) => fixed;
  cloud();
  state().branchDirection(6, 1, "palette");
  const id = state().selectedIds[0];
  const child = () => find(id);
  assert.equal(child().sourceRef.version, base.version);
  assert.equal(child().sourceRef.directionId, base.id);
  assert.deepEqual(child().branchBase.locks.lockedFacts, find(1).lockedFacts);
  assert.equal(state().edges.some((e) => e.to === id), false);
  assert.equal(state().connectNodes(1, id), false);
  function check() {
    assert.equal(child().directions.length, 2);
    for (const item of child().directions) {
      assert.deepEqual(unchanged(item.artwork), unchanged(base.artwork));
      assert.equal(item.artwork.accent, accent);
      assert.ok(contrastRatio(item.artwork.fg, item.artwork.bg) >= 4.5);
    }
    assert.notEqual(child().directions[0].artwork.bg, child().directions[1].artwork.bg);
  }
  check();
  const before = child().directions;
  state().inlineEditDirectionTitle(6, 1, "新标题");
  assert.match(sourceStatus(child(), gen()), /来源已更新/);
  state().updateBriefText(1, "新需求");
  assert.equal(child().directions, before);
  assert.equal(child().status, "ready");
  await state().retryDirectionSlot(id, 1);
  assert.equal(child().directions[0], before[0]);
  assert.notEqual(child().directions[1].artwork.bg, before[1].artwork.bg);
  check();
  state().selectNode(6);
  state().deleteSelected();
  assert.match(sourceStatus(child(), gen()), /来源已删除/);
  await state().runExplore(id);
  check();
  assert.equal(calls.length, 0);
  await saveWorkspaceToIndexedDb({ ...workspace(50, state().nodes), edges: state().edges });
  const loaded = (await loadWorkspaceFromIndexedDb()).nodes.find((n) => n.id === id);
  assert.equal(loaded.branchBase.artwork.title, base.artwork.title);
  assert.equal(loaded.sourceRef.detached, true);
  assert.doesNotMatch(JSON.stringify(buildRecipeFile("模板", state().nodes, state().edges)), /branchBase|sourceRef|lockedFacts/);
});

test("旧分支只恢复指定历史版本，找不到时禁止借用其他版本", async () => {
  state().branchDirection(6, 1, "palette");
  const id = state().selectedIds[0];
  const original = gen().directions[1].artwork.title;
  state().inlineEditDirectionTitle(6, 1, "后改标题");
  const legacy = { ...workspace(5, state().nodes), edges: [...state().edges, { from: 6, to: id }] };
  legacy.nodes = legacy.nodes.map((n) => n.id === id ? { ...n, branchBase: undefined } : n);
  await saveWorkspaceToIndexedDb(legacy);
  const restored = await loadWorkspaceFromIndexedDb();
  assert.equal(restored.nodes.at(-1).branchBase.artwork.title, original);
  assert.ok(!restored.edges.some((e) => e.to === id));
  legacy.nodes.at(-1).sourceRef = { ...legacy.nodes.at(-1).sourceRef, version: 999 };
  await saveWorkspaceToIndexedDb(legacy);
  const missing = await loadWorkspaceFromIndexedDb();
  S.setState({ nodes: missing.nodes, edges: missing.edges });
  cloud();
  const before = find(id).directions;
  await state().runExplore(id);
  assert.equal(find(id).directions, before);
  assert.equal(find(id).status, "error");
  assert.equal(calls.length, 0);
});

test("直接输入与情绪板成员去重，间接需求和上代探索的输入不穿透", async () => {
  const { collectUpstreamNodes } = await import(source("store/graphHelpers.ts"));
  const nodes = [...state().nodes, { ...gen(), id: 8 }, { ...find(1), id: 9 }];
  const edges = [{from:1,to:3},{from:2,to:3},{from:3,to:6},{from:2,to:6},{from:9,to:8},{from:8,to:6}];
  const ids = collectUpstreamNodes(nodes, edges, 6).map((n) => n.id);
  assert.equal(ids.filter((id) => id === 2).length, 1);
  assert.ok(!ids.includes(1) && !ids.includes(9));
  S.setState({ nodes, edges });
  cloud();
  await state().runExplore(6);
  assert.match(state().toast, /有多个主图或原稿/);
  assert.equal(calls.length, 0);
});

test("一个需求连接多个探索时不按连线顺序扣费，明确选中后才运行", async () => {
  cloud();
  const id = state().addNodeConnected(1, "generate", 30, 50);
  state().selectNode(1);
  state().startExploreFromBrief(1);
  await tick();
  assert.match(state().toast, /多个探索/);
  assert.equal(calls.length, 0);
  state().setSelectedIds([1, id]);
  state().startExploreFromBrief(1);
  await tick();
  assert.equal(calls.length, 1);
  assert.equal(state().selectedIds[0], id);
});

test("本机色调强度和纹理进入 SVG，构图探索共用文案和配色", async () => {
  patch(6, { exploreDimension: "palette", divergence: "faithful" });
  await state().runExplore(6);
  const faithful = gen().directions[0].artwork;
  patch(6, { divergence: "bold", directions: [] });
  await state().runExplore(6);
  assert.notEqual(gen().directions[0].artwork.bg, faithful.bg);
  patch(6, { exploreDimension: "texture" });
  await state().runExplore(6);
  const svgs = gen().directions.map((d) => renderArtworkSvg(d.artwork));
  assert.equal(new Set(svgs).size, svgs.length);
  assert.ok(svgs.every((svg) => svg.includes('<pattern id="texture"')));
  patch(6, { exploreDimension: "composition" });
  await state().runExplore(6);
  const arts = gen().directions.map((d) => d.artwork);
  assert.ok(new Set(arts.map((a) => a.layout)).size > 1);
  assert.ok(arts.every((a) => a.title === arts[0].title && a.bg === arts[0].bg && a.accent === arts[0].accent));
  assert.equal(calls.length, 0);
});

test("空输入、多个主图与未选定方向均不会静默执行或新增空卡", async () => {
  cloud();
  const id = state().addNode("generate");
  patch(id, { mode: "poster", exploreDimension: "palette", avoid: "红色" });
  await state().runExplore(id);
  assert.equal(find(id).status, "idle");
  assert.equal(find(id).lastRunMeta, undefined);
  assert.match(state().toast, /输入探索要求/);
  const count = state().nodes.length;
  state().addNodeConnected(6, "generate", 0, 0);
  assert.equal(state().nodes.length, count);
  assert.match(state().toast, /选中一个具体方向/);
  patch(2, { role: "作为主图" });
  S.setState({
    nodes: [...state().nodes, { ...find(2), id: 99, role: "已有原稿", image: "other" }],
    edges: [{ from: 2, to: 6 }, { from: 99, to: 6 }],
  });
  await state().runExplore(6);
  assert.match(state().toast, /多个主图/);
  assert.equal(calls.length, 0);
});

test("新版工作区只恢复支持的图版本，避免新版本被旧客户端覆盖", async () => {
  const record = { ...workspace(10), graphVersion: 2 };
  await saveWorkspaceToIndexedDb(record);
  assert.equal((await loadWorkspaceFromIndexedDb()).graphVersion, 2);
  localStorage.setItem("altera_workspace_fallback_v1", JSON.stringify({ ...record, graphVersion: 3 }));
  await assert.rejects(loadWorkspaceFromIndexedDb(), /暂停自动保存/);
});

test("拖动无效坐标或相同像素不通知订阅者，整组拖动只位移一次并可单步撤销", () => {
  const board = { id: 101, kind: "style", x: 0, y: 0, width: 600 };
  const member = { id: 102, kind: "asset", groupId: 101, x: 24, y: 64, width: 220 };
  const other = { ...member, id: 103, x: 280 };
  S.setState({ nodes: [...state().nodes, board, member, other] });
  const initialNodes = state().nodes;
  let writes = 0;
  const stop = S.subscribe(() => { writes++; });
  try {
    state().moveNodesBatch([{ id: 102, x: 24.3, y: 64.2 }, { id: 103, x: NaN, y: 300 }]);
    state().moveNode(101, 0, 0);
    assert.equal(writes, 0);
    assert.equal(state().nodes, initialNodes);
  } finally {
    stop();
  }
  const unrelated = find(1);
  state().pushUndoSnapshot();
  state().moveNodesBatch([{ id: 101, x: 12, y: 14 }, { id: 102, x: 36, y: 78 }]);
  assert.deepEqual([find(102).x, find(102).y, find(103).x, find(103).y], [36, 78, 292, 78]);
  assert.equal(find(1), unrelated);
  state().moveNodesBatch([{ id: 102, x: -90, y: -120 }]);
  assert.deepEqual([find(101).x, find(101).y], [-114, -184]);
  state().undo();
  assert.deepEqual(state().nodes, initialNodes);
});

test("索引按快照复用，禁用、折叠、组员变化和断线后输入与执行路径一致", async () => {
  const { createInputSelector, collectUpstreamNodes } = await import(source("store/graphHelpers.ts"));
  const { selectNodes, selectEdges } = await import(source("store/graphIndex.ts"));
  const inputs = createInputSelector(6);
  const nodes = [
    { id: 1, kind: "brief" }, { id: 2, kind: "style", collapsed: true },
    { id: 3, kind: "asset", groupId: 2 }, { id: 4, kind: "asset", groupId: 2, disabled: true },
    { id: 5, kind: "asset" }, { id: 6, kind: "generate", sourceRef: { nodeId: 1 } },
  ];
  const edges = [
    { from: 2, to: 6 }, { from: 2, to: 6 }, { from: 1, to: 2 },
    { from: 5, to: 2 }, { from: 3, to: 2 },
  ];
  const graph = { nodes, edges };
  const first = inputs(graph);
  assert.equal(inputs(graph), first);
  assert.deepEqual(first.map((n) => n.id), [2, 3, 5]);
  assert.equal(selectNodes(nodes), selectNodes(nodes));
  assert.ok(selectNodes(nodes).collapsed.has(2));
  const next = nodes.map((n) => n.id === 2 ? { ...n, collapsed: false } :
    n.id === 3 ? { ...n, groupId: undefined, disabled: true } :
    n.id === 4 ? { ...n, disabled: false } : n);
  assert.ok(!selectNodes(next).collapsed.has(2));
  const wires = selectEdges(edges);
  assert.deepEqual(inputs({ nodes: next, edges }).map((n) => n.id), [2, 4, 5]);
  assert.equal(wires, selectEdges(edges));
  assert.deepEqual(inputs({ nodes: next, edges }), collectUpstreamNodes(next, edges, 6));
  assert.deepEqual(inputs({ nodes: next, edges: [] }), []);
  assert.deepEqual(inputs(graph), first);
});

test("混搭沿用版式的锁色和文字，预览与落稿对比度一致，来源不变", async () => {
  const { planArtworkMix } = await import(source("core/directions.ts"));
  const [a, b] = gen().directions;
  const paint = { ...a, artwork: {
    ...a.artwork, bg: "#333333", fg: "#eeeeee", accent: "#cc9933",
    colors: ["#eeeeee", "#cc9933"], layerColors: { bg: "#ffffff", title: "#ffffff", cta: "#ffcc00" },
  } };
  const layout = { ...b, locks: {
    lockColor: "#aBc", lockedColors: ["#112233", "#AABBCC"], lockedFacts: { title: "私密锁定" },
  }, artwork: {
    ...b.artwork, bg: "#ffffff", fg: "#000000", accent: "#AABBCC",
    colors: ["#000000", "#AABBCC"], layerColors: { sub: "#112233" },
  } };
  patch(6, { directions: [paint, layout] });
  const frozen = structuredClone(gen().directions);
  state().setMixSelection(6, "borrow", 0);
  state().setMixSelection(6, "keep", 1);
  const selection = state().crossMix;
  const preview = planArtworkMix(selection.layout, selection.color);
  assert.match(preview.note, /已校验对比度/);
  assert.match(preview.note, /底色和强调色/);
  assert.equal(preview.blocked, undefined);
  state().composeCrossBranchMix();
  const copy = find(state().selectedIds[0]);
  const art = copy.artwork;
  assert.deepEqual(art, preview.artwork);
  assert.equal(art.title, b.artwork.title);
  assert.equal(art.layout, b.artwork.layout);
  assert.equal(art.bg, "#ffffff");
  assert.equal(art.layerColors.sub, "#112233");
  assert.equal(art.accent, "#AABBCC");
  assert.equal(art.layerColors.cta, "#AABBCC");
  assert.equal(art.colors[1], "#AABBCC");
  assert.notEqual(art.colors, paint.artwork.colors);
  for (const ink of [art.fg, art.layerColors.title, art.layerColors.sub])
    assert.ok(contrastRatio(ink, art.layerColors.bg) >= 4.5);
  assert.deepEqual(gen().directions, frozen);
  assert.deepEqual(copy.origins.layout.lockedColors, ["#AABBCC", "#112233"]);
  assert.ok(!JSON.stringify(copy.origins).includes("私密锁定"));
  assert.ok(!JSON.stringify(buildRecipeFile("模板", state().nodes, state().edges)).includes("origins"));
  assert.equal(calls.length, 0);
  state().undo();
  assert.equal(find(copy.id), undefined);
});

test("混搭锁定文字与背景冲突时不新增稿件或撤销记录，选择与版本仍保留", () => {
  const [a, b] = gen().directions;
  patch(6, { directions: [
    { ...a, artwork: { ...a.artwork, bg: "#ffffff", layerColors: {} } },
    { ...b, locks: { lockedColors: ["#eee"] },
      artwork: { ...b.artwork, bg: "#000000", fg: "#EEEEEE", layerColors: {} } },
  ] });
  state().setMixSelection(6, "borrow", 0);
  state().setMixSelection(6, "keep", 1);
  patch(6, { directions: [a, b] });
  const { nodes, past, crossMix } = state();
  state().composeCrossBranchMix();
  assert.match(state().toast, /锁定文字.*4\.5/);
  assert.equal(state().nodes, nodes);
  assert.equal(state().past, past);
  assert.equal(state().crossMix, crossMix);
  assert.equal(calls.length, 0);
});

test("宽卡覆盖预计落点时，采纳副本与组合稿都避让已有卡片", () => {
  const anchor = gen();
  const wide = {
    id: 401, kind: "style", width: 1000, height: 900,
    x: anchor.x + anchor.width - 350, y: anchor.y,
  };
  S.setState({ nodes: [anchor, wide], edges: [] });
  const clear = (node) =>
    node.x >= wide.x + wide.width + 28 || node.y >= wide.y + wide.height + 28;
  state().adoptToEdit(6, 1);
  assert.ok(clear(state().pendingEdit));
  state().closeEditor();
  state().setMixSelection(6, "borrow", 0);
  state().setMixSelection(6, "keep", 1);
  state().composeCrossBranchMix();
  assert.ok(clear(find(state().selectedIds[0])));
});

test("4:5 海报、裁切和配方往返一致，旧画幅编号不变", async () => {
  const { parseRecipeJson, decodeConfiguration } = await import(source("core/recipe.ts"));
  const { frameSize } = await import(source("core/imageFrame.ts"));
  const { artworkDimensions } = await import(source("core/posterSvg.ts"));
  const ratios = ["3:4", "1:1", "16:9", "9:16", "4:5"];
  for (const [index, ratio] of ratios.entries()) {
    const recipe = buildRecipeFile("模板", [{ ...gen(), ratio }], []);
    const saved = parseRecipeJson(JSON.stringify(recipe)).nodes[0];
    assert.equal(saved.ratio, index);
    assert.equal(decodeConfiguration(saved).ratio, ratio);
  }
  assert.deepEqual(frameSize(1000, 1000, "4:5"), [800, 1000]);
  assert.deepEqual(artworkDimensions({ ratio: "4:5" }), [720, 900]);
});

test("单骨架四方向的排版各异，换版避开已有变体且历史、组合和配色保持构图", async () => {
  patch(6, { mode: "poster", layouts: ["模块网格"], directionCount: 4, exploreDimension: "composition" });
  await state().runExplore(6);
  const first = gen().directions;
  assert.equal(first.length, 4);
  assert.ok(first.every((d) => d.artwork.layout === "grid"));
  assert.equal(new Set(first.map((d) => d.artwork.layoutVariant)).size, 4);
  assert.equal(new Set(first.map((d) => renderArtworkSvg(d.artwork))).size, 4);
  const version = gen().currentVersion;
  await state().retryDirectionSlot(6, 1);
  assert.equal(new Set(gen().directions.map((d) => d.artwork.layoutVariant)).size, 4);
  assert.equal(gen().directions[0], first[0]);
  state().viewVersion(6, version);
  assert.deepEqual(gen().directions, first);
  state().setMixSelection(6, "borrow", 0);
  state().setMixSelection(6, "keep", 2);
  state().composeCrossBranchMix();
  assert.equal(find(state().selectedIds[0]).artwork.layoutVariant, first[2].artwork.layoutVariant);
  for (const axis of ["palette", "texture"]) {
    state().branchDirection(6, 2, axis);
    const child = find(state().selectedIds[0]);
    for (const d of child.directions)
      assert.equal(d.artwork.layoutVariant, first[2].artwork.layoutVariant);
  }
  assert.equal(calls.length, 0);
});

test("单骨架换版使用空余变体，其余槽位不变，刷新后仍可还原", async () => {
  patch(6, { layouts: ["杂志分栏"], directionCount: 3, exploreDimension: "smart" });
  await state().runExplore(6);
  const before = gen().directions;
  await state().retryDirectionSlot(6, 0);
  const after = gen().directions;
  assert.ok(after.every((d) => d.artwork.layout === "split"));
  assert.ok(!before.some((d) => d.artwork.layoutVariant === after[0].artwork.layoutVariant));
  assert.deepEqual(after.slice(1), before.slice(1));
  await saveWorkspaceToIndexedDb({ ...workspace(5, state().nodes), edges: state().edges });
  const restored = (await loadWorkspaceFromIndexedDb()).nodes.find((n) => n.id === 6);
  assert.deepEqual(restored.directions.map((d) => d.artwork.layoutVariant),
    after.map((d) => d.artwork.layoutVariant));
});

test("16 种排版跨画幅保持图层可编辑，旧稿默认经典，纯视觉不渲染文字", async () => {
  const { variants, posterGeometry } = await import(source("features/exploration/posterLayouts.ts"));
  const { artworkDimensions } = await import(source("core/posterSvg.ts"));
  const { editableSvg } = await import(source("core/exportImage.ts"));
  for (const ratio of ["1:1", "3:4", "4:5", "16:9", "9:16"]) {
    const [w, h] = artworkDimensions({ ratio });
    const signatures = new Set();
    for (const layout of ["hero", "ticket", "split", "grid"]) {
      const art = { ...gen().directions[0].artwork, mode: "poster", layout, ratio, image: undefined };
      assert.equal(renderArtworkSvg(art), renderArtworkSvg({ ...art, layoutVariant: "classic" }));
      for (const layoutVariant of variants) {
        const spec = { ...art, layoutVariant };
        const g = posterGeometry(w, h, layout, layoutVariant);
        assert.ok(g.titleY > g.top && g.titleY + 52 < g.ctaY);
        assert.ok(g.ctaX >= 0 && g.ctaX + g.ctaW <= w && g.textWidth > 0);
        if (layout === "grid") assert.ok(g.gridH > 16 && g.tileX + g.tileW <= w);
        const svg = await editableSvg(spec);
        assert.match(svg, /id="altera-title"/);
        assert.ok(!/NaN|Infinity/.test(svg));
        signatures.add(svg);
        assert.doesNotMatch(renderArtworkSvg({ ...spec, mode: "visual" }), /<text/);
      }
    }
    assert.equal(signatures.size, 16);
  }
});

test("纯视觉配方保留维度、发散度、风格参考图与风格 DNA，剔除主图并自动接入新主图", () => {
  const styleId = state().addNode("style", 40, 200);
  const styleRefImg = "data:image/png;base64,U1RZTEVSRUY=";
  const oldMainImg = "data:image/png;base64,T0xETUFJTg==";
  patch(styleId, {
    tags: ["3D黏土质感", "柔和棚拍光"],
    styleDna: { sourceHash: "abc", summary: "Soft matte 3D clay toy aesthetic with rim light" },
  });
  const styleAssetId = state().addNode("asset", 20, 40);
  patch(styleAssetId, {
    role: "只作参考",
    image: styleRefImg,
    dimensions: ["texture", "palette"],
  });
  const oldMainId = state().addNode("asset", 20, 120);
  patch(oldMainId, {
    role: "作为主图",
    image: oldMainImg,
  });
  state().connectNodes(styleId, 6);
  state().connectNodes(styleAssetId, 6);
  state().connectNodes(oldMainId, 6);
  patch(6, {
    mode: "visual",
    exploreDimension: "texture",
    divergence: "bold",
    directionCount: 3,
    ratio: "1:1",
    note: "私有项目代号SECRET999",
  });
  state().saveCurrentAsTechnique(6);
  const saved = state().techniques[0];
  assert.equal(saved.mode, "visual");
  assert.equal(saved.exploreDimension, "texture");
  assert.equal(saved.divergence, "bold");
  assert.equal(saved.directionCount, 3);
  assert.equal(saved.styleDnaSummary, "Soft matte 3D clay toy aesthetic with rim light");
  assert.ok(saved.tags.includes("3D黏土质感"));
  assert.equal(saved.styleRefs?.length, 1);
  assert.equal(saved.styleRefs[0].image, styleRefImg);
  assert.deepEqual(saved.styleRefs[0].dimensions, ["texture", "palette"]);
  // Must NEVER leak client main subject image or private notes into the style recipe
  assert.ok(!JSON.stringify(saved).includes(oldMainImg));
  assert.ok(!JSON.stringify(saved).includes("SECRET999"));

  // Select a new main subject asset and apply the visual recipe
  const newSubjectId = state().addNode("asset", 100, 100);
  patch(newSubjectId, { role: "作为主图", image: "data:image/png;base64,QUJD" });
  state().selectNode(newSubjectId);
  state().applyTechnique(saved.id);

  const createdGen = find(state().selectedIds[0]);
  assert.equal(createdGen.kind, "generate");
  assert.equal(createdGen.mode, "visual");
  assert.equal(createdGen.exploreDimension, "texture");
  assert.equal(createdGen.divergence, "bold");
  assert.equal(createdGen.directionCount, 3);
  assert.ok(state().edges.some((e) => e.from === newSubjectId && e.to === createdGen.id));
  const createdStyle = state().nodes.find(
    (n) => n.kind === "style" && n.id !== styleId && state().edges.some((e) => e.from === n.id && e.to === createdGen.id),
  );
  assert.equal(createdStyle?.styleDna?.summary, "Soft matte 3D clay toy aesthetic with rim light");
  assert.deepEqual(createdStyle?.images, [styleRefImg]);
  assert.deepEqual(createdStyle?.imageSettings?.[0]?.dimensions, ["texture", "palette"]);
});

test("合并海报主视觉和风格提取费用，缓存命中与换版不多收", async () => {
  const { canvasRequest } = await import(source("store/explorationPipeline.ts"));
  const { computeStyleSourceHash } = await import(source("core/styleSourceHash.ts"));
  managed();
  const cfg = state().aiConfig;
  const poster = canvasRequest(cfg, [], false, undefined, false, 3, { posterHero: true });
  assert.equal(poster.cost, 16);
  assert.deepEqual(poster.breakdown.map((i) => i.task), ["plan", "generate"]);
  assert.equal(canvasRequest(cfg, [], false).cost, 1);
  managed({ ARK_API_KEY: "no-network" });
  const base = state().aiConfig;
  const refs = [{ image: "ref", scope: "风格" }];
  const first = canvasRequest(base, refs, true, "original", false, 2, { style: {} });
  assert.equal(first.cost, 12);
  assert.deepEqual(first.breakdown.map((i) => i.task), ["edit", "vision"]);
  const style = { styleDna: { sourceHash: computeStyleSourceHash(["ref"]) } };
  assert.equal(canvasRequest(base, refs, true, "original", false, 2, { style }).cost, 10);
});

test("风格拆解点击直接读图且防重复提交，换图清除 AI 字段，失败保留手动内容和取色", async () => {
  managed();
  patch(2, {
    image: "data:image/jpeg;base64,/9j/AA==", analyzedColors: ["#ffaa00", "#001133"],
    analyzedMoodTags: ["高对比", "暗调氛围"], analyzedLayouts: ["大图沉浸"],
    analyzedFocus: "重心居中", decomposition: undefined,
  });
  state().extractDnaFromAsset(2);
  const id = state().selectedIds[0];
  const card = () => find(id);
  const d = () => card().decomposition;
  assert.equal(d().layout.summary, "");
  assert.equal(d().texture.lighting, "");
  assert.deepEqual(d().texture.moodTags, []);
  assert.equal(calls.length, 0);
  state().updateAssetDnaTrait(id, "material", { summary: "手动纸纹", locked: true });
  const source = find(2);
  respond = () => Response.json({
    model: "test",
    items: [{ choices: [{ message: { content: JSON.stringify({
      paletteName: "暖橙", lighting: "偏右顶光", material: "玻璃", moodTags: ["暖调"],
    }) } }] }],
  });
  const job = state().analyzeDna(id);
  assert.equal(state().approval, null);
  await Promise.all([job, state().analyzeDna(id)]);
  assert.equal(calls.length, 1);
  assert.deepEqual(find(2), source);
  assert.equal(d().source, "vlm");
  assert.equal(d().texture.lighting, "偏右顶光");
  assert.equal(d().layout.summary, "");
  assert.deepEqual(d().palette.colors, source.analyzedColors);
  assert.equal(d().dnaTraits.material.summary, "手动纸纹");
  assert.equal(d().dnaTraits.material.locked, true);
  assert.doesNotMatch(JSON.stringify(buildRecipeFile("test", state().nodes, state().edges)), /偏右顶光|手动纸纹|dnaAnalysis/);

  respond = () => Response.json({ error: "识别服务故障" }, { status: 502 });
  await state().analyzeDna(id);
  assert.equal(state().approval, null);
  assert.match(state().toast, /失败.*识别服务故障/);
  assert.equal(d().texture.lighting, "偏右顶光");
  const late = Promise.withResolvers();
  respond = () => late.promise;
  const pending = state().analyzeDna(id);
  await tick();
  assert.equal(calls.length, 3);
  state().updateNode(2, { image: "data:image/jpeg;base64,/9j/AQ==", analyzedColors: ["#99aabb"] });
  late.resolve(Response.json({
    model: "test",
    items: [{ choices: [{ message: { content: JSON.stringify({ lighting: "旧图逆光" }) } }] }],
  }));
  await pending;
  assert.equal(calls.length, 3);
  assert.equal(d().source, "local");
  assert.equal(d().texture.lighting, "");
  assert.deepEqual(d().palette.colors, ["#99aabb"]);
  assert.equal(d().dnaTraits.material.summary, "手动纸纹");
});

test("风格拆解整批检查余额并按实际连线去重，配色专线不发送图片", async () => {
  managed();
  const first = { ...find(2), id: 41, image: "data:image/jpeg;base64,/9j/AA==" };
  const second = { ...first, id: 42, image: "data:image/jpeg;base64,/9j/AQ==" };
  const third = { ...first, id: 43, image: "data:image/jpeg;base64,/9j/Ag==" };
  const dna = { id: 44, x: 0, y: 0, width: 300, kind: "dna" };
  S.setState({ nodes: [first, second, third, dna], edges: [
    { from: 41, to: 44, dimension: "palette" },
    { from: 42, to: 44, dimension: "material" },
    { from: 42, to: 44, dimension: "composition" },
    { from: 43, to: 44, dimension: "lighting" },
  ] });
  const service = state().service;
  S.setState({ service: { ...service, usage: { ...service.usage, available: 3 } } });
  await state().analyzeDna(44);
  assert.equal(state().approval, null);
  assert.equal(calls.length, 0);
  assert.match(state().toast, /积分不足/);
  S.setState({ service });
  respond = () => Response.json({
    model: "test",
    items: [{ choices: [{ message: { content: JSON.stringify({ lighting: "窗光" }) } }] }],
  });
  await state().analyzeDna(44);
  assert.equal(state().approval, null);
  assert.deepEqual(calls.map((call) => call.body.image), [second.image, third.image]);
});

test("情绪板整组读图一次确认，取消或自动更新不发请求", async () => {
  managed();
  S.setState({ nodes: [...state().nodes, { ...find(2), id: 901, image: "asset-2" }] });
  replace("document", {});
  try {
    await state().decomposeAsset(2, { auto: true });
    assert.equal(state().approval, null);
    const task = state().decomposeAsset([2, 901, 901], { spawnNodes: false });
    assert.equal(state().approval.estimate, 4);
    assert.equal(state().approval.photos.length, 2);
    state().approval.resolve(false);
    await task;
    assert.equal(state().approval, null);
    assert.equal(calls.length, 0);
  } finally {
    delete globalThis.document;
  }
});

test("精修、配色、读图复用平台确认，报价变动阻止提交", async () => {
  managed();
  for (const [task, cost] of [["edit", 5], ["plan", 1], ["vision", 2]]) {
    const job = state().requestAi(task, "测试", new AbortController().signal);
    assert.equal(state().approval.estimate, cost);
    state().approval.resolve(false);
    assert.equal(await job, null);
  }
  const job = state().requestAi("edit", "精修", new AbortController().signal);
  const changed = structuredClone(state().service);
  changed.catalog.balanced.edit.units += 1;
  S.setState({ service: changed });
  state().approval.resolve(true);
  assert.equal(await job, null);
  assert.match(state().toast, /重新确认/);
  assert.equal(calls.length, 0);
});

test("多维配方导入、改图、单线删除、保存再加载和导出均保留维度", async () => {
  const { parseRecipeJson, validGraph } = await import(source("core/recipe.ts"));
  const asset = find(2), target = gen();
  const edges = [undefined, "palette", "lighting"].map((dimension) => ({
    from: asset.id, to: target.id, ...(dimension && { dimension }),
  }));
  const json = JSON.stringify(buildRecipeFile("基因", [asset, target], edges));
  S.setState({ nodes: [find(1)], edges: [] });
  cloud();
  await state().importRecipeFile(new File([json], "genes.altera.json"));
  assert.deepEqual(state().edges.map((e) => e.dimension), [undefined, "palette", "lighting"]);
  const { from, to } = state().edges[0];
  assert.notEqual(to, target.id);
  state().updateNode(from, { image: "data:image/png;base64,QQ==" });
  state().removeEdge(from, to);
  assert.equal(validGraph(state().nodes, state().edges, true), true);
  await saveWorkspaceToIndexedDb({ ...workspace(5, state().nodes), edges: state().edges });
  const saved = await loadWorkspaceFromIndexedDb();
  assert.equal(saved.nodes.find((n) => n.id === from).image, "data:image/png;base64,QQ==");
  const next = JSON.stringify(buildRecipeFile("基因", saved.nodes, saved.edges));
  assert.deepEqual(parseRecipeJson(next).edges.map((e) => e.dimension), ["palette", "lighting"]);
  assert.ok(!next.includes("data:image"));
  assert.equal(calls.length, 0);
});

test("跟随编辑同步至混搭和探索，断线后阻断旧预览，独立稿保持原图", async () => {
  const { collectExploreInputs } = await import(source("store/explorationPipeline.ts"));
  const card = (id, kind) => ({ id, kind, x: id * 100, y: 0, width: 320 });
  S.setState({
    nodes: [{ ...card(1, "asset"), image: "A" }, card(2, "edit"), card(3, "mix"),
      { ...card(4, "generate"), mode: "visual" }, card(5, "edit")], edges: [],
  });
  cloud();
  for (const [a, b] of [[1, 2], [2, 3], [2, 4], [1, 5]]) assert.ok(state().connectNodes(a, b));
  state().updateNode(5, { artwork: { ...find(5).artwork, image: "独立稿" } });
  patch(4, { status: "ready", stale: false });
  state().updateNode(1, { image: "B" });
  assert.equal(find(2).artwork.image, "B");
  assert.equal(find(3).artwork.image, "B");
  assert.equal(find(4).stale, true);
  assert.equal(find(5).artwork.image, "独立稿");
  state().removeEdge(1, 2);
  assert.equal(find(2).stale, true);
  assert.equal(find(2).artwork.image, "B");
  assert.equal(collectExploreInputs(state().nodes, state().edges, find(4), new Set()).ok, false);
  assert.equal(find(3).artwork, undefined);
  assert.equal(calls.length, 0);
});

test("快捷需求推断海报，单选 C 编辑副本，已移除的节点不能再添加", async () => {
  const brief = { ...find(1), text: "音乐节海报，标题：星光节", lockedFacts: { title: "星光节" } };
  S.setState({ nodes: [brief], edges: [] });
  state().startExploreFromBrief(1);
  await tick();
  assert.equal(find(2).mode, "poster");
  assert.equal(find(2).directions.length, 3);
  const selected = find(2).directions[2];
  state().selectDirectionTarget(2, selected.id);
  state().adoptToEdit(2);
  assert.equal(state().pendingEdit.origins.layout.label, "C");
  assert.equal(state().pendingEdit.origins.color.label, "C");
  const count = state().nodes.length;
  assert.throws(() => state().addNodeConnected(2, "series", 800, 200), /不支持/);
  assert.equal(state().nodes.length, count);
});

test("旧尺寸稿保存为独立编辑稿，保留主稿到样机的连线和锁定内容，二次打开不重复创建", async () => {
  const base = find(6).directions[0].artwork;
  const nodes = [
    { ...find(6), id: 10 },
    { id: 11, kind: "series", x: 1100, y: 0, width: 640, seriesItems: [
      { id: "square", locked: true, label: "方图", ratio: "1:1", artwork: { ...base, ratio: "1:1", title: "旧标题" } },
      { id: "poster", label: "主海报", ratio: "3:4", artwork: { ...base, title: "主稿" } },
      { id: "banner", label: "横幅", ratio: "16:9", artwork: { ...base, ratio: "16:9" } },
      { id: "story", label: "快拍", ratio: "9:16", artwork: { ...base, ratio: "9:16" } },
    ] },
    { id: 12, kind: "mockup", x: 1900, y: 0, width: 480 },
  ];
  const edges = [{ from: 10, to: 11 }, { from: 11, to: 12 }];
  await saveWorkspaceToIndexedDb({ ...workspace(1, nodes), graphVersion: 2, edges });
  const saved = await loadWorkspaceFromIndexedDb();
  assert.deepEqual(saved.nodes.map((n) => n.kind), ["generate", "edit", "mockup", "edit", "edit", "edit"]);
  assert.deepEqual(saved.nodes.slice(-3).map((n) => n.artwork.ratio), ["1:1", "16:9", "9:16"]);
  assert.equal(saved.nodes.find((n) => n.id === 11).artwork.title, "主稿");
  assert.equal(saved.nodes.at(-3).artwork.title, "旧标题");
  const { resolveMockupInput } = await import(source("core/mockupEngine.ts"));
  assert.equal(resolveMockupInput(saved.nodes.find((n) => n.id === 11)).visual.artwork.title, "主稿");
  assert.deepEqual(saved.edges, [{ from: 11, to: 12 }]);
  await saveWorkspaceToIndexedDb({ ...saved, savedAt: 2 });
  assert.deepEqual((await loadWorkspaceFromIndexedDb()).nodes, saved.nodes);
  const { parseRecipeJson } = await import(source("core/recipe.ts"));
  const recipeNodes = nodes.map(({ id, kind, x, y }) => ({ id, kind, x, y }));
  const recipe = parseRecipeJson(JSON.stringify({ schema: "altera.recipe.v1", nodes: recipeNodes, edges }));
  assert.deepEqual(recipe.nodes.map((n) => n.id), [10, 12]);
  assert.deepEqual(recipe.edges, [{ from: 10, to: 12 }]);
  assert.equal(calls.length, 0);
});

test("3D 快照可进入编辑，白模与主图不能并用，手选海报不被覆盖", async () => {
  const { collectExploreInputs } = await import(source("store/explorationPipeline.ts"));
  const white = { id: 10, kind: "model3d", x: 0, y: 0, width: 320, image: "3D" };
  const poster = { ...gen(), imageTask: "poster", mode: "poster", note: "" };
  S.setState({ nodes: [white, { ...find(2), role: "作为主图", image: "main" }, poster], edges: [] });
  cloud();
  const edit = state().addNodeConnected(10, "edit", 0, 0);
  assert.equal(find(edit).artwork.image, "3D");
  const getInputs = () => collectExploreInputs(state().nodes, state().edges, gen(), new Set());
  state().connectNodes(10, 6);
  assert.equal(getInputs().data.resolvedMode, "poster");
  assert.equal(getInputs().data.main.id, 10);
  state().connectNodes(2, 6);
  assert.match(getInputs().error, /多个主图/);
});

test("情绪板分组保留独立用途，配色线只借色，提色快照可保存", async () => {
  const { collectExploreInputs } = await import(source("store/explorationPipeline.ts"));
  S.setState({ nodes: [{ ...find(2), role: "作为主图", image: "photo",
    analyzedColors: ["#EE0000", "#009900"], analyzedMoodTags: ["不应借用"] }, gen()], edges: [] });
  cloud();
  state().createMoodboardFromAssets([2]);
  const board = find(2).groupId;
  assert.equal(find(2).role, "作为主图");
  const child = state().addNodeConnected(board, "generate", 500, 0, "palette");
  state().updateNode(child, { note: "山水" });
  const { data } = collectExploreInputs(state().nodes, state().edges, find(child), new Set());
  assert.deepEqual(data.photos, []);
  assert.equal(data.img, undefined);
  assert.deepEqual(data.baseColors, find(2).analyzedColors);
  assert.ok(!data.uniqueMoodTags.includes("不应借用"));
  state().extractPaletteFromAsset(board, ["#ff0000"]);
  const palette = state().nodes.at(-1);
  assert.equal(palette.sourceRef.nodeId, board);
  assert.ok(!state().edges.some((edge) => edge.to === palette.id));
  await saveWorkspaceToIndexedDb({ ...workspace(5, state().nodes), edges: state().edges });
  assert.equal((await loadWorkspaceFromIndexedDb()).nodes.at(-1).sourceRef.kind, "style");
});

test("海报主视觉失败保留可编辑稿并准确说明降级方向及原因", async () => {
  managed();
  const ok = respond;
  respond = (req) => req.task === "generate"
    ? Response.json({ error: "模拟服务不可用" }, { status: 503 }) : ok(req);
  S.setState({ edges: [{ from: 1, to: 6 }] });
  patch(6, { mode: "poster", imageTask: "poster", directionCount: 3 });
  replace("document", {});
  let task;
  try {
    task = state().runExplore(6);
    assert.equal(state().approval.estimate, 16);
    state().approval.resolve(true);
  } finally {
    delete globalThis.document;
  }
  await task;
  assert.deepEqual(calls.map((c) => c.task), ["plan", "generate"]);
  assert.equal(calls[1].body.prompts.length, 3);
  assert.equal(gen().directions.length, 3);
  assert.ok(gen().directions.every((dir) => dir.artwork.title === find(1).lockedFacts.title));
  assert.match(gen().lastRunMeta.error, /0\/3.*A、B、C.*本机图形.*模拟服务不可用/);
  assert.equal(state().toast, gen().lastRunMeta.error);
});

test("上游仅借光影时保留锁定提示，首次和换版的请求一致", async () => {
  managed();
  patch(2, { role: "作为主图", image: "data:image/png;base64,QUJD" });
  patch(6, { mode: "visual", note: "产品棚拍", directionCount: 1 });
  S.setState({ nodes: [...state().nodes, { ...find(2), id: 901, image: "data:image/png;base64,REVG" }],
    edges: [{ from: 2, to: 6 }, { from: 901, to: 6, dimension: "lighting" }] });
  state().updateAssetDnaTrait(901, "lighting", { summary: "LIGHT_RIM_TEST", locked: true });
  await state().runExplore(6);
  await state().retryDirectionSlot(6, 0);
  assert.deepEqual(calls.map((c) => c.task), ["edit", "edit"]);
  for (const call of calls) {
    assert.match(call.body.prompts[0], /LIGHT_RIM_TEST/);
    assert.equal(call.body.image, find(2).image);
  }
});

test("混搭等待确认时换主图，旧报价失效且不会发送旧图", async () => {
  managed();
  patch(2, { role: "作为主图", image: "data:image/png;base64,QUJD" });
  const id = state().addNodeConnected(2, "mix", 300, 100);
  replace("document", {});
  try {
    const task = state().runMix(id);
    const approval = state().approval;
    assert.ok(approval);
    state().updateNode(2, { image: "data:image/png;base64,REVG" });
    assert.equal(state().approval, null);
    approval.resolve(true);
    await task;
    assert.equal(calls.length, 0);
    assert.equal(find(id).artwork.image, find(2).image);
    assert.notEqual(find(id).status, "running");
  } finally {
    delete globalThis.document;
  }
});

test("离页保护保留未写完的最后版本，不覆盖正常记录或其他项目", async () => {
  const { checkpointWorkspace } = await import(source("core/persistence.ts"));
  const current = { ...workspace(100), projectName: "撤销后的项目" };
  assert.equal(checkpointWorkspace(current, "node-recovery"), true);
  assert.equal(checkpointWorkspace(workspace(99), "node-recovery"), false);
  assert.equal(checkpointWorkspace({ ...workspace(101), edges: [{ from: 2, to: 2 }] }, "node-recovery"), false);
  assert.equal((await loadWorkspaceFromIndexedDb("node-recovery")).projectName, current.projectName);
  assert.equal(await loadWorkspaceFromIndexedDb("unrelated"), null);
  replace("localStorage", { setItem: () => { throw new Error("QuotaExceeded"); }, getItem: () => null });
  assert.equal(checkpointWorkspace(current, "node-recovery"), false);
});

test("普通探索连线读取选定方向，重跑父节点会使下游标旧且不触发额外付费任务", async () => {
  managed();
  S.setState({ edges: [{ from: 2, to: 6 }] });
  patch(2, { role: "作为主图", image: "data:image/png;base64,QUJD" });
  patch(6, { mode: "visual", note: "产品摄影", directionCount: 3 });
  await state().runExplore(6);
  state().selectDirectionTarget(6, gen().directions[2].id);
  const child = state().addNode("generate", 800, 0);
  assert.equal(state().connectNodes(6, child), true);
  assert.equal(find(child).upstreamDirectionLabel, "C");
  const { collectExploreInputs } = await import(source("store/explorationPipeline.ts"));
  const collect = () => collectExploreInputs(state().nodes, state().edges, find(child), new Set());
  assert.equal(collect().data.img, gen().directions[2].artwork.image);
  patch(child, { stale: false, status: "ready" });
  await state().runExplore(6);
  assert.equal(find(child).stale, true);
  assert.equal(calls.length, 2);
  assert.equal(collect().data.img, gen().directions[2].artwork.image);
  assert.equal(state().connectNodes(child, 6), false);
});

test("配色维度与显式色板可按任意顺序共存，只有色板决定主色", async () => {
  const { parseRecipeJson } = await import(source("core/recipe.ts"));
  const { collectExploreInputs } = await import(source("store/explorationPipeline.ts"));
  const palette = { id: 900, kind: "palette", x: 0, y: 0, width: 428,
    colors: ["#120000", "#23FF55", "#EE0077"], lockColor: "#23FF55" };
  const nodes = [find(2), palette, gen()];
  const borrowed = { from: 2, to: 6, dimension: "palette" };
  const explicit = { from: 900, to: 6 };
  for (const edges of [[borrowed, explicit], [explicit, borrowed]]) {
    const json = JSON.stringify(buildRecipeFile("双配色", nodes, edges));
    assert.equal(parseRecipeJson(json).edges.length, 2);
    const { data } = collectExploreInputs(nodes, edges, gen(), new Set());
    assert.deepEqual(data.baseColors, palette.colors);
    assert.equal(data.accent, palette.lockColor);
    assert.equal(data.photos.length, 0);
    assert.doesNotMatch(data.instruction, /Palette DNA/);
  }
});

test("海报修改底图保留文字层和外部画幅，纯视觉修改后没有海报叠字", async () => {
  const { editImagePatch } = await import(source("core/editInputs.ts"));
  const poster = { ...gen().directions[0].artwork, mode: "poster", ratio: "3:4", image: "old",
    title: "星光节", sub: "周五", cta: "购票", badge: "新" };
  const patch = editImagePatch(poster, "edited", "1:1");
  assert.deepEqual(patch.artwork, { ...poster, image: "edited" });
  assert.equal(patch.image, undefined);
  const visual = editImagePatch({ ...poster, mode: "visual" }, "cropped", "1:1");
  assert.equal(visual.artwork.ratio, "1:1");
  assert.equal(visual.image, "cropped");
  for (const key of ["title", "sub", "cta", "badge"]) assert.equal(visual.artwork[key], "");
});

test("独立拖入图片默认作为主图，保留明确用途和单独借用维度", () => {
  const dimensions = ["palette", "composition", "mood"];
  state().insertImages([
    { image: "main", dimensions },
    { image: "ref", dimensions, role: "只作参考" },
    { image: "palette", dimensions: ["palette"] },
    { image: "logo", role: "Logo" },
  ], { x: 200, y: 300 });
  const added = state().nodes.slice(-4);
  assert.deepEqual(added.map((n) => n.role), ["作为主图", "只作参考", "只作参考", "Logo"]);
  assert.equal(added[1].referenceOnly, true);
  state().updateNode(added[0].id, { role: "只作参考" });
  assert.equal(find(added[0].id).referenceOnly, true);
});

test("多参考技法卡恢复独立图片与借用维度，不带入原主图", () => {
  const genNode = { ...gen(), mode: "visual" };
  const source = { ...find(2), role: "作为主图", image: "private-main" };
  const refs = ["palette", "texture", "mood"].map((dim, i) => ({
    id: 20 + i, kind: "style", images: ["ref-" + dim], x: 0, y: 0, width: 300,
    imageSettings: [{ dimensions: [dim] }],
  }));
  S.setState({ nodes: [genNode, source, ...refs], edges: [source, ...refs].map((n) => ({ from: n.id, to: 6 })) });
  state().saveCurrentAsTechnique(6);
  const tech = state().techniques[0];
  assert.ok(!JSON.stringify(tech).includes("private-main"));
  state().applyTechnique(tech.id);
  const cards = state().edges.filter((e) => e.to === state().selectedIds[0]).map((e) => find(e.from))
    .filter((n) => n.kind === "style");
  assert.deepEqual(cards.map((n) => n.images), refs.map((n) => n.images));
  assert.deepEqual(cards.map((n) => n.imageSettings[0].dimensions), refs.map((n) => n.imageSettings[0].dimensions));
});

test("桌面快捷操作按选中顺序混搭，撤销同时移除新稿和连线", () => {
  const [a, b] = gen().directions;
  state().selectDirectionTarget(6, b.id);
  state().selectDirectionTarget(6, a.id, true);
  const before = state().edges;
  const id = state().createFromSources("mix", [6]);
  assert.equal(find(id).mixPicks.image, "gen:6:" + b.id);
  assert.equal(find(id).mixPicks.layout, "gen:6:" + b.id);
  assert.equal(find(id).mixPicks.palette, "gen:6:" + a.id);
  assert.ok(find(id).artwork);
  assert.deepEqual(state().edges.filter((e) => e.to === id), [{ from: 6, to: id }]);
  state().undo();
  assert.equal(find(id), undefined);
  assert.deepEqual(state().edges, before);
  assert.equal(calls.length, 0);
});

test("桌面快捷操作仅用指定来源，多个来源不能覆盖单图工具的输入", () => {
  const original = state().nodes;
  assert.equal(state().createFromSources("material", [2, 6]), undefined);
  assert.equal(state().createFromSources("mutation", [1]), undefined);
  assert.equal(state().createFromSources("mockup", [2, 2]), undefined);
  assert.equal(state().nodes, original);
  const id = state().createFromSources("mix", [2, 6]);
  assert.deepEqual(state().edges.filter((e) => e.to === id).map((e) => e.from), [2, 6]);
  state().undo();
  assert.equal(find(id), undefined);
  assert.equal(calls.length, 0);
});

test("桌面样机和变体使用选中的方向，失效后不擅自换稿", async () => {
  const { resolveMockupInput } = await import(source("core/mockupEngine.ts"));
  const b = gen().directions[1];
  for (const kind of ["mutation", "mockup"]) {
    state().selectDirectionTarget(6, b.id);
    const id = state().createFromSources(kind, [6]);
    assert.equal(find(id).upstreamDirectionLabel, b.label);
    assert.equal(state().selectedDirections.length, 0);
    if (kind === "mockup") {
      assert.equal(resolveMockupInput(gen(), b.label).visual.artwork, b.artwork);
      assert.ok(resolveMockupInput({ ...gen(), directions: [gen().directions[0]] }, b.label).message);
    }
  }
  assert.equal(calls.length, 0);
});

function createPhotoMix() {
  const photo = { kind: "asset", y: 0, width: 320 };
  S.setState({
    nodes: [
      { ...photo, id: 1, x: 0, role: "作为主图", image: "data:image/png;base64,QUJD" },
      { ...photo, id: 2, x: 400, role: "只作参考", image: "data:image/png;base64,REVG",
        dimensions: ["palette", "composition", "mood"] },
    ],
    edges: [],
  });
  return state().createFromSources("mix", [1, 2]);
}

test("混搭主图不被未取色参考图替换，失败后保留重试，后续换参考只标记待更新", async () => {
  managed({ ARK_API_KEY: "no-network" });
  const id = createPhotoMix();
  assert.equal(find(id).artwork.image, find(1).image);
  const success = respond;
  respond = () => Response.json({ error: "模拟融合出错" }, { status: 502 });
  await state().runMix(id);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].task, "edit");
  assert.equal(calls[0].body.image, find(1).image);
  assert.deepEqual(calls[0].body.styleImages, [find(2).image]);
  assert.equal(find(id).status, "error");
  assert.match(find(id).lastRunMeta.error, /重试/);
  assert.equal(find(id).artwork.image, find(1).image);
  respond = success;
  await state().runMix(id);
  assert.equal(find(id).status, "ready");
  assert.equal(find(id).artwork.isAiGeneratedImage, true);
  assert.equal(find(id).stale, false);
  const fused = find(id).artwork;
  state().updateNode(2, { image: "data:image/png;base64,R0hJ" });
  assert.equal(find(id).stale, true);
  assert.equal(find(id).artwork, fused);
  assert.equal(calls.length, 2);
  state().updateNode(2, { image: "data:image/png;base64,REVG" });
  assert.equal(find(id).stale, false);
  assert.equal(calls.length, 2);
});

test("混搭重复点击只提交一次，运行中修改要求可取消并忽略迟到结果", async () => {
  managed({ ARK_API_KEY: "no-network" });
  const id = createPhotoMix();
  const success = respond;
  let finish;
  const started = new Promise((resolve) => {
    respond = (req) => new Promise((done) => {
      finish = () => done(success(req));
      resolve();
    });
  });
  const pending = state().runMix(id);
  await started;
  assert.equal(find(id).status, "running");
  await state().runMix(id);
  assert.equal(calls.length, 1);
  state().updateNode(id, { note: "改成清晨" });
  assert.equal(find(id).status, "ready");
  assert.equal(find(id).runMessage, undefined);
  finish();
  await pending;
  assert.equal(find(id).artwork.image, find(1).image);
  respond = success;
  await state().runMix(id);
  assert.equal(find(id).artwork.isAiGeneratedImage, true);
  assert.equal(calls.length, 2);
});

test("未启用生图时混搭明确提示失败并保留底图", async () => {
  const id = createPhotoMix();
  await state().runMix(id);
  assert.equal(calls.length, 0);
  assert.equal(find(id).status, "error");
  assert.ok(find(id).lastRunMeta.error);
  assert.equal(find(id).artwork.image, find(1).image);
  assert.ok(!find(id).artwork.isAiGeneratedImage);
});

test("拖线沿用所选方向，上游 AI 图片仅作本机预览，可随时切换底图", () => {
  patch(6, { status: "ready", stale: false, directions: gen().directions.map((d) => ({
    ...d, artwork: { ...d.artwork, mode: "visual", image: d.label, isAiGeneratedImage: true },
  })) });
  const [a, b] = gen().directions;
  state().selectDirectionTarget(6, a.id);
  const id = state().addNodeConnected(6, "mix", 500, 40);
  assert.equal(find(id).mixPicks.image, "gen:6:" + a.id);
  assert.equal(find(id).artwork.image, a.label);
  assert.equal(find(id).artwork.isAiGeneratedImage, false);
  const key = "gen:6:" + b.id;
  state().updateNode(id, { mixPicks: { image: key, layout: key } });
  assert.equal(find(id).artwork.image, b.label);
  assert.equal(find(id).stale, false);
  assert.equal(calls.length, 0);
});

test("手动接线沿用单选方向，混搭的版式索引不能替代所选方向", () => {
  const edit = state().addNode("edit");
  const mockup = state().addNode("mockup");
  const picked = gen().directions[1];
  patch(6, { keepIdx: 0 });
  S.setState({ selectedDirections: [{ nodeId: 6, directionId: picked.id }] });
  state().connectNodes(6, edit);
  assert.equal(find(edit).artwork, picked.artwork);
  assert.equal(find(edit).editLink.directionId, picked.id);
  state().connectNodes(6, mockup);
  assert.equal(find(mockup).upstreamDirectionLabel, picked.label);
  state().updateNode(6, { directions: [gen().directions[0]] });
  assert.equal(find(edit).stale, true);
  assert.notEqual(find(edit).artwork, gen().directions[0].artwork);
});

test("同一张主图的多个探索分支可独立改用途，支持撤销", () => {
  const asset = state().addNode("asset");
  const a = state().addNode("generate");
  const b = state().addNode("generate");
  state().connectNodes(asset, a);
  state().connectNodes(asset, b);
  const original = find(asset).role;
  const wire = (to) => state().edges.find((e) => e.from === asset && e.to === to);
  state().setExploreImageRole(asset, a, "main");
  state().setExploreImageRole(asset, b, "reference");
  assert.equal(wire(a).imageRole, "main");
  assert.equal(wire(b).imageRole, "reference");
  assert.equal(find(asset).role, original);
  state().undo();
  assert.equal(wire(a).imageRole, "main");
  assert.equal(wire(b).imageRole, undefined);
});

test("Agent · 自动连线仅新增需要的卡，不偷用其他主图，整组可撤销", () => {
  cloud(true);
  const brief = { id: 1, kind: "brief", width: 320, x: 0, y: 0, text: "把原图背景换成草地" };
  const unrelated = { id: 9, kind: "asset", width: 320, x: 420, y: 0, role: "作为主图", image: "unrelated" };
  S.setState({ nodes: [brief, unrelated], edges: [], selectedIds: [1] });
  state().wireBrief(1, false, true);
  const target = find(10);
  assert.equal(target.kind, "generate");
  assert.ok(target.y > unrelated.y);
  assert.equal(find(11).kind, "asset");
  assert.equal(find(11).image, undefined);
  assert.deepEqual(state().edges, [{ from: 1, to: 10 }, { from: 11, to: 10, imageRole: "main" }]);
  state().wireBrief(1, false, true);
  assert.equal(state().nodes.length, 4);
  assert.equal(calls.length, 0);
  state().undo();
  assert.deepEqual(state().nodes.map(n => n.id), [1, 9]);
  assert.deepEqual(state().edges, []);
});

test("Agent · 海报只搭建探索，复用已有连线，遇到分支不做猜测", () => {
  cloud(true);
  S.setState({ nodes: [find(1)], edges: [], selectedIds: [1] });
  state().wireBrief(1);
  assert.deepEqual(state().nodes.map(n => n.kind), ["brief", "generate"]);
  state().wireBrief(1);
  assert.equal(state().nodes.length, 2);
  const edges = [...state().edges, { from: 1, to: 3 }];
  S.setState({ nodes: [...state().nodes, { ...find(2), id: 3 }], edges, selectedIds: [1] });
  state().wireBrief(1);
  assert.match(state().toast, /多个探索/);
  assert.equal(state().edges, edges);
  assert.equal(calls.length, 0);
});

test("Agent · 项目 DNA 只存激活风格，不带原始主体，手动连入后仍可独立复用", async () => {
  const { buildLocalDecomposition } = await import(source("core/designDeconstruct.ts"));
  const { collectUpstreamNodes } = await import(source("store/graphHelpers.ts"));
  const design = buildLocalDecomposition({ analyzedColors: ["#AB1155", "#154589"], analyzedPaletteName: "私有色系" });
  design.subject.cutoutImage = "private-cutout";
  design.subject.label = "private-subject";
  const card = { kind: "dna", id: 9, width: 320, x: 120, y: 1000, decomposition: design, dnaActiveDims: ["palette"] };
  S.setState({ nodes: [find(1), card], edges: [], selectedIds: [1] });
  state().saveProjectDna(9);
  const notes = state().agentNotes;
  assert.deepEqual(notes.memory.dimensions, ["palette"]);
  assert.doesNotMatch(JSON.stringify(notes), /private-/);
  state().wireBrief(1);
  assert.equal(collectUpstreamNodes(state().nodes, state().edges, 10).some(n => n.kind === "dna"), false);
  state().wireBrief(1, true);
  const copy = collectUpstreamNodes(state().nodes, state().edges, 10).find(n => n.kind === "dna");
  assert.deepEqual(copy.colors, ["#AB1155", "#154589"]);
  assert.notEqual(copy.id, 9);
  assert.equal(calls.length, 0);
  const data = { ...workspace(Date.now(), state().nodes), edges: state().edges, graphVersion: 2, agentNotes: notes };
  await saveWorkspaceToIndexedDb(data, "agent-private");
  const restored = await loadWorkspaceFromIndexedDb("agent-private");
  assert.equal(restored.agentNotes.memory.design.palette.name, "私有色系");
  assert.equal(await loadWorkspaceFromIndexedDb("agent-other"), null);
  const recipe = JSON.stringify(buildRecipeFile("模板", state().nodes, state().edges));
  assert.doesNotMatch(recipe, /私有色系|private-cutout|agentNotes|projectDnaSnapshot/);
  state().saveProjectDna();
  assert.equal(state().agentNotes.memory, undefined);
  assert.equal(find(copy.id).decomposition.palette.name, "私有色系");
});

test("Agent · 反馈可撤回，仅在对应方向明确换版时附带，不改变邻稿", async () => {
  await state().runExplore(6);
  const [a,b] = gen().directions;
  state().rateDirection(6, a.id, "color");
  state().rateDirection(6, a.id, "color");
  assert.equal(state().agentNotes.feedback.length, 0);
  state().rateDirection(6, a.id, "layout");
  assert.equal(calls.length, 0);
  cloud();
  await state().retryDirectionSlot(6, 0);
  assert.match(JSON.stringify(calls), /重新安排视觉重心/);
  assert.equal(gen().directions[1].id, b.id);
  assert.notEqual(gen().directions[0].id, a.id);
  calls.length = 0;
  await state().retryDirectionSlot(6, 1);
  assert.doesNotMatch(JSON.stringify(calls), /重新安排视觉重心/);
});

test("Agent · 参考图不能充当待编辑主图，已有参考线与其他节点保持原样", () => {
  cloud(true);
  const brief = { id: 1, kind: "brief", text: "把原图背景换成草地", x: 0, y: 0, width: 320 };
  const ref = { id: 2, kind: "asset", image: "private-reference", role: "作为主图", x: 0, y: 550, width: 320 };
  const edge = { from: 2, to: 3, imageRole: "reference" };
  S.setState({ nodes: [brief, ref, { id: 3, kind: "generate", x: 500, y: 0, width: 668 }],
    edges: [{ from: 1, to: 3 }, edge], selectedIds: [1] });
  state().wireBrief(1, false, true);
  assert.equal(find(2).role, "作为主图");
  assert.deepEqual(state().edges[1], edge);
  assert.equal(find(4).image, undefined);
  assert.deepEqual(state().edges[2], { from: 4, to: 3, imageRole: "main" });
  assert.equal(calls.length, 0);
});

const workflowPrompt = "帮我提取第一张图片的配色，参考第二张图片的构图，给第三张产品图生成三个不同风格的方案。";
const workflowPhotos = [1, 2, 3].map((id) => ({
  id, kind: "asset", role: "只作参考", referenceOnly: true, image: "private-photo-" + id,
  name: "private-name-" + id, x: 0, y: id * 500, width: 320, analyzedSize: [500, 500],
  analyzedColors: ["#99000" + id, "#117733"], analyzedLock: "#99000" + id, analyzedFocus: "重心偏左" + id,
}));
const { planWorkflow } = await import(source("core/workflowPlan.ts"));
const { collectExploreInputs } = await import(source("store/explorationPipeline.ts"));
const inputsFor = (id) => collectExploreInputs(state().nodes, state().edges, find(id), new Set());

test("一句话流程 · 序号、配色、构图、主图及方向数量实际进入探索，单步撤销不改原图", async () => {
  cloud(true);
  S.setState({ nodes: workflowPhotos, edges: [] });
  const id = await state().buildWorkflow(workflowPrompt, planWorkflow(workflowPrompt), [1,2,3]);
  assert.equal(find(id).directionCount, 3);
  assert.equal(find(id).mode, "visual");
  assert.equal(state().edges.length, 6);
  assert.deepEqual(state().nodes.slice(0,3), workflowPhotos);
  assert.deepEqual(state().nodes.find(n => n.kind === "dna").dnaActiveDims, ["composition"]);
  const result = inputsFor(id);
  assert.equal(result.ok, true, result.error);
  assert.equal(result.data.img, "private-photo-3");
  assert.deepEqual(result.data.pal.colors, workflowPhotos[0].analyzedColors);
  assert.match(result.data.dnaInstruction, /重心偏左2/);
  assert.doesNotMatch(JSON.stringify(result.data.photos), /private-photo-[12]/);
  assert.equal(calls.length, 0);
  const data = { ...workspace(Date.now(), state().nodes), edges: state().edges, graphVersion: 2 };
  await saveWorkspaceToIndexedDb(data, "workflow");
  const restored = await loadWorkspaceFromIndexedDb("workflow");
  assert.deepEqual(restored.edges, state().edges);
  assert.doesNotMatch(JSON.stringify(buildRecipeFile("模板", state().nodes, state().edges)), /private-|workflowSlot|帮我提取/);
  state().undo();
  assert.deepEqual(state().nodes, workflowPhotos);
  assert.equal(state().edges.length, 0);
});

test("一句话流程 · 未选图只建编号空位，上传后取色一次，重复提交不新增，缺图禁止请求", async () => {
  cloud(true);
  const brief = { id: 4, kind: "brief", text: workflowPrompt, x: 600, y: 0, width: 320 };
  S.setState({ nodes: [...workflowPhotos, brief], edges: [] });
  state().wireBrief(4, false, true);
  const graph = state().edges;
  assert.equal(graph.length, 6);
  assert.ok(graph.every(e => e.from > 3));
  const id = graph.find(e => e.from === 4).to;
  assert.match(inputsFor(id).error, /上传图 1/);
  await state().runExplore(id);
  assert.equal(calls.length, 0);
  state().wireBrief(4);
  assert.deepEqual(state().edges, graph);
  for (const photo of workflowPhotos) {
    const assetId = graph.find(e => e.workflowSlot === photo.id).from;
    const { image, analyzedColors, analyzedFocus, analyzedSize } = photo;
    state().updateNode(assetId, { image, analyzedColors, analyzedFocus, analyzedSize });
  }
  const result = inputsFor(id);
  assert.equal(result.ok, true, result.error);
  assert.equal(result.data.img, "private-photo-3");
  assert.deepEqual(result.data.pal.colors, workflowPhotos[0].analyzedColors);
  state().updateNode(graph.find(e => e.workflowSlot === 1).from, { analyzedColors: ["#000000"] });
  assert.deepEqual(inputsFor(id).data.pal.colors, workflowPhotos[0].analyzedColors);
  state().updateBriefText(4, workflowPrompt.replace("三个", "两个"));
  state().wireBrief(4, false, true);
  assert.equal(find(id).directionCount, 2);
  assert.deepEqual(state().edges, graph);
  assert.equal(calls.length, 0);
});

test("一句话流程 · 需求卡复用空探索和指明的图片，冲突或无效来源不会产生半条链路", () => {
  const brief = { id: 4, kind: "brief", text: workflowPrompt, x: 600, y: 0, width: 320 };
  const target = { id: 5, kind: "generate", x: 1100, y: 0, width: 660 };
  const edges = [{from: 4, to: 5}];
  S.setState({ nodes: [...workflowPhotos, brief, target], edges });
  state().wireBrief(4, false, true, [1, 2, 8888]);
  assert.equal(state().edges, edges);
  assert.equal(state().nodes.length, 5);
  state().wireBrief(4, false, true, [3, 1, 2]);
  assert.equal(inputsFor(5).data.img, "private-photo-2");
  assert.deepEqual(inputsFor(5).data.pal.colors, workflowPhotos[2].analyzedColors);
  assert.match(inputsFor(5).data.dnaInstruction, /重心偏左1/);
  assert.equal(state().nodes.length, 7);
  const wires = state().edges;
  state().updateBriefText(4, "图一和图二都作为主图，图三取色，生成三个方向");
  state().wireBrief(4);
  assert.equal(state().edges, wires);
  assert.equal(calls.length, 0);
});

test("一句话流程 · 普通海报按需求设置方向数和画幅，窄屏入口沿用原逻辑", () => {
  const brief = { id: 1, kind: "brief", text: "设计4版 9:16 活动海报，标题「三张照片」", x: 0, y: 0, width: 320 };
  S.setState({ nodes: [brief], edges: [] });
  state().wireBrief(1, false, true);
  assert.equal(find(2).ratio, "9:16");
  assert.equal(find(2).directionCount, 4);
  state().undo();
  state().wireBrief(1, false, true, false);
  assert.equal(find(2).directionCount, undefined);
  assert.equal(find(2).ratio, undefined);
});

test("一句话流程 · 多维度只连一张拆解卡，未分析的语义特征拦截生成", async () => {
  cloud(true);
  S.setState({ nodes: workflowPhotos, edges: [] });
  const prompt = "图1做主图，图2参考材质和光影，图3提取配色，做3版海报";
  const id = await state().buildWorkflow(prompt, planWorkflow(prompt), [1,2,3]);
  assert.equal(state().nodes.filter(n => n.kind === "dna").length, 1);
  assert.match(inputsFor(id).error, /光影|材质/);
  await state().runExplore(id);
  assert.equal(calls.length, 0);
});

const perfumeGoal = "帮我给这款香水做一组高级、有呼吸感的电商宣传图，突出瓶身的通透感。";
const perfumePlan = {
  mode: "visual", count: 3, ratio: "4:5", axis: "style", divergence: "faithful",
  protectProduct: true, slots: [{role: "main", dimensions: []}],
};
const perfumeBrief = {kind: "brief", id: 1, text: perfumeGoal, x: 600, y: 0, width: 320};

test("AI 规划 · 复杂需求直接规划一次并保留主体，支持一步撤销", async () => {
  cloud(true);
  S.setState({ nodes: [perfumeBrief], edges: [] });
  respond = () => reply(perfumePlan);
  state().wireBrief(1, false, true);
  assert.equal(state().approval, null);
  await tick();
  assert.equal(calls.length, 1);
  const req = JSON.parse(calls[0].body.messages[1].content);
  assert.equal(req.operation, "workflow");
  assert.equal(req.imageCount, 0);
  assert.equal(req.text, perfumeGoal);
  const target = state().nodes.find(n => n.kind === "generate");
  assert.equal(target.productProtectionMode, "ai_preserve");
  assert.equal(target.exploreDimension, "style");
  assert.equal(target.divergence, "faithful");
  assert.equal(target.directionCount, 3);
  assert.equal(target.ratio, "4:5");
  assert.equal(target.aiWorkflow, true);
  assert.match(inputsFor(target.id).error, /上传图 1/);
  assert.equal(state().edges.length, 2);
  state().wireBrief(1);
  assert.equal(state().approval, null);
  assert.equal(calls.length, 1);
  state().undo();
  assert.deepEqual(state().nodes, [perfumeBrief]);
});

test("AI 规划 · 关闭读图时只发送文字和图片数量，按模型分工生成可用色板和构图，无生图调用", async () => {
  cloud(true);
  S.setState({ nodes: workflowPhotos, edges: [] });
  respond = () => reply({...perfumePlan, slots: [
    {role:"traits",dimensions:["composition"]}, {role:"main",dimensions:[]}, {role:"traits",dimensions:["palette"]},
  ]});
  const run = state().planCreativeWorkflow({prompt: perfumeGoal, sources:[1,2,3], main:2, textOnly:true});
  assert.equal(state().approval, null);
  const id = await run;
  assert.equal(calls.length, 1);
  assert.doesNotMatch(JSON.stringify(calls[0].body), /private-|image_url|data:image/);
  const inputs = inputsFor(id);
  assert.equal(inputs.ok, true, inputs.error);
  assert.equal(inputs.data.img, "private-photo-2");
  assert.match(inputs.data.dnaInstruction, /重心偏左1/);
  assert.deepEqual(inputs.data.pal.colors, workflowPhotos[2].analyzedColors);
  assert.deepEqual(state().nodes.slice(0, 3), workflowPhotos);
});

test("AI 规划 · 用户改写需求后丢弃过期响应，错误结果不落图且可本地搭建", async () => {
  cloud(true);
  S.setState({ nodes: [perfumeBrief], edges: [] });
  const deferred = Promise.withResolvers();
  respond = () => deferred.promise;
  const task = state().planCreativeWorkflow({briefId: 1, prompt: perfumeGoal, sources:[]});
  await tick();
  state().updateBriefText(1, "另一条需求");
  deferred.resolve(reply(perfumePlan));
  assert.equal(await task, undefined);
  assert.equal(state().planningWorkflow, undefined);
  assert.equal(state().nodes.length, 1);
  state().updateBriefText(1, perfumeGoal);
  respond = () => reply({...perfumePlan, action:"delete", slots:[]});
  state().wireBrief(1);
  await tick();
  assert.match(state().toast, /无效/);
  assert.equal(state().nodes.length, 1);
  state().toastAction.onClick();
  assert.equal(state().nodes.filter(n => n.kind === "generate").length, 1);
  assert.equal(calls.length, 2);
});

test("AI 规划 · 已明确的图片分工、简单任务和离线环境不弹规划确认", () => {
  for (const [text, online] of [[workflowPrompt, true], ["画一张咖啡海报", true], [perfumeGoal, false]]) {
    S.setState({nodes:[{...perfumeBrief,text}],edges:[],aiConfig:initial.aiConfig});
    if (online) cloud(true);
    state().wireBrief(1, false, true);
    assert.equal(state().approval, null);
    assert.ok(state().nodes.some(n => n.kind === "generate"));
  }
  assert.equal(calls.length,0);
});

const { readFileSync: readWorkflowImage } = await import("node:fs");
const visualInputs = workflowPhotos.map((node, i) => ({
  ...node, image: "data:image/jpeg;base64," + readWorkflowImage("public-assets/website/previews/" +
    ["poppy", "alps", "bloom"][i] + ".jpg").toString("base64"),
}));
const visualPlan = { ...perfumePlan, slots: [
  {role: "traits", dimensions: ["lighting", "composition"], observed: {lighting: ["暖色侧光"], composition:"上方留白", material:"不应带入"}},
  {role: "main", dimensions: []},
  {role: "traits", dimensions: ["palette"]},
] };

test("读图规划 · 直接发送选中图片并保留顺序，按实际维度复用观察，单次请求", async () => {
  cloud(true);
  S.setState({ nodes: visualInputs, edges: [] });
  respond = () => reply({workflow:visualPlan});
  const expected = [find(3).image,find(1).image,find(2).image];
  const run = state().planCreativeWorkflow({prompt:perfumeGoal, sources:[3,1,2]});
  assert.equal(state().approval, null);
  const id = await run;
  assert.equal(calls.length,1);
  const [system, message] = calls[0].body.messages;
  assert.match(system.content,/不要默认第一张/);
  assert.deepEqual(message.content.filter(v => v.type === "image_url").map(v => v.image_url.url),expected);
  assert.doesNotMatch(message.content[0].text,/data:image|private-name/);
  assert.equal(find(id).visionWorkflow,true);
  const result = inputsFor(id);
  assert.equal(result.ok,true,result.error);
  assert.equal(result.data.img,find(1).image);
  assert.deepEqual(result.data.pal.colors,find(2).analyzedColors);
  assert.match(result.data.dnaInstruction,/暖色侧光/);
  assert.match(result.data.dnaInstruction,/上方留白/);
  assert.doesNotMatch(result.data.dnaInstruction,/不应带入/);
  assert.deepEqual(state().nodes.slice(0,3),visualInputs);
  assert.doesNotMatch(JSON.stringify(buildRecipeFile("模板",state().nodes,state().edges)),/data:image|暖色侧光|上方留白|private-name/);
  state().updateNode(3,{image:"new-picture"});
  assert.match(inputsFor(id).error,/光影/);
});

test("读图规划 · 进行中更换图片会拒绝落图，不产生错误连线", async () => {
  cloud(true);
  S.setState({ nodes:visualInputs, edges:[] });
  const deferred = Promise.withResolvers();
  respond = () => deferred.promise;
  const stale = state().planCreativeWorkflow({ prompt:perfumeGoal, sources:[2] });
  await tick();
  state().updateNode(2, { image:find(3).image });
  deferred.resolve(reply({workflow:perfumePlan}));
  await assert.rejects(stale,/素材/);
  assert.equal(state().edges.length,0);
});

test("读图规划 · 仅提供视觉模型时走视觉任务，失败不偷偷改用文字任务", async () => {
  cloud(true);
  const vision = { provider:"test",model:"vl",units:4,version:"v1" };
  S.setState({ nodes:visualInputs, edges:[], aiConfig:{ ...state().aiConfig, platform:{
    quality:"balanced",routes:{vision},maxTask:10,
  }}});
  respond = () => Response.json({error:"读图服务不可用"},{status:503});
  const run = state().planCreativeWorkflow({prompt:perfumeGoal,sources:[3,1]});
  assert.equal(state().approval, null);
  await assert.rejects(run,/读图服务不可用/);
  assert.equal(calls.length,1);
  assert.equal(calls[0].task,"vision");
  assert.equal(calls[0].body.images.length,2);
  assert.equal(state().edges.length,0);
});

test("需求卡自动规划 · 原图与成稿保留，新分支继承锁定内容并可一步撤销", async () => {
  cloud(true);
  const brief = { ...perfumeBrief, id: 4, text: "我会给你一个主图", lockedFacts: {title: "原题"}, lockedSnippets: ["原文"] };
  const gen = {id: 5, kind: "generate", x: 1100, y: 0, width: 600, directions: [{ id: "original", label: "A" }]};
  const nodes = [...visualInputs, brief, gen];
  const edges = [{from:4,to:5}, {from:2,to:5,imageRole:"main"}];
  S.setState({nodes,edges});
  respond = () => reply(perfumePlan);
  state().wireBrief(4, false, false, { manual: true, fork: true, planningImages: [2], mainId: 2 });
  assert.equal(state().approval, null);
  await tick();
  assert.equal(calls.length, 1);
  assert.deepEqual(state().nodes.slice(0, nodes.length), nodes);
  assert.deepEqual(state().edges.slice(0, edges.length), edges);
  const next = state().nodes.find(n => n.aiWorkflow);
  const copy = state().nodes.find(n => n.kind === "brief" && n.id !== brief.id);
  assert.deepEqual(copy.lockedFacts, brief.lockedFacts);
  assert.deepEqual(copy.lockedSnippets, brief.lockedSnippets);
  assert.deepEqual(state().edges.filter(e => e.to === next.id).map(e => e.from), [copy.id, 2]);
  state().undo();
  assert.deepEqual(state().nodes, nodes);
  assert.deepEqual(state().edges, edges);
});

const sheep = "我想要一个小绵羊的各种风格，包括3d，扁平，贴纸风";
test("指定画风 · 模型只返回探索时补全共享主图与三个可选参考，文字也能启动", async () => {
  cloud(true);
  S.setState({nodes:[{...perfumeBrief,text:sheep}],edges:[]});
  respond = () => reply({ ...perfumePlan, protectProduct:false, axis:"smart", slots:[] });
  state().wireBrief(1, false, true);
  assert.equal(state().approval, null);
  await tick();
  const target = state().nodes.find(n => n.kind === "generate");
  assert.equal(target.exploreDimension,"style");
  assert.equal(target.directionCount,3);
  assert.deepEqual(target.styleDirections,["3D","扁平","贴纸"]);
  const inputs = state().edges.filter(e => e.to === target.id && e.imageRole);
  assert.deepEqual(inputs.map(e => e.imageRole),["main","reference","reference","reference"]);
  assert.deepEqual(inputs.map(e => e.styleIndex),[undefined,0,1,2]);
  assert.equal(calls.length,1);
  const empty = inputsFor(target.id);
  assert.ok(empty.ok,empty.error);
  assert.equal(empty.data.requiresSource,false);
  const {styleTransferJob,explorationImagePrompt} = await import(source("store/explorationPipeline.ts"));
  for (const [i,name] of target.styleDirections.entries()) {
    const job = styleTransferJob({...empty.data, gen:target, multiImageSupported:true});
    const prompt = explorationImagePrompt(empty.data,target,job,i,"glass",2);
    assert.match(prompt,/小绵羊/);
    assert.ok(prompt.includes(name),prompt);
    for (const other of target.styleDirections.filter(s => s !== name))
      assert.ok(!prompt.includes(other),prompt);
  }
  for (const [i,node] of visualInputs.entries()) patch(inputs[i].from,{image:node.image});
  const filled = inputsFor(target.id);
  assert.ok(filled.ok,filled.error);
  assert.equal(filled.data.img,visualInputs[0].image);
  assert.deepEqual(filled.data.photos.filter(p=>!p.required).map(p=>p.styleIndex),[0,1]);
  assert.ok(!filled.data.styleCache);
  assert.equal(calls.length,1);
});

test("指定画风 · 离线自动连线也支持逐个风格，不调用模型", () => {
  S.setState({nodes:[{...perfumeBrief,text:sheep}],edges:[]});
  state().wireBrief(1, false, true);
  assert.equal(state().nodes.filter(n=>n.kind==="asset").length,4);
  assert.equal(calls.length,0);
});

test("材质任务 · 仅明确要求换材质时另连转换节点，不执行生图", () => {
  S.setState({nodes:[{...perfumeBrief,text:"设计一只小绵羊，生成后再换成玻璃材质"}],edges:[]});
  state().wireBrief(1,false,true);
  const output = state().nodes.find(n=>n.kind==="generate");
  const finish = state().nodes.find(n=>n.kind==="material");
  assert.equal(finish.materialSettings.preset,"glass");
  assert.ok(state().edges.some(e=>e.from===output.id&&e.to===finish.id));
  assert.equal(calls.length,0);
});

test("模型编排 · 关键词调用一次，按模型生成两支、混搭、精修和样机，可整体撤销",async () => {
  cloud(true);
  const brief = {...perfumeBrief,text:"品牌周边，瓶身，礼赠方案"};
  S.setState({nodes:[brief],edges:[]});
  const steps = [
    {kind:"mutation",from:0}, {kind:"material",from:0,preset:"ceramic"},
    {kind:"mix",from:[1,2]}, {kind:"edit",from:3}, {kind:"mockup",from:4,scene:"magazine"},
  ];
  respond = () => reply({...perfumePlan,protectProduct:false,slots:[],steps});
  state().wireBrief(1,false,false,{manual:true,planningImages:[]});
  assert.equal(state().approval, null);
  await tick();
  assert.equal(calls.length,1);
  const [root,explore,variant,finish,mix,edit,preview] = state().nodes;
  assert.deepEqual(state().nodes.map(n=>n.kind),["brief","generate","mutation","material","mix","edit","mockup"]);
  assert.equal(finish.materialSettings.preset,"ceramic");
  assert.equal(preview.mockup.sceneId,"magazine");
  assert.deepEqual(state().edges.map(e=>[e.from,e.to]),[
    [root.id,explore.id],[explore.id,variant.id],[explore.id,finish.id],[variant.id,mix.id],
    [finish.id,mix.id],[mix.id,edit.id],[edit.id,preview.id],
  ]);
  assert.deepEqual(explore.directions,[]);
  state().undo();
  assert.deepEqual(state().nodes,[brief]);
  assert.deepEqual(state().edges,[]);
});

test("模型编排 · 图号分工只选了第二张时保留空位和原图，额外步骤仍由模型规划",async () => {
  cloud(true);
  const brief = {...perfumeBrief,id:4,text:"图1取色，图2做主图，生成三个方向"};
  S.setState({nodes:[...visualInputs,brief],edges:[]});
  respond = () => reply({...perfumePlan,slots:[],protectProduct:false,steps:[{kind:"edit",from:0}]});
  state().wireBrief(4,false,false,{manual:true,planningImages:[],fixedBindings:[undefined,2]});
  assert.equal(state().approval, null);
  await tick();
  assert.equal(calls.length,1);
  assert.ok(state().edges.some(e=>e.from===2 && e.imageRole==="main" && e.workflowSlot===2));
  assert.ok(state().nodes.some(n=>n.kind==="palette"&&n.pendingSample));
  assert.ok(state().nodes.some(n=>n.kind==="edit"));
});

test("设计需求 · 英文画幅下两版各自上墙，绑定 A、B 并只请求一次规划", async () => {
  cloud(true);
  const brief = {...perfumeBrief,text:"Create two 4:5 posters. Show each on a street wall."};
  S.setState({nodes:[brief],edges:[]});
  const steps = [1,2].map(direction=>({kind:"mockup",scene:"street_wall",from:0,direction}));
  respond = () => reply({...perfumePlan,mode:"poster",count:2,protectProduct:false,slots:[],steps});
  state().wireBrief(1,false,false,{manual:true,planningImages:[]});
  await tick();
  assert.equal(calls.length,1);
  const [,gen,a,b] = state().nodes;
  assert.deepEqual([gen.mode,gen.directionCount,gen.ratio,gen.directions],["poster",2,"4:5",[]]);
  assert.deepEqual([a.upstreamDirectionLabel,b.upstreamDirectionLabel],["A","B"]);
  assert.deepEqual(state().edges.map(e=>[e.from,e.to]),[[1,gen.id],[gen.id,a.id],[gen.id,b.id]]);
  state().undo();
  assert.deepEqual(state().nodes,[brief]);
});
