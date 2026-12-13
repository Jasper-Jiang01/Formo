/**
 * Altera Studio MVP 结构化画稿构造器
 * 生成真实可编辑、可语义提取、可导出 SVG/PNG/JSON 的 FrameNode 树
 */

const BARCODE_WEIGHTS = [2, 1, 4, 1, 2, 5, 1, 1, 2, 4, 1, 2, 1, 2, 1, 4, 1, 3, 5, 1, 1, 2, 4, 1, 2, 1, 2, 1, 4, 1, 3, 4];

export const BUILTIN_REFERENCES = [
  {
    id: 'ref_purple_moon',
    name: '紫色月夜.jpg',
    label: '紫色月夜',
    borrowDimension: '只借配色',
    imageStyle: 'moonwalk',
    swatches: ['#12183A', '#384593', '#7772E8', '#C3B6FF', '#F7F6FF'],
    paletteRole: {
      darkBg: '#12183A',
      surface: '#1F2654',
      header: '#C3B6FF',
      headerInk: '#12183A',
      accent: '#C3B6FF',
      accentInk: '#12183A',
      lightBg: '#F7F6FF',
      lightHeader: '#DCD4FF',
      lightInk: '#1A183B',
      lightAccent: '#5944D8',
      lightAccentInk: '#FFFFFF',
      textLight: '#F7F6FF',
      textMutedLight: '#B8BFE6',
      borderDark: '#384593',
    },
  },
  {
    id: 'ref_sunset_coral',
    name: '日落礁石.jpg',
    label: '日落暖橙',
    borrowDimension: '只借配色',
    imageStyle: 'twilight',
    swatches: ['#231B1A', '#C24A2B', '#FF784E', '#FFD4B8', '#FFF3DE'],
    paletteRole: {
      darkBg: '#231B1A',
      surface: '#352725',
      header: '#FF784E',
      headerInk: '#231B1A',
      accent: '#FF784E',
      accentInk: '#231B1A',
      lightBg: '#FFF3DE',
      lightHeader: '#FF784E',
      lightInk: '#231B1A',
      lightAccent: '#231B1A',
      lightAccentInk: '#FFF3DE',
      textLight: '#FFF3DE',
      textMutedLight: '#E8C5B0',
      borderDark: '#5C3B33',
    },
  },
  {
    id: 'ref_forest_mist',
    name: '晨雾松林.jpg',
    label: '晨雾松林',
    borrowDimension: '只借配色',
    imageStyle: 'spring',
    swatches: ['#102A24', '#1F5C4E', '#38A183', '#B6E6D6', '#F3FBF8'],
    paletteRole: {
      darkBg: '#102A24',
      surface: '#183C34',
      header: '#B6E6D6',
      headerInk: '#102A24',
      accent: '#7EE2C3',
      accentInk: '#102A24',
      lightBg: '#F3FBF8',
      lightHeader: '#D2F2E6',
      lightInk: '#102A24',
      lightAccent: '#1F5C4E',
      lightAccentInk: '#FFFFFF',
      textLight: '#F3FBF8',
      textMutedLight: '#A8D2C4',
      borderDark: '#2A6B5C',
    },
  },
];

export const DEFAULT_MOONWALK_TASK = {
  projectName: '月球漫游',
  brief: '为第一次参加观星的城市青年设计一张报名卡。\n第一眼让人想参加，第二眼能找到时间和地点。',
  lockedItems: ['月球漫游', '第 07 期', '12 月 19 日 19:30', '佘山天文台', '按钮 · 立即报名'],
  referenceId: 'ref_purple_moon',
  customReference: null,
};

/**
 * 从锁定项和自然语言需求中解析卡片字段，确保修改需求或锁定项时两套方向稿同步响应
 */
export function parseTaskFields(task) {
  const locked = Array.isArray(task.lockedItems) ? task.lockedItems : [];
  const title = locked[0] || task.projectName || '月球漫游';
  const issueRaw = locked.find((x) => /期|vol|#|^\d{2}$/i.test(x)) || '第 07 期';
  const issueNum = (issueRaw.match(/\d+/)?.[0] || '07').padStart(2, '0');
  const timeRaw =
    locked.find((x) => /\d+\s*月|\d+\.\d+|:\d{2}/.test(x)) || '12 月 19 日 19:30';
  const compactTime = timeRaw
    .replace(/\s*月\s*/g, '.')
    .replace(/\s*日\s*/g, '   ')
    .replace(/\s+/g, '   ')
    .trim();
  const venue =
    locked.find(
      (x, idx) =>
        idx > 0 &&
        x !== issueRaw &&
        x !== timeRaw &&
        !/按钮|报名|预约|参加|领取|加入/.test(x)
    ) || '佘山天文台';
  const ctaRaw = locked.find((x) => /按钮|报名|预约|参加|加入/.test(x)) || '立即报名';
  const cta = ctaRaw.replace(/^按钮\s*[·:：]\s*/, '').trim() || '立即报名';

  return {
    title,
    issueRaw,
    issueNum,
    timeRaw,
    compactTime,
    venue,
    cta,
    subtitle: '城市观星计划',
    code: `MW-2026-${issueNum}`,
  };
}

/**
 * 从任意 5 色数组推导语义角色（用于用户上传真实参考图后）
 */
export function deriveRoleFromSwatches(swatches) {
  const list = (swatches && swatches.length >= 3 ? swatches : BUILTIN_REFERENCES[0].swatches).map(
    (s) => (typeof s === 'string' ? s : s.hex)
  );
  const lum = (hex) => {
    const h = hex.replace('#', '');
    const r = parseInt(h.slice(0, 2), 16) / 255;
    const g = parseInt(h.slice(2, 4), 16) / 255;
    const b = parseInt(h.slice(4, 6), 16) / 255;
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const sorted = [...list].sort((a, b) => lum(a) - lum(b));
  const darkest = sorted[0] || '#12183A';
  const midDark = sorted[1] || '#384593';
  const mid = sorted[Math.floor(sorted.length / 2)] || '#7772E8';
  const lightAccent = sorted[sorted.length - 2] || '#C3B6FF';
  const lightest = sorted[sorted.length - 1] || '#F7F6FF';
  const darkIsVeryDark = lum(darkest) < 0.25;
  const realDarkBg = darkIsVeryDark ? darkest : '#141833';
  const realLightBg = lum(lightest) > 0.8 ? lightest : '#F7F6FF';
  const realAccent = lum(lightAccent) > 0.48 ? lightAccent : '#C3B6FF';
  return {
    darkBg: realDarkBg,
    surface: midDark,
    header: realAccent,
    headerInk: realDarkBg,
    accent: realAccent,
    accentInk: realDarkBg,
    lightBg: realLightBg,
    lightHeader: lum(lightAccent) > 0.65 ? lightAccent : '#E2DCFF',
    lightInk: realDarkBg,
    lightAccent: lum(mid) < 0.45 ? mid : midDark,
    lightAccentInk: '#FFFFFF',
    textLight: realLightBg,
    textMutedLight: '#C6CBEB',
    borderDark: midDark,
  };
}

/**
 * 方向 A · 仰望星空（沉浸视觉型构图）
 * variant = 'dark' | 'warm' | 'minimal'
 */
export function buildNightSkyFrame(task, role, options = {}) {
  const f = parseTaskFields(task);
  const id = options.id || 'frame_dir_a';
  const metaphorIndex = options.metaphorIndex || 0;
  const isWarm = options.paletteMode === 'warm';
  const bg = isWarm ? '#231B1A' : role.darkBg;
  const accent = isWarm ? '#FF784E' : role.accent;
  const accentInk = isWarm ? '#231B1A' : role.accentInk;
  const textLight = isWarm ? '#FFF3DE' : role.textLight;
  const mutedLight = isWarm ? '#F1D4C2' : role.textMutedLight;
  const imgStyle = isWarm ? 'twilight' : metaphorIndex % 2 === 1 ? 'twilight' : 'moonwalk';

  return {
    id,
    name: options.name || (metaphorIndex % 2 === 1 ? '暮光地平线' : '仰望星空'),
    type: 'FRAME',
    x: options.x ?? 0,
    y: options.y ?? 0,
    width: 380,
    height: 476,
    borderRadius: 20,
    strokeWidth: 1,
    fills: [{ type: 'SOLID', hex: bg }],
    strokes: [{ type: 'SOLID', hex: isWarm ? '#4D332B' : role.borderDark }],
    children: [
      {
        id: `${id}_hero`,
        name: '主视觉星空',
        slot: 'media',
        type: 'IMAGE',
        x: 0,
        y: 0,
        width: 380,
        height: 360,
        borderRadius: 0,
        imageStyle: imgStyle,
        fills: [{ type: 'IMAGE' }],
      },
      {
        id: `${id}_vol`,
        name: '期号',
        slot: 'caption',
        type: 'TEXT',
        x: 22,
        y: 20,
        width: 210,
        height: 18,
        textContent: `MOONWALK  /  VOL. ${f.issueNum}`,
        fontSize: 11.5,
        fontWeight: 600,
        fontFamily: 'mono',
        fills: [{ type: 'SOLID', hex: mutedLight }],
      },
      {
        id: `${id}_org`,
        name: '系列名',
        type: 'TEXT',
        x: 244,
        y: 20,
        width: 114,
        height: 18,
        textContent: f.subtitle,
        fontSize: 11.5,
        fontWeight: 500,
        textAlign: 'right',
        fills: [{ type: 'SOLID', hex: mutedLight }],
      },
      {
        id: `${id}_title`,
        name: '活动标题',
        slot: 'title',
        type: 'TEXT',
        x: 22,
        y: 282,
        width: 336,
        height: 54,
        textContent: f.title,
        fontSize: 40,
        fontWeight: 800,
        letterSpacing: -0.6,
        fills: [{ type: 'SOLID', hex: textLight }],
      },
      {
        id: `${id}_meta`,
        name: '时间地点',
        slot: 'subtitle',
        type: 'TEXT',
        x: 24,
        y: 348,
        width: 332,
        height: 24,
        textContent: `${f.timeRaw}   ·   ${f.venue}`,
        fontSize: 14,
        fontWeight: 500,
        fills: [{ type: 'SOLID', hex: mutedLight }],
      },
      {
        id: `${id}_cta`,
        name: '报名按钮',
        slot: 'primary_cta',
        type: 'FRAME',
        x: 24,
        y: 402,
        width: 332,
        height: 48,
        borderRadius: 24,
        fills: [{ type: 'SOLID', hex: accent }],
        children: [
          {
            id: `${id}_cta_txt`,
            name: '按钮文案',
            type: 'TEXT',
            x: 0,
            y: 14,
            width: 332,
            height: 20,
            textContent: `${f.cta}  →`,
            fontSize: 15,
            fontWeight: 700,
            textAlign: 'center',
            fills: [{ type: 'SOLID', hex: accentInk }],
          },
        ],
      },
    ],
  };
}

/**
 * 方向 B · 登月船票（信息结构型票面构图）
 * theme = 'warm-original' | 'dark-sky' | 'light-paper'
 */
export function buildBoardingPassFrame(task, role, options = {}) {
  const f = parseTaskFields(task);
  const id = options.id || 'frame_dir_b';
  const theme = options.theme || 'warm-original';
  const metaphorIndex = options.metaphorIndex || 0;

  let bodyBg = '#FFF3DE';
  let headerBg = '#FF784E';
  let headerInk = '#1E1A18';
  let bodyInk = '#1E1A18';
  let mutedInk = '#6B5C4E';
  let divider = '#D6C4AB';
  let ctaBg = '#231D1A';
  let ctaInk = '#FFF3DE';
  let border = '#EADAC2';
  let notchColor = '#F5F5FA';

  if (theme === 'dark-sky') {
    bodyBg = role.darkBg;
    headerBg = role.header;
    headerInk = role.headerInk;
    bodyInk = role.textLight;
    mutedInk = role.textMutedLight;
    divider = role.borderDark;
    ctaBg = role.accent;
    ctaInk = role.accentInk;
    border = role.borderDark;
  } else if (theme === 'light-paper') {
    bodyBg = role.lightBg;
    headerBg = role.lightHeader;
    headerInk = role.lightInk;
    bodyInk = role.lightInk;
    mutedInk = '#5B597A';
    divider = '#D5D0EC';
    ctaBg = role.lightAccent;
    ctaInk = role.lightAccentInk;
    border = '#DDD8F5';
  }

  const passSubtitle = metaphorIndex % 2 === 1 ? '星际观测通行证' : '登月船票';
  const passEng = metaphorIndex % 2 === 1 ? 'OBSERVATORY  PASS' : 'L U N A R   B O A R D I N G   P A S S';

  // Generate barcode children
  let bx = 24;
  const barcodeChildren = BARCODE_WEIGHTS.map((w, i) => {
    const bar = {
      id: `${id}_bar_${i}`,
      name: '条码线',
      type: 'RECTANGLE',
      x: bx,
      y: 344,
      width: w,
      height: 28,
      fills: [{ type: 'SOLID', hex: bodyInk }],
    };
    bx += w + (i % 3 === 0 ? 3 : 2);
    return bar;
  });

  return {
    id,
    name: options.name || passSubtitle,
    type: 'FRAME',
    x: options.x ?? 0,
    y: options.y ?? 0,
    width: 380,
    height: 476,
    borderRadius: 20,
    strokeWidth: 1,
    fills: [{ type: 'SOLID', hex: bodyBg }],
    strokes: [{ type: 'SOLID', hex: border }],
    children: [
      {
        id: `${id}_hdr`,
        name: '票头色带',
        type: 'FRAME',
        x: 0,
        y: 0,
        width: 380,
        height: 98,
        borderRadius: 0,
        fills: [{ type: 'SOLID', hex: headerBg }],
        children: [
          {
            id: `${id}_title`,
            name: '活动标题',
            slot: 'title',
            type: 'TEXT',
            x: 24,
            y: 18,
            width: 260,
            height: 44,
            textContent: f.title,
            fontSize: 34,
            fontWeight: 800,
            letterSpacing: -0.5,
            fills: [{ type: 'SOLID', hex: headerInk }],
          },
          {
            id: `${id}_eng`,
            name: '英文副标',
            type: 'TEXT',
            x: 24,
            y: 67,
            width: 280,
            height: 16,
            textContent: passEng,
            fontSize: 10.5,
            fontWeight: 600,
            fontFamily: 'mono',
            fills: [{ type: 'SOLID', hex: headerInk }],
          },
          {
            id: `${id}_arrow`,
            name: '出发箭头',
            type: 'TEXT',
            x: 314,
            y: 26,
            width: 44,
            height: 44,
            textContent: '→',
            fontSize: 38,
            fontWeight: 700,
            textAlign: 'right',
            fills: [{ type: 'SOLID', hex: headerInk }],
          },
        ],
      },
      {
        id: `${id}_issue`,
        name: '期号',
        slot: 'badge',
        type: 'TEXT',
        x: 22,
        y: 116,
        width: 158,
        height: 108,
        textContent: f.issueNum,
        fontSize: 92,
        fontWeight: 900,
        letterSpacing: -3,
        fills: [{ type: 'SOLID', hex: bodyInk }],
      },
      {
        id: `${id}_org`,
        name: '活动系列',
        type: 'TEXT',
        x: 204,
        y: 134,
        width: 152,
        height: 20,
        textContent: f.subtitle,
        fontSize: 13,
        fontWeight: 600,
        fills: [{ type: 'SOLID', hex: mutedInk }],
      },
      {
        id: `${id}_pass_name`,
        name: '票面标题',
        type: 'TEXT',
        x: 204,
        y: 159,
        width: 156,
        height: 36,
        textContent: passSubtitle,
        fontSize: 28,
        fontWeight: 800,
        fills: [{ type: 'SOLID', hex: bodyInk }],
      },
      {
        id: `${id}_route`,
        name: '航线标识',
        type: 'TEXT',
        x: 204,
        y: 202,
        width: 152,
        height: 18,
        textContent: 'EARTH   /   MOON',
        fontSize: 11,
        fontWeight: 600,
        fontFamily: 'mono',
        fills: [{ type: 'SOLID', hex: mutedInk }],
      },
      {
        id: `${id}_div_h`,
        name: '横向分割线',
        type: 'RECTANGLE',
        x: 24,
        y: 240,
        width: 332,
        height: 1,
        fills: [{ type: 'SOLID', hex: divider }],
      },
      {
        id: `${id}_div_v`,
        name: '纵向分割线',
        type: 'RECTANGLE',
        x: 190,
        y: 254,
        width: 1,
        height: 52,
        fills: [{ type: 'SOLID', hex: divider }],
      },
      {
        id: `${id}_time_lbl`,
        name: '时间标签',
        type: 'TEXT',
        x: 24,
        y: 254,
        width: 150,
        height: 16,
        textContent: '出发时间  TIME',
        fontSize: 11,
        fontWeight: 500,
        fills: [{ type: 'SOLID', hex: mutedInk }],
      },
      {
        id: `${id}_time_val`,
        name: '活动时间',
        slot: 'time',
        type: 'TEXT',
        x: 24,
        y: 277,
        width: 158,
        height: 28,
        textContent: f.compactTime,
        fontSize: 20,
        fontWeight: 800,
        fills: [{ type: 'SOLID', hex: bodyInk }],
      },
      {
        id: `${id}_venue_lbl`,
        name: '地点标签',
        type: 'TEXT',
        x: 206,
        y: 254,
        width: 150,
        height: 16,
        textContent: '集合地点  PLACE',
        fontSize: 11,
        fontWeight: 500,
        fills: [{ type: 'SOLID', hex: mutedInk }],
      },
      {
        id: `${id}_venue_val`,
        name: '活动地点',
        slot: 'venue',
        type: 'TEXT',
        x: 206,
        y: 277,
        width: 152,
        height: 28,
        textContent: f.venue,
        fontSize: 20,
        fontWeight: 800,
        fills: [{ type: 'SOLID', hex: bodyInk }],
      },
      {
        id: `${id}_tear`,
        name: '票根撕线',
        type: 'RECTANGLE',
        x: 16,
        y: 322,
        width: 348,
        height: 1,
        fills: [{ type: 'SOLID', hex: divider }],
      },
      {
        id: `${id}_notch_l`,
        name: '左票口',
        type: 'FRAME',
        x: -11,
        y: 311,
        width: 22,
        height: 22,
        borderRadius: 11,
        fills: [{ type: 'SOLID', hex: notchColor }],
      },
      {
        id: `${id}_notch_r`,
        name: '右票口',
        type: 'FRAME',
        x: 369,
        y: 311,
        width: 22,
        height: 22,
        borderRadius: 11,
        fills: [{ type: 'SOLID', hex: notchColor }],
      },
      ...barcodeChildren,
      {
        id: `${id}_code`,
        name: '票据编号',
        type: 'TEXT',
        x: 256,
        y: 349,
        width: 100,
        height: 18,
        textContent: f.code,
        fontSize: 12,
        fontWeight: 600,
        fontFamily: 'mono',
        textAlign: 'right',
        fills: [{ type: 'SOLID', hex: mutedInk }],
      },
      {
        id: `${id}_cta`,
        name: '报名按钮',
        slot: 'primary_cta',
        type: 'FRAME',
        x: 24,
        y: 400,
        width: 332,
        height: 50,
        borderRadius: 12,
        fills: [{ type: 'SOLID', hex: ctaBg }],
        children: [
          {
            id: `${id}_cta_txt`,
            name: '按钮文案',
            type: 'TEXT',
            x: 0,
            y: 15,
            width: 332,
            height: 20,
            textContent: `${f.cta}  →`,
            fontSize: 15,
            fontWeight: 700,
            textAlign: 'center',
            fills: [{ type: 'SOLID', hex: ctaInk }],
          },
        ],
      },
    ],
  };
}

/**
 * 校验必留项是否全部存在于当前 FrameNode 的文本图层中
 */
export function verifyLockedItems(frame, lockedItems) {
  const texts = [];
  function walk(node) {
    if (!node) return;
    if (node.type === 'TEXT' && node.textContent) texts.push(node.textContent);
    for (const c of node.children || []) walk(c);
  }
  walk(frame);
  const fullText = texts.join(' ');
  const missing = [];
  for (const item of lockedItems || []) {
    const clean = item.replace(/^按钮\s*[·:：]\s*/, '').trim();
    const digits = clean.match(/\d+/g);
    const hasExact = fullText.includes(clean);
    const hasDigits = digits && digits.every((d) => fullText.includes(d));
    if (!hasExact && !hasDigits) {
      missing.push(item);
    }
  }
  return { ok: missing.length === 0, total: (lockedItems || []).length, missing };
}
