// Offline regression checks for the React canvas. Run via npm test.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { pathToFileURL } from "node:url";
import { setImmediate as tick } from "node:timers/promises";
const source = (file) => pathToFileURL("src/" + file).href;
registerHooks({
  resolve(id, ctx, next) {
    if (id.startsWith("@core/")) return next(source("core/" + id.slice(6)), ctx);
    if (id.startsWith("@/")) return next(source(id.slice(2)), ctx);
    return next(id, ctx);
  },
});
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
    [[{ ...item, ratio: 4 }], []],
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
