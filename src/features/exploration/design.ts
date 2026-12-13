import { normalizeHex, ensureContrast, contrastRatio } from './colorUtils.ts';
import type { SceneNode } from './types.ts';
import type { CanvasAdapter } from './canvasAdapter.ts';

const hex = { type: 'string', pattern: '^#[0-9A-Fa-f]{6}$' };
const str = (maxLength: number) => ({ type: 'string', minLength: 1, maxLength });
const choices = (...values: string[]) => ({ type: 'string', enum: values });
const obj = (properties: Record<string, unknown>) => ({
  type: 'object',
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});
const kinds = ['tag', 'title', 'body', 'info', 'orbit', 'sunset', 'bars', 'button'];
export const designSchema = obj({
  name: str(18),
  background: hex,
  ink: hex,
  accent: hex,
  align: choices('left', 'center'),
  font: choices('sans', 'serif', 'mono'),
  corners: choices('round', 'square', 'pill'),
  blocks: { type: 'array', minItems: 3, maxItems: 8, items: obj({ type: choices(...kinds), text: str(54) }) },
});
export const designSystem =
  '你是中文视觉设计师。按用户需求创作一份原创设计，输出 JSON。name 为作品名，background 底色，ink 文字色，accent 强调色，十六进制。align 为对齐，font 为字体，corners 为圆角。blocks 自上而下按内容自由排版，3 到 8 项，不要重复。每项 type 和 text，text 是设计稿上直接可见的真实文案，不要描述设计要求。可用 tag 短标签、title 大标题、body 正文、info 单行信息卡、orbit 星轨插画、sunset 落日插画、bars 音波插画、button 按钮。插画 text 为简短图注。包含一个 title，按需要加入一幅插画。准确保留用户指定的文字和颜色，勿输出代码。';
export const editSystem =
  '只修改这个选区。根据用户要求返回修改后的 JSON。fill 是所选区域的填充颜色，text 是展示文案，textColor 是组件内文字颜色。颜色为 #RRGGBB。未要求修改的字段必须原样复制。不得添加字段，不得输出解释。';
type Dict = Record<string, unknown>;
function record(v: unknown): Dict {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw Error('模型未返回设计对象');
  return v as Dict;
}
function clean(v: unknown, max: number) {
  if (typeof v !== 'string' || !v.trim() || [...v].length > max)
    throw Error('模型返回的文字为空或过长，请精简要求');
  return v.trim();
}
function paint(v: unknown) {
  const value = typeof v === 'string' && normalizeHex(v);
  if (!value) throw Error('模型返回了无效的色值');
  return value;
}
function textWidth(value: string) {
  return [...value].reduce((n, c) => n + (/[^\x00-\x7F]/.test(c) ? 1 : 0.59), 0);
}
function makeTextFit(n: SceneNode) {
  if (!n.fontSize || !n.textContent) return;
  const capacity = Math.max(1, Math.floor(n.height / (n.fontSize * (n.lineHeight || 1.25)) + 0.05));
  n.fontSize = Math.min(
    n.fontSize,
    Math.max(10, Math.floor(((n.width - 2) * capacity) / Math.max(1, textWidth(n.textContent))))
  );
}
export function buildDesign(data: unknown, id: string): SceneNode {
  const plan = record(data),
    bg = paint(plan.background),
    ink = ensureContrast(paint(plan.ink), bg).hex,
    accent = paint(plan.accent);
  const align = plan.align === 'center' ? 'center' : 'left';
  const font = plan.font === 'serif' ? 'serif' : plan.font === 'mono' ? 'mono' : 'sans';
  const radius = plan.corners === 'square' ? 0 : plan.corners === 'pill' ? 28 : 14;
  const blocks = plan.blocks;
  if (!Array.isArray(blocks) || blocks.length < 3 || blocks.length > 8)
    throw Error('模型没有给出有效的图层列表');
  let num = 0;
  function shape(
    name: string,
    x: number,
    y: number,
    width: number,
    height: number,
    hex: string,
    borderRadius = 0
  ): SceneNode {
    return {
      id: id + '-' + ++num,
      name,
      type: 'RECTANGLE',
      x,
      y,
      width,
      height,
      borderRadius,
      fills: [{ type: 'SOLID', hex }],
    };
  }
  function text(
    name: string,
    copy: string,
    x: number,
    y: number,
    w: number,
    fs: number,
    weight: number,
    fill: string,
    center = false
  ): SceneNode {
    const lines = Math.max(1, Math.ceil((textWidth(copy) * fs) / (w - 4)));
    const t: SceneNode = {
      ...shape(name, x, y, w, Math.ceil(fs * 1.32) * lines, fill),
      type: 'TEXT',
      textContent: copy,
      fontSize: fs,
      fontWeight: weight,
      fontFamily: font,
      lineHeight: 1.32,
      textAlign: center ? 'center' : align,
    };
    makeTextFit(t);
    return t;
  }
  const frame: SceneNode = {
    ...shape(clean(plan.name, 24), 0, 0, 420, 0, bg, Math.min(radius, 22)),
    id,
    type: 'FRAME',
    children: [],
  };
  const width = 356;
  let y = 32;
  for (const raw of blocks) {
    const b = record(raw),
      type = clean(b.type, 10),
      copy = clean(b.text, 60);
    if (!kinds.includes(type)) throw Error('不支持的图层类型');
    let n: SceneNode;
    if (type === 'title' || type === 'body' || type === 'tag') {
      const title = type === 'title',
        tag = type === 'tag';
      n = text(
        title ? '标题' : tag ? '标签' : '正文',
        copy,
        32,
        y,
        width,
        title ? 42 : tag ? 13 : 16,
        title ? 800 : tag ? 700 : 450,
        tag ? ensureContrast(accent, bg).hex : ink
      );
      n.slot = title ? 'title' : tag ? 'badge' : 'subtitle';
    } else if (type === 'button' || type === 'info') {
      const button = type === 'button',
        fill = button ? accent : ink;
      const contrast = contrastRatio(bg, fill) > contrastRatio(ink, fill) ? bg : ink;
      const t = text(
        button ? '按钮文案' : '信息文案',
        copy,
        16,
        0,
        width - 32,
        button ? 17 : 15,
        button ? 700 : 500,
        ensureContrast(contrast, fill).hex,
        button
      );
      const h = Math.max(54, t.height + 28);
      t.y = Math.floor((h - t.height) / 2);
      n = {
        ...shape(button ? '按钮' : '信息卡', 32, y, width, h, fill, radius),
        type: 'FRAME',
        slot: button ? 'primary_cta' : 'card',
        children: [t],
      };
    } else {
      const base = contrastRatio(accent, ink) > contrastRatio(accent, bg) ? ink : bg;
      const light = base === ink ? bg : ink;
      const parts: SceneNode[] = [];
      const disc = (label: string, x: number, y: number, d: number, c: string) =>
        parts.push(shape(label, x, y, d, d, c, d / 2));
      if (type === 'orbit') {
        for (let i = 0; i < 4; i++) {
          const r = 83 - i * 14;
          parts.push({
            ...shape('轨道 ' + (i + 1), 216 - r, 88 - r, 2 * r, 2 * r, base, r),
            strokes: [{ type: 'SOLID', hex: light }],
            strokeWidth: 1,
          });
        }
        disc('行星', 174, 46, 84, accent);
        disc('卫星', 266, 27, 21, accent);
        for (const [i, p] of [
          [40, 40],
          [110, 65],
          [58, 104],
          [315, 120],
        ].entries())
          disc('星点 ' + i, p[0]!, p[1]!, 4, light);
      } else if (type === 'sunset') {
        disc('日轮', 117, 12, 122, accent);
        for (let i = 0; i < 8; i++)
          parts.push(
            shape('水平线 ' + i, Math.round(178 - (300 - 27 * i) / 2), 94 + 8 * i, 300 - 27 * i, 4, light, 2)
          );
      } else {
        for (let i = 0; i < 32; i++) {
          const h = Math.round(12 + Math.abs(Math.cos(i * 0.26) * Math.sin(i * 0.73)) * 120);
          parts.push(shape('音柱 ' + (i + 1), 20 + 10 * i, 82 - h / 2, 6, h, i < 20 ? accent : light, 3));
        }
      }
      const caption = text('图注', copy, 18, 178, 320, 12, 600, ensureContrast(light, base).hex);
      parts.push(caption);
      n = {
        ...shape('主视觉', 32, y, width, caption.y + caption.height + 15, base, Math.min(radius, 18)),
        type: 'FRAME',
        slot: 'media',
        children: parts,
      };
    }
    frame.children!.push(n);
    y += n.height + 18;
  }
  frame.height = y + 14;
  return frame;
}

function selected(frame: SceneNode, path: number[]) {
  if (!path.length) throw Error('请点选画板中的具体图层或组件');
  let n = frame;
  for (const index of path) {
    const next: SceneNode | undefined = n.children?.[index];
    if (n.locked || n.visible === false || !next || !Number.isInteger(index)) throw Error('选区无效或已锁定');
    n = next;
  }
  if (
    n.locked ||
    n.visible === false ||
    n.hasMixedTextStyle ||
    n.fills?.[0]?.type !== 'SOLID' ||
    n.fills[0].visible === false
  )
    throw Error('该图层不可编辑');
  const label = n.children?.length === 1 ? n.children[0] : undefined;
  const t =
    n.type === 'TEXT'
      ? n
      : label?.type === 'TEXT' &&
          !label.locked &&
          !label.hasMixedTextStyle &&
          label.visible !== false &&
          label.fills?.[0]?.type === 'SOLID' &&
          label.fills[0].visible !== false
        ? label
        : undefined;
  return { n, t };
}
function color(n: SceneNode) {
  const f = n.fills?.[0];
  if (f?.type !== 'SOLID') throw Error('需要纯色图层');
  return f.hex;
}
export function editRequest(frame: SceneNode, path: number[]) {
  const { n, t } = selected(frame, path);
  const before: Record<string, string> = { fill: color(n) };
  const fields: Dict = { fill: hex };
  if (t) {
    before.text = t.textContent ?? '';
    fields.text = str(100);
    if (t !== n) {
      before.textColor = color(t);
      fields.textColor = hex;
    }
  }
  return { before, schema: obj(fields) };
}

// 选区路径和节点 ID 始终由画布提供。模型只能返回这个选区的可写属性。
export function applySelectedEdit(
  adapter: CanvasAdapter,
  source: SceneNode,
  path: number[],
  response: unknown
) {
  const frame = adapter.getTopLevelFrame(source.id);
  if (!frame || JSON.stringify(frame) !== JSON.stringify(source)) throw Error('画稿已发生变化，没有写入');
  const patch = record(response);
  const { before } = editRequest(source, path);
  if (Object.keys(patch).some((k) => !Object.hasOwn(before, k)))
    throw Error('模型试图修改选区外的属性，已拦截');
  const { n, t } = selected(frame, path);
  const fill = paint(patch.fill);
  n.fills![0] = { ...n.fills![0]!, type: 'SOLID', hex: fill };
  if (t) {
    const copy = clean(patch.text, 100);
    if (t !== n) {
      const textHex = paint(patch.textColor);
      t.fills![0] = { ...t.fills![0]!, type: 'SOLID', hex: ensureContrast(textHex, fill).hex };
    }
    if (t.textContent !== copy) {
      t.textContent = copy;
      makeTextFit(t);
    }
  }
  const after = editRequest(frame, path).before;
  const fields = Object.keys(before).filter((k) => before[k] !== after[k]);
  if (!fields.length) throw Error('模型没有给出改动，请指定新的文案或色值');
  const outside = (f: SceneNode) => {
    const result = new Map<string, string>();
    function walk(node: SceneNode) {
      if (node.id === n.id) return;
      const { children, ...props } = node;
      result.set(node.id, JSON.stringify([props, children?.map((c) => c.id)]));
      children?.forEach(walk);
    }
    walk(f);
    return result;
  };
  const original = outside(source);
  adapter.runTransaction('AI 局部修改 · ' + n.name, (tx) =>
    tx.replaceFrameTree(source.id, (tree) => {
      const dest = selected(tree, path).n;
      if (dest.id !== n.id) throw Error('选区变化，已取消');
      Object.assign(dest, n);
      const current = outside(tree);
      if (current.size !== original.size || [...original].some(([k, v]) => current.get(k) !== v))
        throw Error('选区外存在变更，已回滚');
    })
  );
  return { before, after, fields, unchanged: original.size };
}
