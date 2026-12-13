/**
 * AI 画布 V0.2 多维探索工作台前端
 * 完整串联：配色氛围（含参考图拖入提取）+ 版式构图分支 + 视觉风格 DNA + 跨分支混搭（Remix）
 */

import {
  MockCanvasAdapter,
  ExplorationStore,
  PRESET_PAIRS,
  LAYOUT_PRESET_PAIRS,
  STYLE_PRESET_PAIRS,
  BUILTIN_MOOD_REFERENCES,
  quantizeRgbaToSwatches,
  pickPreviewSwatches,
} from '/src/features/exploration/index.ts';
import {
  designSchema,
  designSystem,
  editSystem,
  editRequest,
  buildDesign,
  applySelectedEdit,
} from '/src/features/exploration/design.ts';
import { SAMPLE_DOCUMENTS } from '/samples.js';

const STORAGE_KEY_MODEL = 'ai_canvas_m1_model_cfg';

import { poster, palette, svg, esc, color, createArtworkSvg, FONT_STACKS } from './artwork.js';
import { downloadFrame } from './download.js';
SAMPLE_DOCUMENTS.push({ id: 'tides', label: '潮汐之间 · 海报', frame: poster() });

// DOM 引用
const sampleSelect = document.getElementById('sampleSelect');
const undoBtn = document.getElementById('undoBtn');
const redoBtn = document.getElementById('redoBtn');
const remixBtn = document.getElementById('remixBtn');
const remixCountEl = document.getElementById('remixCount');
const fitBtn = document.getElementById('fitBtn');
const zoomLabel = document.getElementById('zoomLabel');
const themeBtn = document.getElementById('themeBtn');
const modelBtn = document.getElementById('modelBtn');
const modelStatusDot = document.getElementById('modelStatusDot');
const modelBtnText = document.getElementById('modelBtnText');
const viewportEl = document.getElementById('viewport');
const worldEl = document.getElementById('world');
const branchLinesEl = document.getElementById('branchLines');
const framesLayerEl = document.getElementById('framesLayer');
const popoverHostEl = document.getElementById('popoverHost');
const remixHostEl = document.getElementById('remixHost');
const toastEl = document.getElementById('toast');

// 单图层调色条
const layerInspectorEl = document.getElementById('layerInspector');
const inspectorNameEl = document.getElementById('inspectorName');
const inspectorColorInput = document.getElementById('inspectorColorInput');
const inspectorHexEl = document.getElementById('inspectorHex');
const inspectorCloseBtn = document.getElementById('inspectorClose');

// 模型配置弹窗
const modelModal = document.getElementById('modelModal');
const closeModelModalBtn = document.getElementById('closeModelModal');
const modelForm = document.getElementById('modelForm');
const cfgBaseUrlInput = document.getElementById('cfgBaseUrl');
const cfgModelInput = document.getElementById('cfgModel');
const cfgApiKeyInput = document.getElementById('cfgApiKey');
const clearModelCfgBtn = document.getElementById('clearModelCfg');

const camera = { x: 40, y: 20, scale: 1 };
let adapter;
let store;
let currentDocId = 'tides';
try {
  currentDocId = localStorage.getItem('ai-canvas.active') || currentDocId;
} catch {}
let selectedLayerRef = null;
let isRemixOpen = false;
let toastTimer = null;

// ---------------------------------------------------------------------------
// 模型配置与代理客户端
// ---------------------------------------------------------------------------
function loadModelConfig() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_MODEL);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

// 本机 llama.cpp 已开放浏览器请求，其他模型仍使用现有代理。
const localQwen = (cfg) => cfg.baseUrl.replace(/\/$/, '') === 'http://127.0.0.1:11440/v1' && !cfg.apiKey;
function postChat(cfg, body, signal) {
  const direct = localQwen(cfg);
  return fetch(direct ? 'http://127.0.0.1:11440/v1/chat/completions' : '/api/llm', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
    redirect: 'error',
    body: JSON.stringify(direct ? body : { baseUrl: cfg.baseUrl, apiKey: cfg.apiKey || '', body }),
  });
}
function createProxiedLlmClient(cfg) {
  if (!cfg || !cfg.baseUrl || !cfg.model) return undefined;
  return {
    async completeJson({ systemPrompt, userPrompt, signal }) {
      const limit = AbortSignal.timeout(45000);
      const timeout = signal ? AbortSignal.any([signal, limit]) : limit;
      const request = (json) =>
        postChat(
          cfg,
          {
            model: cfg.model,
            temperature: 0.65,
            response_format: json ? { type: 'json_object' } : undefined,
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: userPrompt },
            ],
          },
          timeout
        );
      let res = await request(true);
      if ([400, 422].includes(res.status)) {
        const msg = await res.text();
        if (/response_format|json_object/i.test(msg) && /unsupported|not support|unknown|不支持/i.test(msg))
          res = await request(false);
      }
      if (!res.ok) throw Error('模型请求失败 (' + res.status + ')，请检查模型和接口配置');
      const data = await res.json();
      const content = data?.choices?.[0]?.message?.content;
      if (!content) throw new Error('模型返回内容为空');
      return content;
    },
  };
}

function syncModelStatusUi(cfg) {
  if (cfg && cfg.baseUrl && cfg.model) {
    modelStatusDot.classList.add('is-ready');
    modelBtnText.textContent = cfg.model === 'qwen2.5-coder:1.5b' ? 'Qwen 2.5 · 1.5B' : cfg.model;
  } else {
    modelStatusDot.classList.remove('is-ready');
    modelBtnText.textContent = '模型设置';
  }
}

function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.hidden = true;
  }, 2800);
}

// ---------------------------------------------------------------------------
// 本地参考图文件 -> Canvas 像素采样 -> OKLab 颜色聚类
// ---------------------------------------------------------------------------
function extractSwatchesFromImageFile(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const size = 64;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, size, size);
        const { data } = ctx.getImageData(0, 0, size, size);
        const swatches = quantizeRgbaToSwatches(data, 6);
        resolve(swatches);
      } catch (err) {
        reject(err);
      } finally {
        URL.revokeObjectURL(url);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('无法读取该图片文件，请尝试 PNG 或 JPG 格式'));
    };
    img.src = url;
  });
}

// ---------------------------------------------------------------------------
// 插画占位与版式迷你结构示意图
// ---------------------------------------------------------------------------
function createLayoutDiagramSvg(diagram) {
  if (diagram === 'hero') {
    return `<svg viewBox="0 0 100 52" width="96" height="48">
      <rect x="18" y="2" width="64" height="20" rx="3" fill="currentColor" opacity="0.22"/>
      <rect x="28" y="26" width="44" height="5" rx="2" fill="currentColor" opacity="0.6"/>
      <rect x="24" y="34" width="52" height="6" rx="2" fill="currentColor" opacity="0.16"/>
      <rect x="24" y="43" width="52" height="7" rx="2" fill="#2563eb" opacity="0.8"/>
    </svg>`;
  }
  if (diagram === 'editorial') {
    return `<svg viewBox="0 0 100 52" width="96" height="48">
      <rect x="10" y="3" width="54" height="7" rx="2" fill="currentColor" opacity="0.7"/>
      <rect x="10" y="13" width="76" height="3" rx="1.5" fill="currentColor" opacity="0.28"/>
      <rect x="10" y="20" width="44" height="19" rx="3" fill="currentColor" opacity="0.14"/>
      <rect x="58" y="20" width="32" height="19" rx="3" fill="currentColor" opacity="0.28"/>
      <rect x="42" y="43" width="48" height="6" rx="2" fill="#2563eb" opacity="0.8"/>
    </svg>`;
  }
  if (diagram === 'bento') {
    return `<svg viewBox="0 0 100 52" width="96" height="48">
      <rect x="10" y="3" width="48" height="6" rx="2" fill="currentColor" opacity="0.65"/>
      <rect x="70" y="3" width="20" height="6" rx="3" fill="#2563eb" opacity="0.6"/>
      <rect x="10" y="13" width="38" height="24" rx="4" fill="currentColor" opacity="0.24"/>
      <rect x="52" y="13" width="38" height="24" rx="4" fill="currentColor" opacity="0.14"/>
      <rect x="10" y="41" width="50" height="8" rx="3" fill="#2563eb" opacity="0.8"/>
      <rect x="64" y="41" width="26" height="8" rx="3" fill="currentColor" opacity="0.18"/>
    </svg>`;
  }
  return `<svg viewBox="0 0 100 52" width="96" height="48">
    <rect x="6" y="6" width="40" height="7" rx="2" fill="currentColor" opacity="0.68"/>
    <rect x="6" y="16" width="36" height="10" rx="2" fill="currentColor" opacity="0.22"/>
    <rect x="6" y="36" width="40" height="10" rx="3" fill="#2563eb" opacity="0.8"/>
    <rect x="52" y="6" width="42" height="18" rx="3" fill="currentColor" opacity="0.26"/>
    <rect x="52" y="28" width="42" height="18" rx="3" fill="currentColor" opacity="0.14"/>
  </svg>`;
}

// ---------------------------------------------------------------------------
// 相机控制
// ---------------------------------------------------------------------------
function applyCameraTransform() {
  worldEl.style.setProperty('--ui', Math.min(1.65, Math.max(1, 1 / camera.scale)));
  worldEl.classList.toggle('overview', camera.scale < 0.85);
  worldEl.style.transform = `translate(${camera.x}px, ${camera.y}px) scale(${camera.scale})`;
  zoomLabel.textContent = `${Math.round(camera.scale * 100)}%`;
}

let fitted = [];
let lastSize = [viewportEl.clientWidth, viewportEl.clientHeight];
const resizeObserver = new ResizeObserver(() => {
  const size = [viewportEl.clientWidth, viewportEl.clientHeight];
  if (size[0] === lastSize[0] && size[1] === lastSize[1]) return;
  if (adapter) {
    if (fitted) focusFrameIds(fitted);
    else {
      camera.x += (size[0] - lastSize[0]) / 2;
      camera.y += (size[1] - lastSize[1]) / 2;
      applyCameraTransform();
    }
  }
  lastSize = size;
});
resizeObserver.observe(viewportEl);
function focusFrameIds(frameIds) {
  const frames = adapter.getTopLevelFrames().filter((f) => frameIds.length === 0 || frameIds.includes(f.id));
  if (frames.length === 0) return frameIds.length ? focusFrameIds([]) : undefined;
  fitted = frameIds;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const f of frames) {
    minX = Math.min(minX, f.x);
    minY = Math.min(minY, f.y - 46);
    maxX = Math.max(maxX, f.x + f.width);
    maxY = Math.max(maxY, f.y + f.height);
  }

  const vw = viewportEl.clientWidth || 1000;
  const vh = viewportEl.clientHeight || 700;
  const rightPad = vw < 850 ? 24 : store?.getState().isOpen ? 425 : 54;
  const leftPad = vw < 850 ? 24 : isRemixOpen ? 350 : 54;
  const availW = Math.max(300, vw - rightPad - leftPad);
  const availH = Math.max(155, vh - (selectedLayerRef ? 235 : 192));

  const boxW = Math.max(1, maxX - minX);
  const boxH = Math.max(1, maxY - minY);
  const scale = Math.max(0.08, Math.min(1.18, Math.min(availW / boxW, availH / boxH)));

  camera.scale = scale;
  camera.x = Math.round(leftPad + (availW - boxW * scale) / 2 - minX * scale);
  camera.y = Math.round(54 + (availH - boxH * scale) / 2 - minY * scale);
  applyCameraTransform();
}

// ---------------------------------------------------------------------------
// 初始化文档
// ---------------------------------------------------------------------------
function loadSampleDocument(docId) {
  const sample = SAMPLE_DOCUMENTS.find((d) => d.id === docId) || SAMPLE_DOCUMENTS[0];
  if (!pending) {
    aiStatus.textContent = '点选图层后可局部修改';
    logButton.hidden = true;
  }
  store?.onDocumentChanged();
  currentDocId = sample.id;
  sampleSelect.value = currentDocId;
  try {
    localStorage.setItem('ai-canvas.active', currentDocId);
  } catch {}
  remixBtn.hidden = currentDocId === 'tides' || currentDocId.startsWith('generated-');
  selectedLayerRef = null;
  isRemixOpen = false;
  hideLayerInspector();

  const activeAdapter = (adapter = new MockCanvasAdapter(sample.id, loadFrames(sample)));
  const origFocus = adapter.focusFrames.bind(adapter);
  adapter.focusFrames = (ids) => {
    origFocus(ids);
    requestAnimationFrame(() => activeAdapter === adapter && focusFrameIds(ids));
  };

  adapter.setSelection([sample.frame.id]);
  const modelCfg = loadModelConfig();
  syncModelStatusUi(modelCfg);

  store = new ExplorationStore(adapter, createProxiedLlmClient(modelCfg));
  store.subscribe(() => {
    if (!updatingPrompt && activeAdapter === adapter) renderAll();
  });

  renderAll();
  requestAnimationFrame(() => activeAdapter === adapter && focusFrameIds([]));
}

// ---------------------------------------------------------------------------
// 节点树渲染（支持字体气质、描边粗细、柔光/硬核阴影）
// ---------------------------------------------------------------------------
function renderNodeElement(node, frameId, path) {
  const el = document.createElement('div');
  el.className = 'scene-node';
  el.dataset.path = path.join('.');
  if (path.length > 0 && node.type !== 'IMAGE') {
    el.classList.add('scene-node--interactive');
  }

  el.style.left = `${node.x}px`;
  el.style.top = `${node.y}px`;
  el.style.width = `${node.width}px`;
  el.style.height = `${node.height}px`;
  if (node.borderRadius !== undefined) {
    el.style.borderRadius = `${node.borderRadius}px`;
  }

  const solidFill = node.fills?.find((p) => p.type === 'SOLID' && p.visible !== false);
  const solidStroke = node.strokes?.find((p) => p.type === 'SOLID' && p.visible !== false);

  if (node.type === 'IMAGE') {
    el.style.overflow = 'hidden';
    if (solidStroke && (node.strokeWidth ?? 0) > 0) {
      el.style.border = `${node.strokeWidth}px solid ${solidStroke.hex}`;
    }
    el.innerHTML = createArtworkSvg(node.imageStyle);
  } else if (node.type === 'TEXT') {
    el.classList.add('scene-node--text');
    el.textContent = node.textContent || '';
    el.style.color = solidFill?.hex || '#111827';
    el.style.fontSize = `${node.fontSize || 14}px`;
    el.style.fontWeight = String(node.fontWeight || 400);
    el.style.fontFamily = FONT_STACKS[node.fontFamily || 'sans'];
    if (node.letterSpacing) el.style.letterSpacing = `${node.letterSpacing}px`;
    if (node.lineHeight) el.style.lineHeight = String(node.lineHeight);
    if (node.textAlign) el.style.textAlign = node.textAlign;

    el.addEventListener('dblclick', (e) => {
      e.stopPropagation();
      el.contentEditable = 'true';
      el.focus();
      const range = document.createRange();
      range.selectNodeContents(el);
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(range);

      const finishEdit = () => {
        el.contentEditable = 'false';
        const nextText = el.textContent?.trim() || node.textContent || '';
        if (nextText !== node.textContent) {
          adapter.manualEditText(frameId, path, nextText);
          store.onSelectionChanged();
          renderAll();
          showToast('已更新文字（Cmd+Z 可单独撤销）');
        }
      };
      el.addEventListener('blur', finishEdit, { once: true });
      el.addEventListener('keydown', (ke) => {
        if (ke.isComposing) return;
        if (ke.key === 'Enter' && !ke.shiftKey) {
          ke.preventDefault();
          el.blur();
        }
        if (ke.key === 'Escape') {
          el.textContent = node.textContent || '';
          el.blur();
        }
      });
    });
  } else {
    if (solidFill) el.style.backgroundColor = solidFill.hex;
    const sw = node.strokeWidth ?? (solidStroke ? 1 : 0);
    if (solidStroke && sw > 0) {
      el.style.border = `${sw}px solid ${solidStroke.hex}`;
    } else {
      el.style.border = 'none';
    }

    if (node.shadowStyle === 'hard') {
      const c = node.shadowColor || '#111111';
      el.style.boxShadow = path.length === 0 ? `7px 7px 0 ${c}` : `3px 3px 0 ${c}`;
    } else if (node.shadowStyle === 'soft' || (node.shadowStyle === undefined && node.hasShadow)) {
      const c = node.shadowColor || 'rgba(15, 23, 42, 0.12)';
      el.style.boxShadow = `0 14px 36px ${c}`;
    } else {
      el.style.boxShadow = 'none';
    }
  }

  if (path.length > 0 && solidFill && node.type !== 'IMAGE') {
    el.addEventListener('click', (e) => {
      if (el.contentEditable === 'true') return;
      e.stopPropagation();
      selectFrame(frameId);
      const groupPath = path.slice(0, -1);
      const parent = groupPath.reduce((n, i) => n.children[i], adapter.getTopLevelFrame(frameId));
      if (
        !e.altKey &&
        groupPath.length &&
        parent.children?.length === 1 &&
        node.type === 'TEXT' &&
        parent.fills?.[0]?.type === 'SOLID'
      ) {
        openLayerInspector({ frameId, path: groupPath, name: parent.name, hex: color(parent) });
      } else openLayerInspector({ frameId, path, name: node.name, hex: solidFill.hex });
    });
  }

  if (node.children && node.children.length > 0) {
    node.children.forEach((child, idx) => {
      el.appendChild(renderNodeElement(child, frameId, [...path, idx]));
    });
  }

  return el;
}

// ---------------------------------------------------------------------------
// 分支血缘连线（支持按维度着色 + 多父节点混搭汇聚线）
// ---------------------------------------------------------------------------
function renderBranchConnectors(frames) {
  const frameById = new Map(frames.map((f) => [f.id, f]));
  const dotColors = {
    color: '#2563eb',
    layout: '#7c3aed',
    style: '#d97706',
    remix: '#db2777',
  };
  const parts = [];

  for (const frame of frames) {
    const meta = adapter.getFrameBranchMeta(frame.id);
    if (!meta) continue;
    const parentIds =
      meta.sourceFrameIds && meta.sourceFrameIds.length > 0 ? meta.sourceFrameIds : [meta.parentFrameId];
    const dim = meta.dimension || 'color';
    const dotColor = dotColors[dim] || '#2563eb';

    parentIds.forEach((pid, idx) => {
      const parent = frameById.get(pid);
      if (!parent) return;

      const startX = parent.x + parent.width;
      const startY = parent.y + parent.height * (0.42 + idx * 0.06);
      const endX = frame.x;
      const endY = frame.y + frame.height * (0.42 + idx * 0.06);
      const dx = Math.max(54, Math.abs(endX - startX) * 0.42);
      const d = `M ${startX} ${startY} C ${startX + dx} ${startY}, ${endX - dx} ${endY}, ${endX} ${endY}`;

      parts.push(`
        <path class="branch-curve branch-curve--${dim}" d="${d}" />
        <circle fill="${dotColor}" cx="${startX}" cy="${startY}" r="3.5" />
        <circle fill="${dotColor}" cx="${endX}" cy="${endY}" r="3.5" />
      `);
    });
  }

  branchLinesEl.innerHTML = parts.join('');
}

function getDimBadgeMeta(meta) {
  if (!meta) return { cls: 'origin', text: '原稿' };
  if (meta.dimension === 'layout') return { cls: 'layout', text: '版式' };
  if (meta.dimension === 'style') return { cls: 'style', text: '风格' };
  if (meta.dimension === 'remix') return { cls: 'remix', text: '混搭' };
  return { cls: 'color', text: meta.source === 'reference' ? '参考图' : '配色' };
}

function renderFrames() {
  const frames = adapter.getTopLevelFrames();
  const selectedIds = adapter.getSelectedIds();
  const state = store.getState();

  renderBranchConnectors(frames);
  framesLayerEl.innerHTML = '';

  for (const frame of frames) {
    const isSelected = selectedIds.includes(frame.id);
    const meta = adapter.getFrameBranchMeta(frame.id);
    const badge = getDimBadgeMeta(meta);

    const wrap = document.createElement('div');
    wrap.dataset.frame = frame.id;
    wrap.className = `artboard-wrap${isSelected ? ' is-selected' : ''}`;
    wrap.style.left = `${frame.x}px`;
    wrap.style.top = `${frame.y}px`;
    wrap.style.width = `${frame.width}px`;
    wrap.style.height = `${frame.height}px`;

    const header = document.createElement('div');
    header.className = 'artboard-header';

    const titleSpan = document.createElement('span');
    titleSpan.className = 'artboard-title';
    titleSpan.innerHTML = `<span class="dim-badge dim-badge--${badge.cls}">${badge.text}</span>${esc(
      meta ? meta.directionName : frame.name
    )}`;
    header.appendChild(titleSpan);

    // 拖动标题栏自由摆放画框，连线实时跟随
    header.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button')) return;
      e.stopPropagation();
      selectFrame(frame.id);
      const startX = e.clientX;
      const startY = e.clientY;
      const origX = frame.x;
      const origY = frame.y;
      const dragging = adapter;
      const liveWrap = Array.from(framesLayerEl.children).find((el) => el.dataset.frame === frame.id);
      let moved = null;

      const onMove = (me) => {
        const nextX = origX + (me.clientX - startX) / camera.scale;
        const nextY = origY + (me.clientY - startY) / camera.scale;
        if (dragging !== adapter) return;
        moved = { x: nextX, y: nextY };
        liveWrap.style.left = nextX + 'px';
        liveWrap.style.top = nextY + 'px';
        Object.assign(frame, moved);
        renderBranchConnectors(frames);
      };
      const onUp = () => {
        if (moved && dragging === adapter) {
          adapter.moveFrame(frame.id, moved.x, moved.y);
          store.onSelectionChanged();
        }
        window.removeEventListener('pointercancel', onUp);
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    });

    if (meta) {
      const bar = document.createElement('div');
      bar.className = 'branch-bar';

      if (meta.dimension !== 'layout' && meta.previewSwatches?.length) {
        const swWrap = document.createElement('span');
        swWrap.className = 'branch-bar__swatches';
        for (const hex of palette(frame).slice(0, 4)) {
          const dot = document.createElement('button');
          dot.type = 'button';
          dot.className = 'branch-bar__swatch';
          dot.style.backgroundColor = hex;
          dot.title = `复制色值 ${hex}`;
          dot.addEventListener('click', (e) => {
            e.stopPropagation();
            navigator.clipboard?.writeText(hex).catch(() => {});
            showToast(`已复制色值 ${hex}`);
          });
          swWrap.appendChild(dot);
        }
        bar.appendChild(swWrap);
      }

      const applyBtn = document.createElement('button');
      applyBtn.type = 'button';
      applyBtn.className = 'branch-bar__btn branch-bar__btn--primary';
      applyBtn.textContent = adapter.getFrameBranchMeta(meta.parentFrameId) ? '回填父稿' : '回填原稿';
      applyBtn.title = '一键应用该分支改动回原稿（Cmd+Z 可还原）';
      applyBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        try {
          const { parentFrameId } = store.applyBranchToOriginal(frame.id);
          hideLayerInspector();
          store.closePopover();
          selectFrame(parentFrameId);
          renderAll();
          showToast(`已将「${meta.directionName}」回填到父稿 · Cmd+Z 可还原`);
        } catch (err) {
          showToast(err.message);
        }
      });
      bar.appendChild(applyBtn);

      const contBtn = document.createElement('button');
      contBtn.type = 'button';
      contBtn.className = 'branch-bar__btn';
      contBtn.textContent = '继续探索';
      contBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        hideLayerInspector();
        store.continueFromBranch(frame.id);
      });
      bar.appendChild(contBtn);

      header.appendChild(bar);
    } else if (isSelected) {
      const trigger = document.createElement('button');
      trigger.type = 'button';
      trigger.className = 'explore-trigger';
      trigger.innerHTML = `<span class="explore-trigger__spark"></span><span>探索方向</span>`;
      trigger.addEventListener('click', (e) => {
        e.stopPropagation();
        if (state.isOpen) {
          store.closePopover();
        } else {
          store.openPopover();
        }
      });
      header.appendChild(trigger);
    }

    wrap.appendChild(header);

    const surface = renderNodeElement({ ...frame, x: 0, y: 0 }, frame.id, []);
    surface.classList.add('artboard-surface');
    if (currentDocId === 'tides') renderPoster(surface, frame);
    surface.addEventListener('click', (e) => {
      e.stopPropagation();
      selectFrame(frame.id);
      if (frame.fills?.[0]?.type === 'SOLID')
        openLayerInspector({ frameId: frame.id, path: [], name: frame.name, hex: color(frame) });
      else hideLayerInspector();
    });

    wrap.appendChild(surface);
    framesLayerEl.appendChild(wrap);
  }
}

// ---------------------------------------------------------------------------
// 渲染三维度探索浮层（配色+参考图 / 版式构图 / 视觉风格 DNA）
// ---------------------------------------------------------------------------
function renderPopover() {
  const state = store.getState();
  if (!state.isOpen) {
    popoverHostEl.innerHTML = '';
    return;
  }

  const snap = state.snapshot;
  const tab = state.activeTab;

  let bodyHtml = '';
  let commitLabel = '创建两个分支';
  let canCommit = false;

  if (tab === 'color') {
    const presetsHtml = PRESET_PAIRS.map((pair) => {
      const active =
        !state.referenceLabel &&
        state.activePresetPairId === pair.id &&
        state.proposals?.[0]?.source === 'preset';
      return `<button type="button" class="preset-chip ${active ? 'is-active' : ''}" data-preset="${pair.id}" ${
        state.status === 'loading' ? 'disabled' : ''
      }>${pair.label}</button>`;
    }).join('');

    const moodCardsHtml = BUILTIN_MOOD_REFERENCES.map((mood) => {
      const active = state.referenceLabel === mood.label;
      return `
        <button type="button" class="mood-card ${active ? 'is-active' : ''}" data-mood="${mood.id}">
          <div class="mood-card__swatch" style="background:${mood.gradient}"></div>
          <span class="mood-card__name">${mood.label}</span>
        </button>`;
    }).join('');

    const cardsHtml = state.proposals
      ? `<div class="preview-grid">
          ${state.proposals
            .map((p) => {
              const swatches = snap ? pickPreviewSwatches(snap, p.tokenMap) : [];
              const badge = p.source === 'ai' ? 'AI' : p.source === 'reference' ? '参考图' : '预设';
              return `
                <div class="preview-card">
                  <div class="preview-card__top">
                    <span class="preview-card__name">${esc(p.directionName)}</span>
                    <span class="preview-card__badge">${badge}</span>
                  </div>
                  <div class="preview-swatches">
                    ${swatches.map((hex) => `<span class="preview-swatch" style="background:${hex}" title="${hex}"></span>`).join('')}
                  </div>
                  <p class="preview-card__desc">${esc(p.rationale)}</p>
                  <span class="preview-card__wcag">已检查文字与底色对比度</span>
                </div>`;
            })
            .join('')}
        </div>`
      : '';

    canCommit = Boolean(state.proposals);
    commitLabel = '创建两个配色分支';
    bodyHtml = `
      <div class="preset-row">${presetsHtml}</div>

      <div id="refDropZone" class="ref-zone">
        <div class="ref-zone__head">
          <span class="ref-zone__label">参考图氛围提取${state.referenceLabel ? ` · ${esc(state.referenceLabel)}` : ''}</span>
          <label class="ref-zone__upload">
            拖入图片或点此上传
            <input id="refFileInput" type="file" accept="image/*" />
          </label>
        </div>
        <div class="mood-cards">${moodCardsHtml}</div>
      </div>

      <form id="popPromptForm" class="prompt-form">
        <input
          id="popPromptInput"
          class="prompt-input"
          type="text"
          value="${esc(state.promptText)}"
          placeholder="或输入中文意图：如海边日落，一浅一深"
          ${state.status === 'loading' ? 'disabled' : ''}
        />
        ${
          state.status === 'loading'
            ? `<button id="popCancelBtn" type="button" class="btn-secondary">取消</button>`
            : `<button type="submit" class="btn-secondary" ${!state.hasAiModel ? 'disabled' : ''}>AI 生成</button>`
        }
      </form>
      ${
        !state.hasAiModel
          ? `<div class="notice-line">预设与参考图提取均免配置；想用文字生成可 <button id="popOpenModelBtn" type="button" class="link-btn">连接本机 Qwen3-4B</button></div>`
          : ''
      }
      ${cardsHtml}
    `;
  } else if (tab === 'layout') {
    const pairsHtml = LAYOUT_PRESET_PAIRS.map((pair) => {
      const active = state.activeLayoutPairId === pair.id;
      return `<button type="button" class="preset-chip ${active ? 'is-active' : ''}" data-layout-pair="${pair.id}">${pair.label}</button>`;
    }).join('');

    const cardsHtml = state.layoutProposals
      ? `<div class="preview-grid">
          ${state.layoutProposals
            .map(
              (p) => `
              <div class="preview-card">
                <div class="preview-card__top">
                  <span class="preview-card__name">${esc(p.directionName)}</span>
                  <span class="preview-card__badge">版式</span>
                </div>
                <div class="wireframe-box">${createLayoutDiagramSvg(p.previewDiagram)}</div>
                <div class="tag-row">${p.tags.map((t) => `<span class="mini-tag">${t}</span>`).join('')}</div>
                <p class="preview-card__desc">${esc(p.rationale)}</p>
              </div>`
            )
            .join('')}
        </div>`
      : '';

    canCommit = Boolean(state.layoutProposals);
    commitLabel = '创建两个版式分支';
    bodyHtml = `
      <div class="preset-row">${pairsHtml}</div>
      ${cardsHtml}
    `;
  } else if (tab === 'style') {
    const pairsHtml = STYLE_PRESET_PAIRS.map((pair) => {
      const active = state.activeStylePairId === pair.id;
      return `<button type="button" class="preset-chip ${active ? 'is-active' : ''}" data-style-pair="${pair.id}">${pair.label}</button>`;
    }).join('');

    const cardsHtml = state.styleProposals
      ? `<div class="preview-grid">
          ${state.styleProposals
            .map((p) => {
              const swatches = snap ? pickPreviewSwatches(snap, p.colorProposal.tokenMap) : [];
              const d = p.dna;
              const specimenShadow =
                d.shadowStyle === 'hard'
                  ? `3px 3px 0 ${d.shadowColor || '#111'}`
                  : d.shadowStyle === 'soft'
                    ? '0 4px 12px rgba(0,0,0,0.08)'
                    : 'none';
              return `
                <div class="preview-card">
                  <div class="preview-card__top">
                    <span class="preview-card__name">${esc(p.directionName)}</span>
                    <span class="preview-card__badge">风格 DNA</span>
                  </div>
                  <div
                    class="style-specimen"
                    style="
                      background:${d.theme.canvasBg};
                      color:${d.theme.textPrimary};
                      font-family:${FONT_STACKS[d.fontHeading]};
                      border-radius:${Math.min(12, d.radii.card)}px;
                      border:${Math.max(1, d.strokeWidth)}px solid ${d.theme.stroke};
                      box-shadow:${specimenShadow};
                    "
                  >
                    <span>Aa 标题</span>
                    <span style="padding:2px 6px;border-radius:${Math.min(12, d.radii.button)}px;background:${d.theme.accent};color:${d.theme.textOnAccent};font-size:10px;font-family:${FONT_STACKS[d.fontBody]}">按钮</span>
                  </div>
                  <div class="tag-row">${p.tags.map((t) => `<span class="mini-tag">${t}</span>`).join('')}</div>
                  <div class="preview-swatches">
                    ${swatches.map((hex) => `<span class="preview-swatch" style="background:${hex}" title="${hex}"></span>`).join('')}
                  </div>
                  <p class="preview-card__desc">${esc(p.rationale)}</p>
                </div>`;
            })
            .join('')}
        </div>`
      : '';

    canCommit = Boolean(state.styleProposals);
    commitLabel = '创建两个风格分支';
    bodyHtml = `
      <div class="preset-row">${pairsHtml}</div>
      ${cardsHtml}
    `;
  }

  popoverHostEl.innerHTML = `
    <section class="exp-popover" role="dialog" aria-label="多维方向探索">
      <header class="exp-popover__head">
        <div>
          <div class="exp-popover__title">探索方向 · ${esc(snap?.frameName || '')}</div>
          <div class="exp-popover__sub">原稿锁定保护 · 全部文字与图层保持独立可编辑</div>
        </div>
        <button id="popCloseBtn" type="button" class="icon-btn" aria-label="关闭">×</button>
      </header>

      <div class="dim-tabs" role="tablist">
        <button type="button" class="dim-tab ${tab === 'color' ? 'is-active' : ''}" data-tab="color">配色 / 参考图</button>
        <button type="button" class="dim-tab ${tab === 'layout' ? 'is-active' : ''}" data-tab="layout">版式构图</button>
        <button type="button" class="dim-tab ${tab === 'style' ? 'is-active' : ''}" data-tab="style">视觉风格</button>
      </div>

      ${state.errorMessage ? `<div class="error-box">${esc(state.errorMessage)}</div>` : ''}

      ${bodyHtml}

      <footer class="exp-popover__foot">
        <span class="foot-hint">原稿不改 · Cmd+Z 整轮撤销</span>
        <button
          id="popCommitBtn"
          type="button"
          class="btn-primary"
          ${!canCommit || state.status !== 'preview' ? 'disabled' : ''}
        >
          ${state.status === 'applying' ? '创建中…' : commitLabel}
        </button>
      </footer>
    </section>
  `;

  if (currentDocId.startsWith('generated-')) popoverHostEl.querySelector('[data-tab=layout]').hidden = true;
  if (currentDocId === 'tides') {
    popoverHostEl.querySelector('.dim-tabs').hidden = true;
    popoverHostEl.querySelector('.exp-popover__sub').textContent = '矢量海报 · 只探索配色，保留构图与文字';
  }
  // 绑定事件
  document.getElementById('popCloseBtn')?.addEventListener('click', () => store.closePopover());
  popoverHostEl.querySelectorAll('[data-tab]').forEach((btn) => {
    btn.addEventListener('click', () => store.setActiveTab(btn.getAttribute('data-tab')));
  });

  // 配色 Tab 事件
  popoverHostEl.querySelectorAll('[data-preset]').forEach((btn) => {
    btn.addEventListener('click', () => store.previewPresetPair(btn.getAttribute('data-preset')));
  });
  popoverHostEl.querySelectorAll('[data-mood]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mood = BUILTIN_MOOD_REFERENCES.find((m) => m.id === btn.getAttribute('data-mood'));
      if (mood) {
        store.previewReferenceSwatches(mood.swatches, mood.label);
        showToast(`已提取「${mood.label}」主色氛围，生成浅/深两版预览`);
      }
    });
  });

  // 本地参考图拖拽与选择
  const refDropZone = document.getElementById('refDropZone');
  const refFileInput = document.getElementById('refFileInput');
  refFileInput?.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (file) void handleImageFile(file);
  });
  refDropZone?.addEventListener('dragover', (e) => {
    e.preventDefault();
    refDropZone.classList.add('is-dragover');
  });
  refDropZone?.addEventListener('dragleave', () => refDropZone.classList.remove('is-dragover'));
  refDropZone?.addEventListener('drop', (e) => {
    e.preventDefault();
    refDropZone.classList.remove('is-dragover');
    const file = e.dataTransfer?.files?.[0];
    if (file) void handleImageFile(file);
  });

  document.getElementById('popPromptInput')?.addEventListener('input', (e) => {
    updatingPrompt = true;
    try {
      store.setPromptText(e.target.value);
    } finally {
      updatingPrompt = false;
    }
  });
  document.getElementById('popPromptForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    store.generateWithAi();
  });
  document.getElementById('popCancelBtn')?.addEventListener('click', () => store.cancelPending());
  document.getElementById('popOpenModelBtn')?.addEventListener('click', openModelModal);

  // 版式 & 风格 Tab 事件
  popoverHostEl.querySelectorAll('[data-layout-pair]').forEach((btn) => {
    btn.addEventListener('click', () => store.previewLayoutPair(btn.getAttribute('data-layout-pair')));
  });
  popoverHostEl.querySelectorAll('[data-style-pair]').forEach((btn) => {
    btn.addEventListener('click', () => store.previewStylePair(btn.getAttribute('data-style-pair')));
  });

  document.getElementById('popCommitBtn')?.addEventListener('click', () => {
    const created = store.commitPreview();
    if (created) {
      renderAll();
      const tip =
        currentDocId !== 'tides' && adapter.getTopLevelFrames().length >= 3
          ? '已生成 2 个新分支 · 现在可以点击顶部「✦ 跨分支混搭」融合不同分支！'
          : '已生成 2 个可编辑分支';
      showToast(tip);
    }
  });
}

// ---------------------------------------------------------------------------
// 渲染跨分支 Remix 混搭面板
// ---------------------------------------------------------------------------
function renderRemixPanel() {
  const frames = adapter.getTopLevelFrames();
  const canRemix = frames.length >= 2;
  remixBtn.disabled = !canRemix;
  remixCountEl.textContent = String(frames.length);
  remixCountEl.hidden = !canRemix;

  if (!isRemixOpen || !canRemix) {
    remixHostEl.hidden = true;
    remixHostEl.innerHTML = '';
    return;
  }

  remixHostEl.hidden = false;
  const originFrame = frames[0];

  // 智能默认：优先选中最新的配色/版式/风格分支，减少手动挑选
  const findLatestByDim = (dims) =>
    [...frames].reverse().find((f) => dims.includes(adapter.getFrameBranchMeta(f.id)?.dimension))?.id ||
    originFrame.id;

  const defaultColor = findLatestByDim(['color', 'style']);
  const defaultLayout = findLatestByDim(['layout']);
  const defaultStyle = findLatestByDim(['style']);

  const buildOptions = (selectedId) =>
    frames
      .map((f) => {
        const meta = adapter.getFrameBranchMeta(f.id);
        const label = meta ? `[${getDimBadgeMeta(meta).text}] ${meta.directionName}` : `[原稿] ${f.name}`;
        return `<option value="${f.id}" ${f.id === selectedId ? 'selected' : ''}>${esc(label)}</option>`;
      })
      .join('');

  remixHostEl.innerHTML = `
    <section class="remix-panel" role="dialog" aria-label="跨分支混搭">
      <header class="remix-panel__head">
        <div>
          <div class="remix-panel__title">✦ 跨分支混搭（Remix）</div>
          <div class="remix-panel__sub">把不同分支里最喜欢的维度拼成一版，自动保持文字对比度 ≥ 4.5:1</div>
        </div>
        <button id="closeRemixBtn" type="button" class="icon-btn">×</button>
      </header>

      <label class="remix-field">
        <span>🎨 采用哪一版的配色方案？</span>
        <select id="remixColorSel">${buildOptions(defaultColor)}</select>
      </label>

      <label class="remix-field">
        <span>📐 采用哪一版的版式构图？</span>
        <select id="remixLayoutSel">${buildOptions(defaultLayout)}</select>
      </label>

      <label class="remix-field">
        <span>✨ 采用哪一版的形态风格（字体/圆角/边框/投影）？</span>
        <select id="remixStyleSel">${buildOptions(defaultStyle)}</select>
      </label>

      <button id="runRemixBtn" type="button" class="btn-remix-submit">
        合成混搭新分支
      </button>
    </section>
  `;

  document.getElementById('closeRemixBtn')?.addEventListener('click', () => {
    isRemixOpen = false;
    renderRemixPanel();
  });

  document.getElementById('runRemixBtn')?.addEventListener('click', () => {
    const colorSourceId = document.getElementById('remixColorSel').value;
    const layoutSourceId = document.getElementById('remixLayoutSel').value;
    const styleSourceId = document.getElementById('remixStyleSel').value;
    try {
      const created = store.remixBranches({
        baseFrameId: originFrame.id,
        colorSourceId,
        layoutSourceId,
        styleSourceId,
      });
      isRemixOpen = false;
      renderAll();
      showToast(`已合成「${created.branches[0].directionName}」· 多条血缘连线已标记来源`);
    } catch (err) {
      showToast(err.message);
    }
  });
}

function renderTopbarHistory() {
  undoBtn.disabled = !adapter.canUndo();
  redoBtn.disabled = !adapter.canRedo();
  const lastLabel = adapter.getLastUndoLabel();
  undoBtn.title = lastLabel ? `撤销：${lastLabel} (Cmd+Z)` : '撤销 (Cmd+Z)';
}

function renderAll() {
  renderTopbarHistory();
  renderFrames();
  syncScope();
  saveDocument();
  renderPopover();
  renderRemixPanel();
}

function selectFrame(frameId) {
  const prev = adapter.getSelectedIds()[0];
  if ((prev ?? null) === frameId) return;
  hideLayerInspector();
  adapter.setSelection(frameId ? [frameId] : []);
  store.onSelectionChanged();
}

// ---------------------------------------------------------------------------
// 单图层调色条
// ---------------------------------------------------------------------------
function openLayerInspector(ref) {
  selectedLayerRef = ref;
  inspectorNameEl.textContent = ref.name;
  inspectorColorInput.value = ref.hex;
  inspectorHexEl.textContent = ref.hex;
  const frame = adapter.getTopLevelFrame(ref.frameId);
  const colors = palette(frame);
  quickPalette.replaceChildren(
    ...colors.map((hex) => {
      const swatch = document.createElement('button');
      swatch.className = 'branch-bar__swatch';
      swatch.style.backgroundColor = hex;
      swatch.style.width = swatch.style.height = '17px';
      swatch.title = '应用 ' + hex;
      swatch.setAttribute('aria-label', swatch.title);
      swatch.onclick = () => {
        inspectorColorInput.value = hex;
        applyLayerColor();
      };
      return swatch;
    })
  );
  layerInspectorEl.hidden = false;
  syncScope();
}

function hideLayerInspector() {
  selectedLayerRef = null;
  layerInspectorEl.hidden = true;
  syncScope();
}

const quickPalette = document.createElement('div');
quickPalette.className = 'branch-bar__swatches';
layerInspectorEl.insertBefore(quickPalette, inspectorCloseBtn);
Object.assign(layerInspectorEl.style, { maxWidth: 'calc(100% - 32px)', flexWrap: 'wrap' });
inspectorColorInput.addEventListener('change', applyLayerColor);
function applyLayerColor() {
  if (!selectedLayerRef) return;
  const nextHex = inspectorColorInput.value.toUpperCase();
  if (nextHex === selectedLayerRef.hex.toUpperCase()) return;
  adapter.manualEditPaintHex(selectedLayerRef.frameId, selectedLayerRef.path, 'fill', 0, nextHex);
  store.onSelectionChanged();
  selectedLayerRef.hex = nextHex;
  inspectorHexEl.textContent = nextHex;
  renderAll();
  showToast(`已微调「${selectedLayerRef.name}」为 ${nextHex}`);
}

inspectorCloseBtn.addEventListener('click', hideLayerInspector);

// ---------------------------------------------------------------------------
// 画布平移、缩放与快捷键
// ---------------------------------------------------------------------------
let hand = false;
let spaceDown = false;
function syncHand() {
  worldEl.style.pointerEvents = hand || spaceDown ? 'none' : '';
}
window.addEventListener('keyup', (e) => {
  if (e.code === 'Space') {
    spaceDown = false;
    syncHand();
  }
});
window.addEventListener('blur', () => {
  spaceDown = false;
  syncHand();
});
viewportEl.addEventListener('pointerdown', (e) => {
  if (
    e.target.closest('.artboard-wrap') ||
    e.target.closest('.popover-host') ||
    e.target.closest('.remix-host') ||
    e.target.closest('.layer-inspector')
  ) {
    return;
  }
  hideLayerInspector();
  if (store.getState().isOpen) store.closePopover();

  viewportEl.classList.add('is-panning');
  const startX = e.clientX;
  const startY = e.clientY;
  const origX = camera.x;
  const origY = camera.y;

  const onMove = (me) => {
    fitted = null;
    camera.x = origX + (me.clientX - startX);
    camera.y = origY + (me.clientY - startY);
    applyCameraTransform();
  };
  const onUp = () => {
    viewportEl.classList.remove('is-panning');
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
  };
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
});

viewportEl.addEventListener(
  'wheel',
  (e) => {
    if (e.target.closest('.popover-host,.remix-host,.layer-inspector')) return;
    e.preventDefault();
    fitted = null;
    if (!e.ctrlKey && !e.metaKey && (e.shiftKey || e.deltaX)) {
      camera.x -= e.deltaX || e.deltaY;
      if (e.deltaX) camera.y -= e.deltaY;
      applyCameraTransform();
      return;
    }
    const rect = viewportEl.getBoundingClientRect();
    const pointerX = e.clientX - rect.left;
    const pointerY = e.clientY - rect.top;
    const zoomFactor = e.deltaY < 0 ? 1.08 : 0.92;
    const nextScale = Math.max(0.08, Math.min(3, camera.scale * zoomFactor));
    const worldX = (pointerX - camera.x) / camera.scale;
    const worldY = (pointerY - camera.y) / camera.scale;

    camera.scale = nextScale;
    camera.x = pointerX - worldX * nextScale;
    camera.y = pointerY - worldY * nextScale;
    applyCameraTransform();
  },
  { passive: false }
);

window.addEventListener('keydown', (e) => {
  if (
    document.activeElement?.tagName === 'INPUT' ||
    document.activeElement?.tagName === 'TEXTAREA' ||
    document.activeElement?.getAttribute('contenteditable') === 'true'
  ) {
    return;
  }
  const mod = e.metaKey || e.ctrlKey;
  if (mod && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    if (e.shiftKey) {
      if (historyStep('redo')) {
        renderAll();
        showToast('已重做');
      }
    } else if (historyStep('undo')) {
      renderAll();
      showToast('已撤销');
    }
  } else if (!mod && !e.isComposing && ['h', 'v'].includes(e.key.toLowerCase())) {
    hand = e.key.toLowerCase() === 'h';
    syncHand();
    showToast(hand ? '抓手模式 · 按 V 恢复选择' : '选择模式');
  } else if (!mod && e.code === 'Space' && !e.target.closest('select,summary,button:focus-visible')) {
    e.preventDefault();
    spaceDown = true;
    syncHand();
  } else if (['0', 'f'].includes(e.key.toLowerCase()) && !mod) {
    focusFrameIds([]);
  } else if (e.key === 'Escape') {
    hand = false;
    syncHand();
    exportMenu.open = false;
    hideLayerInspector();
    if (!modelModal.hidden) modelModal.hidden = true;
    else if (isRemixOpen) {
      isRemixOpen = false;
      renderRemixPanel();
    } else if (store.getState().isOpen) store.closePopover();
  }
});

// ---------------------------------------------------------------------------
// 顶部工具栏事件
// ---------------------------------------------------------------------------
const promptForm = document.querySelector('#designForm');
const aiText = document.querySelector('#designPrompt');
const aiSend = document.querySelector('#designSubmit');
const aiStatus = document.querySelector('#designStatus');
const scopeBtn = document.querySelector('#designScope');
const panel = document.querySelector('#designLog');
const audit = document.querySelector('#designAudit');
const logButton = document.querySelector('#showLog');
let pending = null;
const docPrefix = 'ai-canvas.exploration.v2.generated-';
function addDesign(frame, restore = false) {
  const doc = { id: frame.id, label: '✦ ' + frame.name, frame };
  SAMPLE_DOCUMENTS.push(doc);
  if (!restore) {
    sampleSelect.add(new Option(doc.label, doc.id));
    loadSampleDocument(doc.id);
  }
}
function restoreDesigns() {
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k?.startsWith(docPrefix)) continue;
      try {
        const frame = JSON.parse(localStorage.getItem(k))?.[0];
        if (frame?.type === 'FRAME' && k === 'ai-canvas.exploration.v2.' + frame.id) addDesign(frame, true);
      } catch {}
    }
  } catch {}
}
function syncScope() {
  const ref = selectedLayerRef?.path.length ? selectedLayerRef : null;
  scopeBtn.textContent = ref ? '仅改 · ' + ref.name + ' ×' : '✦ 新建设计';
  scopeBtn.disabled = !ref;
  aiText.placeholder = ref
    ? '只修改选中区域，例如「改成橙色」'
    : '描述你想要的设计，例如「一张夜间观星活动报名卡」';
  aiSend.textContent = pending ? '取消' : ref ? '修改选区' : '生成设计';
  aiText.disabled = !!pending;
  framesLayerEl.querySelectorAll('.ai-target').forEach((el) => el.classList.remove('ai-target'));
  if (ref) {
    const wrap = Array.from(framesLayerEl.children).find((el) => el.dataset.frame === ref.frameId);
    const layer =
      wrap?.querySelector('[data-path="' + ref.path.join('.') + '"]') ||
      wrap?.querySelector('[data-layer="' + (ref.path[0] + 1) + '"]');
    layer?.classList.add('ai-target');
  }
}
scopeBtn.onclick = () => {
  hideLayerInspector();
  aiText.focus();
};
logButton.onclick = () => panel.showModal();
document.querySelector('#dismissLog').onclick = () => panel.close();
promptForm.addEventListener('pointerdown', (e) => e.stopPropagation());
promptForm.addEventListener('wheel', (e) => e.stopPropagation());
aiText.onkeydown = (e) => {
  if (e.key === 'Escape') aiText.blur();
};
function countLayers(n) {
  return 1 + (n.children ?? []).reduce((s, c) => s + countLayers(c), 0);
}
async function infer(cfg, system, prompt, schema, signal) {
  const local = cfg.baseUrl.replace(/\/$/, '') === 'http://127.0.0.1:11440/v1';
  const body = {
    model: cfg.model,
    temperature: 0.12,
    max_tokens: 1000,
    stream: false,
    response_format: local
      ? { type: 'json_schema', json_schema: { name: 'canvas', strict: true, schema } }
      : { type: 'json_object' },
    messages: [
      { role: 'system', content: system + (local ? '' : '\nJSON Schema: ' + JSON.stringify(schema)) },
      { role: 'user', content: prompt },
    ],
  };
  const res = await postChat(cfg, body, AbortSignal.any([signal, AbortSignal.timeout(90000)])).catch(
    (err) => {
      if (err.name === 'TypeError') throw Error('未连接到模型，请检查本机推理服务或接口地址');
      throw err;
    }
  );
  if (!res.ok) {
    const detail = await res.text();
    audit.textContent = localQwen(cfg) ? detail.slice(0, 500) : '模型接口返回 ' + res.status;
    logButton.hidden = false;
    throw Error('模型接口返回 ' + res.status + '，请检查模型服务或设置');
  }
  const data = await res.json();
  const raw = data.choices?.[0]?.message?.content;
  if (typeof raw !== 'string' || !raw.trim()) throw Error('模型未返回内容');
  audit.textContent = [data.model || cfg.model, '用户指令', prompt, '模型返回', raw].join('\n\n');
  logButton.hidden = false;
  try {
    return {
      model: data.model || cfg.model,
      result: JSON.parse(
        raw
          .replace(/<think>[\s\S]*?<\/think>/g, '')
          .replace(/^```(?:json)?\s*|\s*```$/g, '')
          .trim()
      ),
    };
  } catch {
    throw Error('模型未返回完整的 JSON，请重试');
  }
}
promptForm.onsubmit = async (e) => {
  e.preventDefault();
  if (pending) {
    pending.abort();
    return;
  }
  const cfg = loadModelConfig();
  if (!cfg?.baseUrl || !cfg?.model) {
    openModelModal();
    return;
  }
  const prompt = aiText.value.trim();
  if (!prompt) {
    aiText.focus();
    return;
  }
  const ref = selectedLayerRef?.path.length ? selectedLayerRef : null;
  const source = adapter;
  const controller = (pending = new AbortController());
  const started = performance.now();
  syncScope();
  logButton.hidden = true;
  aiStatus.textContent = cfg.model + ' 正在' + (ref ? '修改选区…' : '生成图层…');
  try {
    const frame = ref ? source.getTopLevelFrame(ref.frameId) : null;
    const req = ref ? editRequest(frame, ref.path) : null;
    const message = ref ? '当前选区：' + JSON.stringify(req.before) + '\n要求：' + prompt : prompt;
    const { model, result } = await infer(
      cfg,
      ref ? editSystem : designSystem,
      message,
      req?.schema || designSchema,
      controller.signal
    );
    if (
      controller.signal.aborted ||
      source !== adapter ||
      ref !== (selectedLayerRef?.path.length ? selectedLayerRef : null)
    )
      throw Error('选区或文档已切换，没有写入');
    const elapsed = ((performance.now() - started) / 1000).toFixed(1) + 's';
    let note;
    if (ref) {
      const change = applySelectedEdit(source, frame, ref.path, result);
      store.onSelectionChanged();
      renderAll();
      openLayerInspector({ ...ref, hex: change.after.fill });
      note = '只改了' + ref.name + ' · 区外 ' + change.unchanged + ' 层未变';
      audit.textContent += '\n\n实际写入\n' + JSON.stringify(change, null, 2);
    } else {
      const design = buildDesign(result, 'generated-' + crypto.randomUUID());
      addDesign(design);
      note = '生成 ' + countLayers(design) + ' 个可编辑图层';
    }
    aiText.value = '';
    aiStatus.textContent = note + ' · ' + elapsed;
    audit.textContent += '\n\n' + note + ' · ' + model + ' · ' + elapsed;
  } catch (err) {
    aiStatus.textContent = controller.signal.aborted
      ? '已取消，没有写入'
      : err.name === 'TimeoutError'
        ? '推理超时，没有写入'
        : err.message;
    showToast(aiStatus.textContent);
  } finally {
    pending = null;
    syncScope();
  }
};

restoreDesigns();
SAMPLE_DOCUMENTS.forEach((doc) => {
  const opt = document.createElement('option');
  opt.value = doc.id;
  opt.textContent = doc.label;
  sampleSelect.appendChild(opt);
});

sampleSelect.addEventListener('change', () => loadSampleDocument(sampleSelect.value));

undoBtn.addEventListener('click', () => {
  if (historyStep('undo')) {
    renderAll();
    showToast('已撤销');
  }
});
redoBtn.addEventListener('click', () => {
  if (historyStep('redo')) {
    renderAll();
    showToast('已重做');
  }
});
remixBtn.addEventListener('click', () => {
  if (store.getState().isOpen) store.closePopover();
  isRemixOpen = !isRemixOpen;
  renderRemixPanel();
});
fitBtn.addEventListener('click', () => focusFrameIds([]));

themeBtn.addEventListener('click', () => {
  const isDark = document.body.getAttribute('data-theme') === 'dark';
  document.body.setAttribute('data-theme', isDark ? 'light' : 'dark');
  themeBtn.textContent = isDark ? '☾ 暗色画布' : '☀ 浅色画布';
});

function openModelModal() {
  const cfg = loadModelConfig();
  cfgBaseUrlInput.value = cfg?.baseUrl || 'http://127.0.0.1:11440/v1';
  cfgModelInput.value = cfg?.model || 'qwen2.5-coder:1.5b';
  cfgApiKeyInput.value = cfg?.apiKey || '';
  modelModal.hidden = false;
}

modelBtn.addEventListener('click', openModelModal);
closeModelModalBtn.addEventListener('click', () => (modelModal.hidden = true));
modelModal.addEventListener('click', (e) => {
  if (e.target === modelModal) modelModal.hidden = true;
});

modelForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const cfg = {
    baseUrl: cfgBaseUrlInput.value.trim(),
    model: cfgModelInput.value.trim(),
    apiKey: cfgApiKeyInput.value.trim(),
  };
  if (!cfg.baseUrl || !cfg.model) {
    showToast('请填写模型接口地址和模型名称');
    return;
  }
  localStorage.setItem(STORAGE_KEY_MODEL, JSON.stringify(cfg));
  syncModelStatusUi(cfg);
  store.setLlmClient(createProxiedLlmClient(cfg));
  modelModal.hidden = true;
  showToast(`已配置模型 ${cfg.model}`);
});

clearModelCfgBtn.addEventListener('click', () => {
  localStorage.removeItem(STORAGE_KEY_MODEL);
  syncModelStatusUi(null);
  store.setLlmClient(undefined);
  modelModal.hidden = true;
  showToast('已切换为免配置预设与参考图模式');
});

let previousSave = '';
let updatingPrompt = false;
const saveState = document.querySelector('#saveState');
const saveKey = () => 'ai-canvas.exploration.v2.' + currentDocId;
function loadFrames(sample) {
  previousSave = '';
  try {
    const frames = JSON.parse(localStorage.getItem(saveKey()));
    if (Array.isArray(frames) && frames[0]?.id === sample.frame.id) return frames;
  } catch {}
  return [sample.frame];
}
function saveDocument() {
  try {
    const data = JSON.stringify(adapter.getTopLevelFrames());
    if (data === previousSave) return;
    localStorage.setItem(saveKey(), data);
    previousSave = data;
    saveState.textContent = '已保存到本机';
  } catch {
    saveState.textContent = '保存失败';
    showToast('浏览器存储不可用，请先导出选中稿');
  }
}
function renderPoster(surface, frame) {
  surface.innerHTML = svg(frame);
  surface.classList.add('poster');
  const getLayer = (e) => {
    const i = Number(e.target.closest('[data-layer]')?.dataset.layer);
    if (!Number.isInteger(i)) return;
    return { node: i ? frame.children[i - 1] : frame, path: i ? [i - 1] : [] };
  };
  surface.addEventListener('click', (e) => {
    const hit = getLayer(e);
    if (!hit) return;
    e.stopImmediatePropagation();
    selectFrame(frame.id);
    openLayerInspector({ frameId: frame.id, path: hit.path, name: hit.node.name, hex: color(hit.node) });
  });
  surface.addEventListener('dblclick', (e) => {
    const hit = getLayer(e);
    if (hit?.node.type !== 'TEXT') return;
    e.preventDefault();
    const { node, path } = hit;
    const input = document.createElement('input');
    input.className = 'poster-input';
    input.value = node.textContent;
    input.setAttribute('aria-label', node.name);
    Object.assign(input.style, {
      left: node.x + 'px',
      top: node.y - node.height + 'px',
      width: node.width + 'px',
      fontSize: Math.max(14, node.height * 0.8) + 'px',
    });
    input.onclick = (ev) => ev.stopPropagation();
    input.onkeydown = (ev) => {
      if (ev.isComposing) return;
      if (ev.key === 'Escape') input.value = node.textContent;
      if (['Enter', 'Escape'].includes(ev.key)) input.blur();
    };
    const editing = adapter;
    input.onblur = () => {
      const value = input.value.trim();
      input.remove();
      if (editing !== adapter || !value || value === node.textContent) return;
      adapter.manualEditText(frame.id, path, value);
      store.onSelectionChanged();
      renderAll();
    };
    surface.append(input);
    input.select();
    input.focus();
  });
}
const exportMenu = document.querySelector('#exportMenu');
document.addEventListener('click', async (e) => {
  if (!e.target.closest('#exportMenu')) exportMenu.open = false;
  const format = e.target.closest('[data-export]')?.dataset.export;
  if (!format) return;
  exportMenu.open = false;
  try {
    await downloadFrame(adapter.getTopLevelFrame(adapter.getSelectedIds()[0]), format);
    showToast('已导出选中画板 · ' + format.toUpperCase());
  } catch (err) {
    showToast(err.message);
  }
});
viewportEl.addEventListener('dragover', (e) => e.preventDefault());
viewportEl.addEventListener('drop', (e) => {
  e.preventDefault();
  if (e.target.closest('#refDropZone')) return;
  const id = e.target.closest('.artboard-wrap')?.dataset.frame;
  if (id) selectFrame(id);
  void handleImageFile(e.dataTransfer.files[0]);
});
window.addEventListener('paste', (e) => {
  if (!modelModal.hidden || e.target.closest('input,textarea,[contenteditable=true]')) return;
  const file = Array.from(e.clipboardData.files).find((f) => f.type.startsWith('image/'));
  if (file) {
    e.preventDefault();
    void handleImageFile(file);
  }
});

function historyStep(action) {
  hideLayerInspector();
  store.closePopover();
  if (!adapter[action]()) return false;
  if (fitted?.some((id) => !adapter.getTopLevelFrame(id))) focusFrameIds([]);
  if (!adapter.getTopLevelFrame(adapter.getSelectedIds()[0]))
    adapter.setSelection([adapter.getTopLevelFrames()[0].id]);
  store.onSelectionChanged();
  return true;
}
const handleImageFile = async (file) => {
  if (!file || !file.type.startsWith('image/')) {
    showToast('请拖入图片文件（PNG / JPG / WebP）');
    return;
  }
  try {
    const target = adapter.getSelectedIds()[0];
    const current = store;
    const swatches = await extractSwatchesFromImageFile(file);
    if (current !== store || target !== adapter.getSelectedIds()[0]) return;
    if (!swatches.length) throw Error('没有提取到可用颜色');
    hideLayerInspector();
    isRemixOpen = false;
    store.openPopover('color');
    const shortName = file.name.replace(/\.[^.]+$/, '').slice(0, 8) || '参考图';
    store.previewReferenceSwatches(swatches, shortName);
    showToast(`已从「${shortName}」提取 ${swatches.length} 个主色并完成语义映射`);
  } catch (err) {
    showToast(err.message);
  }
};

loadSampleDocument(currentDocId);
