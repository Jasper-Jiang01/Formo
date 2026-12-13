import test from 'node:test';
import assert from 'node:assert/strict';

import {
  MockCanvasAdapter,
  ExplorationStore,
  checkSelectionEligibility,
  extractPaletteSnapshot,
  buildPresetProposals,
  extractJsonFromLlmOutput,
  validateAndRepairProposals,
  applyExplorationProposals,
  applyBranchToOriginal,
  contrastRatio,
  type LlmClient,
  type SceneNode,
} from '../src/features/exploration/index.ts';

/**
 * 典型 UI 评审样稿：
 * 故意让 #FFFFFF 同时出现在「顶层画框底色」与「蓝色按钮白字」中，
 * 用于验证语义分桶是否能避免暗黑主题下按钮白字被误杀。
 */
function createSampleUiFrame(): SceneNode {
  return {
    id: 'frame_original',
    name: '春季设计计划卡片',
    type: 'FRAME',
    x: 0,
    y: 0,
    width: 360,
    height: 240,
    fills: [{ type: 'SOLID', hex: '#FFFFFF' }],
    children: [
      {
        id: 'card_surface',
        name: '内容卡片',
        type: 'RECTANGLE',
        x: 16,
        y: 16,
        width: 328,
        height: 140,
        fills: [{ type: 'SOLID', hex: '#F4F6F9' }],
        strokes: [{ type: 'SOLID', hex: '#E5E7EB' }],
        hasShadow: true,
        children: [
          {
            id: 'title_text',
            name: '主标题',
            type: 'TEXT',
            x: 28,
            y: 32,
            width: 240,
            height: 28,
            textContent: '春季设计计划',
            fills: [{ type: 'SOLID', hex: '#111827' }],
          },
          {
            id: 'subtitle_text',
            name: '副标题',
            type: 'TEXT',
            x: 28,
            y: 68,
            width: 260,
            height: 20,
            textContent: '在原稿旁边看另外两种可能',
            fills: [{ type: 'SOLID', hex: '#6B7280' }],
          },
        ],
      },
      {
        id: 'cta_button',
        name: '主按钮 CTA',
        type: 'FRAME',
        x: 16,
        y: 174,
        width: 120,
        height: 44,
        fills: [{ type: 'SOLID', hex: '#2563EB' }],
        children: [
          {
            id: 'cta_label',
            name: '按钮文字',
            type: 'TEXT',
            x: 34,
            y: 186,
            width: 84,
            height: 20,
            textContent: '开始探索',
            fills: [{ type: 'SOLID', hex: '#FFFFFF' }], // 与根底色同为 #FFFFFF！
          },
        ],
      },
      {
        id: 'cover_photo',
        name: '配图',
        type: 'IMAGE',
        x: 160,
        y: 174,
        width: 184,
        height: 44,
        fills: [{ type: 'IMAGE' }],
      },
    ],
  };
}

test('1. 复合语义分桶：同色 #FFFFFF 拆分为画布底色与按钮白字，且保留照片提示', () => {
  const adapter = new MockCanvasAdapter('doc_1', [createSampleUiFrame()]);
  adapter.setSelection(['frame_original']);

  assert.equal(checkSelectionEligibility(adapter).eligible, true);

  const snapshot = extractPaletteSnapshot(adapter, 'frame_original');
  assert.equal(snapshot.warnings.hasImage, true);
  assert.equal(snapshot.warnings.hasShadow, true);

  const whiteBgToken = snapshot.tokens.find((t) => t.role === 'canvas_bg' && t.hex === '#FFFFFF');
  const buttonTextToken = snapshot.tokens.find((t) => t.role === 'text' && t.hex === '#FFFFFF');
  const accentToken = snapshot.tokens.find((t) => t.role === 'accent' && t.hex === '#2563EB');

  assert.ok(whiteBgToken, '应提取出顶层白色画布底色');
  assert.ok(accentToken, '应识别主按钮为 accent 色桶');
  assert.ok(buttonTextToken, '应单独拆分出按钮内的白色文字色桶');
  assert.notEqual(whiteBgToken.id, buttonTextToken.id, '画布白底与按钮白字绝不能混为同一色桶');
  assert.equal(buttonTextToken.on, accentToken.id, '按钮文字应准确绑定到按钮 accent 背景桶');
});

test('2. 预设映射 + WCAG 4.5:1 对比度护栏：自动修正低对比度文本并拦截雷同方案', () => {
  const adapter = new MockCanvasAdapter('doc_1', [createSampleUiFrame()]);
  const snapshot = extractPaletteSnapshot(adapter, 'frame_original');

  // 预设验证：所有文本对比度必须 >= 4.5
  const presetProposals = buildPresetProposals(snapshot, 'day-night-review');
  const checkedPresets = validateAndRepairProposals(snapshot, presetProposals);
  for (const proposal of checkedPresets) {
    for (const token of snapshot.tokens) {
      if (token.role !== 'text') continue;
      const bgId = token.on ?? snapshot.tokens.find((t) => t.role === 'canvas_bg')!.id;
      const ratio = contrastRatio(proposal.tokenMap[token.id]!, proposal.tokenMap[bgId]!);
      assert.ok(
        ratio >= 4.5,
        `方案「${proposal.directionName}」文字 ${token.id} 对比度不足: ${ratio.toFixed(2)}`
      );
    }
  }

  // 故意构造糟糕对比度的 AI 输出，验证护栏自动拉回 >= 4.5
  const badContrastMapA = { ...checkedPresets[0].tokenMap };
  const badContrastMapB = { ...checkedPresets[1].tokenMap };
  const textTokens = snapshot.tokens.filter((t) => t.role === 'text');
  for (const t of textTokens) {
    // 故意把文字设成与对应背景几乎同色
    const bgHex = t.on ? badContrastMapA[t.on]! : '#FFFFFF';
    badContrastMapA[t.id] = bgHex;
  }

  const repaired = validateAndRepairProposals(snapshot, [
    { directionName: '测试浅版', rationale: '', source: 'ai', tokenMap: badContrastMapA },
    { directionName: '测试深版', rationale: '', source: 'ai', tokenMap: badContrastMapB },
  ]);

  assert.ok((repaired[0].contrastFixes ?? 0) >= textTokens.length, '应触发对比度自动修复');
  for (const t of textTokens) {
    const bgHex = t.on ? repaired[0].tokenMap[t.on]! : '#FFFFFF';
    assert.ok(contrastRatio(repaired[0].tokenMap[t.id]!, bgHex) >= 4.5);
  }

  // 故意构造两套完全雷同的方案，验证护栏拦截
  assert.throws(
    () =>
      validateAndRepairProposals(snapshot, [
        { directionName: '雷同 A', rationale: '', source: 'ai', tokenMap: checkedPresets[0].tokenMap },
        { directionName: '雷同 B', rationale: '', source: 'ai', tokenMap: { ...checkedPresets[0].tokenMap } },
      ]),
    /过于接近/
  );
});

test('3. Qwen3 容错解析：自动剥离 <think> 思考块与 Markdown 代码围栏', () => {
  const raw = `<think>
用户想要浅色花园和夜晚音乐节两版，我需要保证文字对比度大于 4.5。
</think>
\`\`\`json
{
  "proposals": [
    { "directionName": "浅色花园", "rationale": "清爽绿意", "tokenMap": { "t1": "#F4F8F3" } },
    { "directionName": "夜晚音乐节", "rationale": "霓虹夜幕", "tokenMap": { "t1": "#120E1D" } }
  ]
}
\`\`\``;

  const parsed = extractJsonFromLlmOutput(raw) as { proposals: Array<{ directionName: string }> };
  assert.equal(parsed.proposals.length, 2);
  assert.equal(parsed.proposals[0]!.directionName, '浅色花园');
  assert.equal(parsed.proposals[1]!.directionName, '夜晚音乐节');
});

test('4. 端到端创建、防碰撞避让、独立编辑、分层撤销与一键回填原稿', () => {
  const original = createSampleUiFrame();
  // 在原稿紧邻右侧放置一个障碍画框，验证新副本会自动避让
  const obstacle: SceneNode = {
    id: 'frame_obstacle',
    name: '已有邻近画框',
    type: 'FRAME',
    x: 424,
    y: 0,
    width: 360,
    height: 240,
    fills: [{ type: 'SOLID', hex: '#EEEEEE' }],
  };

  const adapter = new MockCanvasAdapter('doc_1', [original, obstacle]);
  adapter.setSelection(['frame_original']);

  const snapshot = extractPaletteSnapshot(adapter, 'frame_original');
  const proposals = validateAndRepairProposals(
    snapshot,
    buildPresetProposals(snapshot, 'spring-mood')
  );

  const created = applyExplorationProposals(adapter, snapshot, proposals);
  assert.equal(created.branches.length, 2);
  assert.equal(adapter.getTopLevelFrames().length, 4);

  // 校验防碰撞：两个新副本都不与 obstacle 重叠
  for (const branch of created.branches) {
    const overlapsObstacle = !(
      branch.bounds.x + branch.bounds.width <= obstacle.x ||
      obstacle.x + obstacle.width <= branch.bounds.x ||
      branch.bounds.y + branch.bounds.height <= obstacle.y ||
      obstacle.y + obstacle.height <= branch.bounds.y
    );
    assert.equal(overlapsObstacle, false, `副本「${branch.directionName}」不应与邻近画框重叠`);
  }

  // 校验原稿丝毫未动
  const untouchedOriginal = adapter.getTopLevelFrame('frame_original')!;
  assert.equal((untouchedOriginal.fills![0] as { hex: string }).hex, '#FFFFFF');

  // 校验副本互相独立：手改副本 1 文案，原稿与副本 2 均不变
  const branch1Id = created.branches[0]!.frameId;
  const branch2Id = created.branches[1]!.frameId;
  adapter.manualEditText(branch1Id, [0, 0], '春季花园版标题');

  assert.equal(adapter.getTopLevelFrame(branch1Id)!.children![0]!.children![0]!.textContent, '春季花园版标题');
  assert.equal(adapter.getTopLevelFrame('frame_original')!.children![0]!.children![0]!.textContent, '春季设计计划');
  assert.equal(adapter.getTopLevelFrame(branch2Id)!.children![0]!.children![0]!.textContent, '春季设计计划');

  // 校验分层撤销：第 1 次撤销只撤手改，第 2 次撤销整轮移除两版，重做恢复
  assert.equal(adapter.undo(), true);
  assert.equal(adapter.getTopLevelFrame(branch1Id)!.children![0]!.children![0]!.textContent, '春季设计计划');
  assert.equal(adapter.getTopLevelFrames().length, 4);

  assert.equal(adapter.undo(), true);
  assert.equal(adapter.getTopLevelFrames().length, 2);

  assert.equal(adapter.redo(), true);
  assert.equal(adapter.getTopLevelFrames().length, 4);

  // 校验「一键应用分支配色回原稿」及单步撤销恢复原稿
  const darkBranchId = created.branches[1]!.frameId;
  const applyRes = applyBranchToOriginal(adapter, darkBranchId);
  assert.equal(applyRes.parentFrameId, 'frame_original');
  assert.ok(applyRes.appliedColors > 0);
  const recoloredOriginal = adapter.getTopLevelFrame('frame_original')!;
  assert.equal((recoloredOriginal.fills![0] as { hex: string }).hex, '#120E1D');

  // 单步撤销回填，原稿立刻恢复纯白底色
  assert.equal(adapter.undo(), true);
  assert.equal((adapter.getTopLevelFrame('frame_original')!.fills![0] as { hex: string }).hex, '#FFFFFF');
});

test('5. 创建第二个副本中途失败时，整轮事务完整回滚不留半成品', () => {
  const adapter = new MockCanvasAdapter('doc_1', [createSampleUiFrame()]);
  adapter.setSelection(['frame_original']);
  adapter.failOnCloneCount = 2; // 模拟克隆第 2 个副本时抛错

  const snapshot = extractPaletteSnapshot(adapter, 'frame_original');
  const proposals = validateAndRepairProposals(
    snapshot,
    buildPresetProposals(snapshot, 'day-night-review')
  );

  assert.throws(() => applyExplorationProposals(adapter, snapshot, proposals), /Simulated clone failure/);
  // 回滚后页面仍然只有原始 1 个画框
  assert.equal(adapter.getTopLevelFrames().length, 1);
  assert.equal(adapter.getUndoStackLabels().length, 0);
});

test('6. 状态机竞态保护：AI 请求等待期间切换选区，旧请求自动中止且不污染状态', async () => {
  const frameA = createSampleUiFrame();
  const frameB: SceneNode = {
    ...createSampleUiFrame(),
    id: 'frame_other',
    name: '另一张画稿',
    x: 500,
  };

  let resolveSlowLlm!: (val: string) => void;
  let abortedFlag = false;

  const slowLlm: LlmClient = {
    completeJson({ signal }) {
      return new Promise((resolve, reject) => {
        signal?.addEventListener('abort', () => {
          abortedFlag = true;
          reject(new Error('Aborted'));
        });
        resolveSlowLlm = resolve;
      });
    },
  };

  const adapter = new MockCanvasAdapter('doc_1', [frameA, frameB]);
  adapter.setSelection(['frame_original']);
  const store = new ExplorationStore(adapter, slowLlm);

  store.openPopover();
  const pendingPromise = store.generateWithAi('海边日落');
  assert.equal(store.getState().status, 'loading');

  // 等待期间用户切换到另一张画框
  adapter.setSelection(['frame_other']);
  store.onSelectionChanged();

  // 即使旧请求随后返回，也已被中止且不会写入新状态
  resolveSlowLlm?.('{"proposals":[]}');
  await pendingPromise;

  assert.equal(abortedFlag, true, '切换选区时应主动 abort 在途请求');
  assert.equal(store.getState().isOpen, false);
  assert.equal(store.getState().proposals, null);
  assert.equal(adapter.getTopLevelFrames().length, 2, '绝不能对任何画框发生误写');
});

import {
  buildLayoutProposals,
  applyLayoutProposals,
  buildStyleProposals,
  applyStyleProposals,
  quantizeRgbaToSwatches,
  buildReferenceImageProposals,
  applyCrossBranchRemix,
} from '../src/features/exploration/index.ts';

test('7. 版式构图分支：同一内容生成「大图沉浸版」与「编辑杂志版」，保留文字且尺寸结构迥异', () => {
  const adapter = new MockCanvasAdapter('doc_v2', [createSampleUiFrame()]);
  adapter.setSelection(['frame_original']);
  const snapshot = extractPaletteSnapshot(adapter, 'frame_original');

  const proposals = buildLayoutProposals('focus-vs-editorial');
  const created = applyLayoutProposals(adapter, snapshot, proposals);

  assert.equal(created.dimension, 'layout');
  assert.equal(created.branches.length, 2);
  assert.equal(adapter.getTopLevelFrames().length, 3);

  const heroFrame = adapter.getTopLevelFrame(created.branches[0]!.frameId)!;
  const editorialFrame = adapter.getTopLevelFrame(created.branches[1]!.frameId)!;
  // 大图沉浸版：配图顶置 y === 0，编辑杂志版宽度 380
  const heroPhoto = heroFrame.children!.find((c) => c.type === 'IMAGE')!;
  assert.equal(heroPhoto.y, 0);
  assert.equal(editorialFrame.width, 380);
  // 一次撤销移除整轮版式探索
  assert.equal(adapter.undo(), true);
  assert.equal(adapter.getTopLevelFrames().length, 1);
});

test('8. 视觉风格 DNA 分支：新粗野海报施加 0px 直角、硬核阴影与 2.5px 粗描边，同时保证对比度 >= 4.5', () => {
  const adapter = new MockCanvasAdapter('doc_v2', [createSampleUiFrame()]);
  adapter.setSelection(['frame_original']);
  const snapshot = extractPaletteSnapshot(adapter, 'frame_original');

  const styleProposals = buildStyleProposals(snapshot, 'soft-vs-brutalist');
  const [safeA, safeB] = validateAndRepairProposals(snapshot, [
    styleProposals[0].colorProposal,
    styleProposals[1].colorProposal,
  ]);
  const created = applyStyleProposals(adapter, snapshot, [
    { ...styleProposals[0], colorProposal: safeA },
    { ...styleProposals[1], colorProposal: safeB },
  ]);

  const softFrame = adapter.getTopLevelFrame(created.branches[0]!.frameId)!;
  const brutalFrame = adapter.getTopLevelFrame(created.branches[1]!.frameId)!;

  assert.equal(softFrame.borderRadius, 30);
  assert.equal(brutalFrame.borderRadius, 0);
  assert.equal(brutalFrame.shadowStyle, 'hard');
  assert.equal(brutalFrame.strokeWidth, 2.5);
});

test('9. 参考图 OKLab 色彩聚类与浅/深双方案映射', () => {
  // 构造模拟 RGBA 像素：50% 暖橘 + 30% 深海蓝 + 20% 奶油黄
  const rgba: number[] = [];
  for (let i = 0; i < 50; i++) rgba.push(245, 115, 22, 255);
  for (let i = 0; i < 30; i++) rgba.push(25, 35, 95, 255);
  for (let i = 0; i < 20; i++) rgba.push(250, 232, 165, 255);

  const swatches = quantizeRgbaToSwatches(rgba, 5);
  assert.ok(swatches.length >= 3, '应至少提取出 3 个差异显著的主色');

  const adapter = new MockCanvasAdapter('doc_v2', [createSampleUiFrame()]);
  const snapshot = extractPaletteSnapshot(adapter, 'frame_original');
  const refProposals = buildReferenceImageProposals(snapshot, swatches, '海边日落');
  const checked = validateAndRepairProposals(snapshot, refProposals);

  assert.equal(checked[0].source, 'reference');
  assert.equal(checked[1].source, 'reference');
  assert.match(checked[0].directionName, /海边日落/);
});

test('10. 跨分支混搭 (Remix)：融合 A 版版式 + B 版风格与配色，记录多父血缘并支持单步撤销', () => {
  const adapter = new MockCanvasAdapter('doc_v2', [createSampleUiFrame()]);
  adapter.setSelection(['frame_original']);
  const snapshot = extractPaletteSnapshot(adapter, 'frame_original');

  const layoutRes = applyLayoutProposals(adapter, snapshot, buildLayoutProposals('bento-vs-wide'));
  const styleProposals = buildStyleProposals(snapshot, 'soft-vs-brutalist');
  const styleRes = applyStyleProposals(adapter, snapshot, styleProposals);

  const wideLayoutId = layoutRes.branches[1]!.frameId; // 高效横版卡 (520px 宽)
  const brutalStyleId = styleRes.branches[1]!.frameId; // 新粗野海报 (0px 直角 + 硬核阴影)

  const remixRes = applyCrossBranchRemix(adapter, {
    baseFrameId: 'frame_original',
    colorSourceId: brutalStyleId,
    layoutSourceId: wideLayoutId,
    styleSourceId: brutalStyleId,
  });

  const remixedId = remixRes.branches[0]!.frameId;
  const remixedFrame = adapter.getTopLevelFrame(remixedId)!;
  const remixedMeta = adapter.getFrameBranchMeta(remixedId)!;

  assert.equal(remixedMeta.dimension, 'remix');
  assert.ok(remixedMeta.sourceFrameIds!.includes(wideLayoutId));
  assert.ok(remixedMeta.sourceFrameIds!.includes(brutalStyleId));
  // 同时继承了横版宽构图（520px）与新粗野形态（0px 直角 + 硬核阴影）！
  assert.equal(remixedFrame.width, 520);
  assert.equal(remixedFrame.borderRadius, 0);
  assert.equal(remixedFrame.shadowStyle, 'hard');

  // 单步撤销移除混搭结果
  const countBeforeUndo = adapter.getTopLevelFrames().length;
  assert.equal(adapter.undo(), true);
  assert.equal(adapter.getTopLevelFrames().length, countBeforeUndo - 1);
});

import {
  BUILTIN_RECIPES,
  executeExplorationRecipe,
  extractReferenceSpecFromFrame,
  type ExplorationRecipe,
} from '../src/features/exploration/index.ts';

test('11. 探索配方引擎：品牌主色锁定 Skill + 生成 4 份多维方案 + 单步事务撤销', () => {
  const adapter = new MockCanvasAdapter('doc_v3', [createSampleUiFrame()]);
  adapter.setSelection(['frame_original']);

  const brandRecipe = BUILTIN_RECIPES.find((r) => r.id === 'recipe_brand_guardrail_4x')!;
  const created = executeExplorationRecipe(adapter, 'frame_original', brandRecipe);

  assert.equal(created.branches.length, 4, '应精准生成配方指定的 4 份方案');
  assert.equal(adapter.getTopLevelFrames().length, 5);

  // 验证所有 4 份方案均挂载了 brand_accent_lock Skill：原稿蓝色主按钮 #2563EB 必须被锁死！
  for (const b of created.branches) {
    const branchFrame = adapter.getTopLevelFrame(b.frameId)!;
    const ctaNode = branchFrame.children!.find((c) => c.name.includes('主按钮'))!;
    assert.equal((ctaNode.fills![0] as { hex: string }).hex, '#2563EB', '品牌主色锁定 Skill 应锁死主按钮色');
    const meta = adapter.getFrameBranchMeta(b.frameId)!;
    assert.equal(meta.recipeId, brandRecipe.id);
  }

  // 单步撤销一次清理全部 4 份方案
  assert.equal(adapter.undo(), true);
  assert.equal(adapter.getTopLevelFrames().length, 1);
});

test('12. 流程沉淀与跨页复用：从页面 A 提取参考并沉淀配方，换到完全不同的页面 B 一键重跑', () => {
  // 页面 A 作为参考源（深靛底 + 翠绿强调）
  const refPage: SceneNode = {
    id: 'ref_page_a',
    name: '参考海报页',
    type: 'FRAME',
    x: 0,
    y: 0,
    width: 360,
    height: 240,
    fills: [{ type: 'SOLID', hex: '#0F172A' }],
    children: [
      {
        id: 'ref_btn',
        name: '强调标签 badge',
        type: 'FRAME',
        x: 20,
        y: 20,
        width: 100,
        height: 30,
        fills: [{ type: 'SOLID', hex: '#10B981' }],
      },
    ],
  };

  const refAdapter = new MockCanvasAdapter('doc_ref', [refPage]);
  const refSpec = extractReferenceSpecFromFrame(refAdapter, 'ref_page_a');
  assert.equal(refSpec.kind, 'canvas_frame');
  assert.ok(refSpec.swatches!.length >= 2);

  // 沉淀为可复用配方（生成 3 份：配色 + 版式 + 风格）
  const savedRecipe: ExplorationRecipe = {
    id: 'recipe_custom_reuse',
    name: '参考海报三向改版流',
    description: '复用测试',
    authorType: 'user',
    reference: refSpec,
    dimensions: { color: true, layout: true, style: true },
    skills: ['wcag_guardrail', 'editorial_craft'],
    count: 3,
    createdAt: Date.now(),
  };

  // 切换到全新页面 B（春季 UI 卡片），一键套用同一配方
  const targetAdapter = new MockCanvasAdapter('doc_page_b', [createSampleUiFrame()]);
  targetAdapter.setSelection(['frame_original']);
  const created = executeExplorationRecipe(targetAdapter, 'frame_original', savedRecipe);

  assert.equal(created.branches.length, 3);
  assert.equal(targetAdapter.getTopLevelFrames().length, 4);
  // 验证第 1 份继承了杂志叙事 Skill 的衬线/微直角风格
  const firstBranch = targetAdapter.getTopLevelFrame(created.branches[0]!.frameId)!;
  assert.equal(firstBranch.borderRadius, 4);
});
