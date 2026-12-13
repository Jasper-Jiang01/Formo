/**
 * 画布适配层（V0.2 支持多维探索：颜色重涂、整框结构重组、风格 DNA 与跨分支混搭）
 */

import type { BranchMeta, Rect, SceneNode } from './types.ts';
import { BRANCH_META_KEY } from './types.ts';

export interface TransactionContext {
  /** 深克隆指定顶层画框，赋予整棵子树全新 ID，并放置到目标坐标 */
  cloneTopLevelFrame(sourceFrameId: string, position: { x: number; y: number }, newName: string): string;
  /** 按相对路径更新画框内部节点的填充或描边纯色 */
  setNodePaintHex(
    frameId: string,
    path: number[],
    target: 'fill' | 'stroke',
    paintIndex: number,
    hex: string
  ): void;
  /** 用变换后的完整子树替换指定画框内容（保留画框 ID 与画布坐标，用于版式/风格/混搭变换） */
  replaceFrameTree(frameId: string, mutator: (frame: SceneNode) => void): void;
  /** 写入分支血缘元数据 */
  setFrameBranchMeta(frameId: string, meta: BranchMeta): void;
}

export interface CanvasAdapter {
  getDocumentId(): string;
  getSelectedIds(): string[];
  getTopLevelFrames(): SceneNode[];
  getTopLevelFrame(frameId: string): SceneNode | null;
  getFrameRevision(frameId: string): number;
  getFrameBranchMeta(frameId: string): BranchMeta | null;
  runTransaction<T>(label: string, fn: (tx: TransactionContext) => T): T;
  focusFrames(frameIds: string[]): void;
  undo(): boolean;
  redo(): boolean;
}

interface HistorySnapshot {
  label: string;
  frames: SceneNode[];
  revisions: Array<[string, number]>;
}

function deepClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function resolveNodeByPath(root: SceneNode, path: number[]): SceneNode {
  let cursor: SceneNode = root;
  for (const idx of path) {
    const next = cursor.children?.[idx];
    if (!next) {
      throw new Error(`Invalid node path [${path.join(', ')}] on frame ${root.id}`);
    }
    cursor = next;
  }
  return cursor;
}

export class MockCanvasAdapter implements CanvasAdapter {
  private docId: string;
  private frames: SceneNode[];
  private selectedIds: string[] = [];
  private revisions = new Map<string, number>();
  private undoStack: HistorySnapshot[] = [];
  private redoStack: HistorySnapshot[] = [];
  private idCounter = 1;
  public lastFocusedFrameIds: string[] = [];
  public failOnCloneCount: number | null = null;
  private cloneCounter = 0;

  constructor(docId: string, initialFrames: SceneNode[]) {
    this.docId = docId;
    this.frames = deepClone(initialFrames);
    const reserveIds = (n: SceneNode) => {
      if (/^node_clone_\d+$/.test(n.id))
        this.idCounter = Math.max(this.idCounter, Number(n.id.slice(11)) + 1);
      n.children?.forEach(reserveIds);
    };
    for (const f of this.frames) {
      reserveIds(f);
      this.revisions.set(f.id, 1);
    }
  }

  setSelection(ids: string[]): void {
    this.selectedIds = [...ids];
  }

  manualEditText(frameId: string, path: number[], newText: string): void {
    this.pushUndoSnapshot('手动修改文案');
    const frame = this.frames.find((f) => f.id === frameId);
    if (!frame) throw new Error(`Frame not found: ${frameId}`);
    const node = resolveNodeByPath(frame, path);
    node.textContent = newText;
    this.bumpRevision(frameId);
  }

  manualEditPaintHex(
    frameId: string,
    path: number[],
    target: 'fill' | 'stroke',
    paintIndex: number,
    newHex: string
  ): void {
    this.pushUndoSnapshot('手动调色');
    const frame = this.frames.find((f) => f.id === frameId);
    if (!frame) throw new Error(`Frame not found: ${frameId}`);
    const node = resolveNodeByPath(frame, path);
    const list = target === 'fill' ? node.fills : node.strokes;
    const paint = list?.[paintIndex];
    if (!paint || paint.type !== 'SOLID') {
      throw new Error(`Solid ${target}[${paintIndex}] not found`);
    }
    paint.hex = newHex.toUpperCase();
    this.bumpRevision(frameId);
  }

  moveFrame(frameId: string, x: number, y: number): void {
    const frame = this.frames.find((f) => f.id === frameId);
    if (!frame) return;
    if (frame.locked || (frame.x === Math.round(x) && frame.y === Math.round(y))) return;
    this.pushUndoSnapshot('移动画框');
    this.bumpRevision(frameId);
    frame.x = Math.round(x);
    frame.y = Math.round(y);
  }

  canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  getLastUndoLabel(): string | null {
    return this.undoStack[this.undoStack.length - 1]?.label ?? null;
  }

  getDocumentId(): string {
    return this.docId;
  }

  getSelectedIds(): string[] {
    return [...this.selectedIds];
  }

  getTopLevelFrames(): SceneNode[] {
    return deepClone(this.frames);
  }

  getTopLevelFrame(frameId: string): SceneNode | null {
    const found = this.frames.find((f) => f.id === frameId);
    return found ? deepClone(found) : null;
  }

  getFrameRevision(frameId: string): number {
    return this.revisions.get(frameId) ?? 0;
  }

  getFrameBranchMeta(frameId: string): BranchMeta | null {
    const found = this.frames.find((f) => f.id === frameId);
    const meta = found?.metadata?.[BRANCH_META_KEY];
    return meta ? deepClone(meta as BranchMeta) : null;
  }

  runTransaction<T>(label: string, fn: (tx: TransactionContext) => T): T {
    const beforeFrames = deepClone(this.frames);
    const beforeRevisions = new Map(this.revisions);

    const tx: TransactionContext = {
      cloneTopLevelFrame: (sourceFrameId, position, newName) => {
        this.cloneCounter += 1;
        if (this.failOnCloneCount !== null && this.cloneCounter === this.failOnCloneCount) {
          throw new Error('Simulated clone failure for rollback verification');
        }
        const source = this.frames.find((f) => f.id === sourceFrameId);
        if (!source) {
          throw new Error(`Source frame not found: ${sourceFrameId}`);
        }
        const cloned = this.cloneSubtreeWithFreshIds(source);
        cloned.x = position.x;
        cloned.y = position.y;
        cloned.name = newName;
        this.frames.push(cloned);
        this.revisions.set(cloned.id, 1);
        return cloned.id;
      },
      setNodePaintHex: (frameId, path, target, paintIndex, hex) => {
        const frame = this.frames.find((f) => f.id === frameId);
        if (!frame) throw new Error(`Frame not found: ${frameId}`);
        const node = resolveNodeByPath(frame, path);
        const list = target === 'fill' ? node.fills : node.strokes;
        const paint = list?.[paintIndex];
        if (!paint || paint.type !== 'SOLID') {
          throw new Error(`Solid ${target}[${paintIndex}] not found at path [${path.join(', ')}]`);
        }
        paint.hex = hex;
        this.bumpRevision(frameId);
      },
      replaceFrameTree: (frameId, mutator) => {
        const frame = this.frames.find((f) => f.id === frameId);
        if (!frame) throw new Error(`Frame not found: ${frameId}`);
        const preservedId = frame.id;
        const preservedX = frame.x;
        const preservedY = frame.y;
        mutator(frame);
        frame.id = preservedId;
        frame.x = preservedX;
        frame.y = preservedY;
        this.bumpRevision(frameId);
      },
      setFrameBranchMeta: (frameId, meta) => {
        const frame = this.frames.find((f) => f.id === frameId);
        if (!frame) throw new Error(`Frame not found: ${frameId}`);
        frame.metadata = {
          ...(frame.metadata ?? {}),
          [BRANCH_META_KEY]: deepClone(meta),
        };
      },
    };

    try {
      const result = fn(tx);
      if (this.undoStack.length >= 60) this.undoStack.shift();
      this.undoStack.push({
        label,
        frames: beforeFrames,
        revisions: [...beforeRevisions.entries()],
      });
      this.redoStack = [];
      return result;
    } catch (error) {
      this.frames = beforeFrames;
      this.revisions = beforeRevisions;
      throw error;
    }
  }

  focusFrames(frameIds: string[]): void {
    this.lastFocusedFrameIds = [...frameIds];
  }

  undo(): boolean {
    const prev = this.undoStack.pop();
    if (!prev) return false;
    this.redoStack.push({
      label: prev.label,
      frames: deepClone(this.frames),
      revisions: [...this.revisions.entries()],
    });
    this.frames = prev.frames;
    this.revisions = new Map(prev.revisions);
    return true;
  }

  redo(): boolean {
    const next = this.redoStack.pop();
    if (!next) return false;
    this.undoStack.push({
      label: next.label,
      frames: deepClone(this.frames),
      revisions: [...this.revisions.entries()],
    });
    this.frames = next.frames;
    this.revisions = new Map(next.revisions);
    return true;
  }

  getUndoStackLabels(): string[] {
    return this.undoStack.map((s) => s.label);
  }

  private pushUndoSnapshot(label: string): void {
    if (this.undoStack.length >= 60) this.undoStack.shift();
    this.undoStack.push({
      label,
      frames: deepClone(this.frames),
      revisions: [...this.revisions.entries()],
    });
    this.redoStack = [];
  }

  private bumpRevision(frameId: string): void {
    this.revisions.set(frameId, (this.revisions.get(frameId) ?? 0) + 1);
  }

  private cloneSubtreeWithFreshIds(node: SceneNode): SceneNode {
    const copy: SceneNode = deepClone(node);
    const assignIds = (cur: SceneNode) => {
      cur.clonedFrom = cur.id;
      cur.id = `node_clone_${this.idCounter++}`;
      if (cur.children) {
        for (const child of cur.children) {
          assignIds(child);
        }
      }
    };
    assignIds(copy);
    if (copy.metadata && BRANCH_META_KEY in copy.metadata) {
      delete copy.metadata[BRANCH_META_KEY];
    }
    return copy;
  }
}

export function getFrameRect(frame: SceneNode): Rect {
  return {
    x: frame.x,
    y: frame.y,
    width: frame.width,
    height: frame.height,
  };
}
