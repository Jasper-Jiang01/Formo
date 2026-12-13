import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDesign, editRequest, applySelectedEdit } from '../src/features/exploration/design.ts';
import { MockCanvasAdapter } from '../src/features/exploration/canvasAdapter.ts';
const data = {
  name: '测试',
  background: '#FFFFFF',
  ink: '#222222',
  accent: '#1133FF',
  blocks: [
    { type: 'title', text: '测试标题' },
    { type: 'orbit', text: '轨道' },
    { type: 'button', text: '报名' },
  ],
};
const fixture = () => buildDesign(data, 'one');
test('动态排版按模型指令组织图层，无有效输出时拒绝生成', () => {
  const frame = fixture();
  assert.equal(frame.children[0].textContent, '测试标题');
  assert.equal(frame.children[1].type, 'FRAME');
  assert.throws(() => buildDesign({ ...data, blocks: [] }, 'another'));
  assert.throws(() => buildDesign({ ...data, accent: '<script>' }, 'another'));
});
test('局部修改只读取选区色值和文案，其他区域逐字段不变，整轮可撤销', () => {
  const f = fixture(),
    a = new MockCanvasAdapter('doc', [f]);
  const req = editRequest(f, [2]);
  assert.deepEqual(Object.keys(req.before), ['fill', 'text', 'textColor']);
  const change = applySelectedEdit(a, f, [2], { ...req.before, text: '加入', fill: '#293123' });
  const result = a.getTopLevelFrame('one');
  assert.ok(change.unchanged > 6);
  assert.equal(result.children[2].children[0].textContent, '加入');
  assert.deepEqual(result.children.slice(0, 2), f.children.slice(0, 2));
  a.undo();
  assert.deepEqual(a.getTopLevelFrame('one'), f);
  a.redo();
  assert.deepEqual(a.getTopLevelFrame('one'), result);
});
test('拒绝改写路径、整稿、锁定对象和过期画稿', () => {
  const f = fixture(),
    a = new MockCanvasAdapter('doc', [f]);
  const p = editRequest(f, [2]).before;
  assert.throws(() => applySelectedEdit(a, f, [2], { ...p, path: [1] }));
  assert.throws(() => editRequest(f, []));
  assert.deepEqual(a.getTopLevelFrame('one'), f);
  a.manualEditText('one', [0], '后来修改');
  assert.throws(() => applySelectedEdit(a, f, [2], { ...p, text: '变更' }));
  f.children[2].locked = true;
  assert.throws(() => editRequest(f, [2]));
});
