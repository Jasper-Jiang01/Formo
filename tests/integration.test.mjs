import test from 'node:test';
import assert from 'node:assert/strict';
import * as lib from '../src/features/exploration/index.ts';
const {
  MockCanvasAdapter,
  ExplorationStore,
  extractPaletteSnapshot,
  validateAndRepairProposals,
  buildPresetProposals,
  applyExplorationProposals,
  applyBranchToOriginal,
  contrastRatio,
  ensureContrast,
  PRESET_PAIRS,
} = lib;
const fill = (hex) => [{ type: 'SOLID', hex }];
function sample() {
  return {
    id: 'A',
    name: '原稿',
    type: 'FRAME',
    x: 0,
    y: 0,
    width: 360,
    height: 300,
    fills: fill('#FFFFFF'),
    children: [
      {
        id: 'title',
        type: 'TEXT',
        name: '标题',
        x: 10,
        y: 10,
        width: 120,
        height: 26,
        fills: fill('#171717'),
        textContent: '标题',
      },
      { id: 'cta', type: 'FRAME', name: '按钮', x: 10, y: 80, width: 80, height: 30, fills: fill('#1254FF') },
    ],
  };
}
function prepare(frame = sample()) {
  const a = new MockCanvasAdapter('doc', [frame]);
  a.setSelection(['A']);
  const snap = extractPaletteSnapshot(a, 'A');
  const pair = validateAndRepairProposals(snap, buildPresetProposals(snap, PRESET_PAIRS[0].id));
  const created = applyExplorationProposals(a, snap, pair);
  const id = created.branches[0].frameId;
  return { a, id, frames: a.getTopLevelFrames(), snap, pair };
}
test('对照组：未手改的原稿回填后可一次撤销', () => {
  const { a, id } = prepare();
  const before = a.getTopLevelFrame('A');
  applyBranchToOriginal(a, id);
  assert.notDeepEqual(a.getTopLevelFrame('A'), before);
  a.undo();
  assert.deepEqual(a.getTopLevelFrame('A'), before);
});
test('标题和按钮重排后，回填必须按身份匹配或拒绝写入', () => {
  const { id, frames } = prepare();
  const titleExpected = frames[1].children[0].fills[0].hex;
  frames[0].children.reverse();
  const a = new MockCanvasAdapter('doc', frames);
  try {
    applyBranchToOriginal(a, id);
  } catch {
    assert.deepEqual(a.getTopLevelFrame('A'), frames[0]);
    return;
  }
  const title = a.getTopLevelFrame('A').children.find((c) => c.id === 'title');
  assert.equal(title.fills[0].hex, titleExpected);
});
test('原稿后续手调的按钮色，不可被旧分支静默覆盖', () => {
  const { a, id } = prepare();
  a.runTransaction('改色', (tx) => tx.setNodePaintHex('A', [1], 'fill', 0, '#DD00AA'));
  try {
    applyBranchToOriginal(a, id);
  } catch {}
  assert.equal(a.getTopLevelFrame('A').children[1].fills[0].hex, '#DD00AA');
});
test('模型等待时原稿改字，收到过期结果后必须退出 loading', async () => {
  let resolveReply;
  const a = new MockCanvasAdapter('doc', [sample()]);
  a.setSelection(['A']);
  const s = new ExplorationStore(a, {
    completeJson: () =>
      new Promise((r) => {
        resolveReply = r;
      }),
  });
  s.openPopover();
  await s.previewPresetPair(PRESET_PAIRS[0].id);
  const reply = JSON.stringify({ proposals: s.getState().proposals });
  const p = s.generateWithAi('春日');
  a.manualEditText('A', [0], '新标题');
  s.onSelectionChanged();
  resolveReply(reply);
  await p;
  assert.notEqual(s.getState().status, 'loading');
});
for (const [flag, idx] of [
  ['hasMixedTextStyle', 0],
  ['locked', 1],
]) {
  test('保护子节点 ' + flag + ' 的原始颜色', () => {
    const f = sample();
    f.children[idx][flag] = true;
    const { frames } = prepare(f);
    assert.equal(frames[1].children[idx].fills[0].hex, f.children[idx].fills[0].hex);
  });
}
test('256 级灰底同色文字修复后满足产品的 4.5 阈值', () => {
  const bad = [];
  for (let i = 0; i < 256; i++) {
    const bg = '#' + i.toString(16).padStart(2, '0').repeat(3);
    const { hex } = ensureContrast(bg, bg);
    const ratio = contrastRatio(hex, bg);
    if (ratio < 4.5) bad.push([bg, hex, +ratio.toFixed(3)]);
  }
  assert.deepEqual(bad, []);
});
test('模拟模型明确拒绝 response_format 时，按架构约定降级一次', async () => {
  const original = globalThis.fetch;
  let count = 0;
  try {
    globalThis.fetch = async (_url, { body }) => {
      count++;
      return JSON.parse(body).response_format
        ? new Response('unsupported response_format', { status: 400 })
        : Response.json({ choices: [{ message: { content: '{}' } }] });
    };
    const llm = lib.createOpenAICompatibleClient({ baseUrl: 'https://example.invalid/v1', model: 'mock' });
    assert.equal(await llm.completeJson({ systemPrompt: 'test', userPrompt: 'test' }), '{}');
    assert.equal(count, 2);
  } finally {
    globalThis.fetch = original;
  }
});
test('内置平面质感两套方向在有背景和按钮的卡片上均能预览', () => {
  const { snap } = prepare();
  const pair = buildPresetProposals(snap, 'editorial-craft');
  assert.doesNotThrow(() => validateAndRepairProposals(snap, pair));
});

test('保存再打开仍可继续探索，分支手改的颜色按图层回填', () => {
  const { a, id } = prepare();
  a.manualEditPaintHex(id, [1], 'fill', 0, '#C03161');
  const saved = JSON.parse(JSON.stringify(a.getTopLevelFrames()));
  const doc = new MockCanvasAdapter('doc', saved);
  const snap = extractPaletteSnapshot(doc, id);
  const pair = validateAndRepairProposals(snap, buildPresetProposals(snap, PRESET_PAIRS[0].id));
  applyExplorationProposals(doc, snap, pair);
  const ids = doc.getTopLevelFrames().map((f) => f.id);
  assert.equal(new Set(ids).size, 5);
  applyBranchToOriginal(doc, id);
  assert.equal(doc.getTopLevelFrame('A').children[1].fills[0].hex, '#C03161');
});
