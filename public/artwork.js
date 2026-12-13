const FONT_STACKS = {
  sans: "-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'PingFang SC', 'Inter', sans-serif",
  serif: "'Songti SC', 'Noto Serif SC', 'STSong', Georgia, 'Times New Roman', serif",
  mono: "'SF Mono', 'JetBrains Mono', ui-monospace, Menlo, monospace",
};
const esc = (s) =>
  String(s)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
const color = (n) => (n.fills?.[0]?.type === 'SOLID' ? n.fills[0].hex : '#111111');
function entries(n, path = []) {
  return [{ node: n, path }, ...(n.children ?? []).flatMap((child, i) => entries(child, [...path, i]))];
}
const layers = (n) => entries(n).map((item) => item.node);
const palette = (frame) => [
  ...new Set(
    layers(frame).flatMap((n) =>
      [...(n.fills ?? []), ...(n.strokes ?? [])]
        .filter((p) => p.type === 'SOLID' && p.visible !== false)
        .map((p) => p.hex)
    )
  ),
];
const ink = '#172A37',
  red = '#FF542E',
  blue = '#174576';
const layer = (id, name, type, hex, x, y, width, height, textContent) => ({
  id,
  name,
  type,
  x,
  y,
  width,
  height,
  textContent,
  fills: [{ type: 'SOLID', hex }],
});
function poster() {
  return {
    ...layer('origin', '\u6D77\u5CB8\u58F0\u573A', 'FRAME', '#FBF2DB', 0, 0, 500, 310),
    children: [
      layer('sun', '\u65E5\u8F6E \xB7 \u4E3B\u8272', 'ELLIPSE', red, 293, 35, 163, 163),
      layer('sea', '\u6F6E\u7EBF \xB7 \u5F3A\u8C03', 'VECTOR', blue, 0, 132, 500, 140),
      layer('series', '\u7CFB\u5217\u540D', 'TEXT', ink, 28, 34, 245, 11, 'WAVEFORM   /   SOUND SERIES   06'),
      layer('title', '\u6D77\u62A5\u6807\u9898', 'TEXT', ink, 25, 100, 250, 57, '\u6F6E\u6C50\u4E4B\u95F4'),
      layer('sub', '\u82F1\u6587\u526F\u9898', 'TEXT', ink, 29, 126, 240, 15, 'Between Tides'),
      layer('date', '\u6F14\u51FA\u65E5\u671F', 'TEXT', ink, 28, 287, 205, 14, '08.16   \u2014   08.18'),
      layer(
        'venue',
        '\u5730\u70B9',
        'TEXT',
        ink,
        266,
        287,
        206,
        13,
        '\u821F\u5C71 \xB7 \u4E1C\u6D77\u5CB8\u97F3\u4E50\u8282'
      ),
    ],
  };
}
const paths = Array.from({ length: 34 }, (_, i) => {
  const u = i / 33;
  return (
    'M-5 ' +
    (165 + u * 89) +
    ' C 103 ' +
    (80 + u * 161) +
    ' 157 ' +
    (281 - u * 55) +
    ' 266 ' +
    (185 + u * 66) +
    ' S 426 ' +
    (94 + u * 145) +
    ' 510 ' +
    (155 + u * 90)
  );
});
function svg(f, selected = -1) {
  if (!f.children?.some((n) => n.type === 'VECTOR')) return layoutSvg(f, selected);
  const start = '<svg xmlns="http://www.w3.org/2000/svg" width="500" height="310" viewBox="0 0 500 310">';
  const content = layers(f)
    .map((n, i) => {
      const fill = color(n);
      const mark = ' data-layer="' + i + '"';
      if (!i) return '<rect width="500" height="310" fill="' + fill + '"' + mark + '/>';
      const el =
        n.type === 'ELLIPSE'
          ? '<circle cx="374.5" cy="116.5" r="81.5" fill="' + fill + '"/>'
          : n.type === 'VECTOR'
            ? '<path d="' + paths.join(' ') + '" fill="none" stroke="' + fill + '" stroke-width="1.7"/>'
            : '<text x="' +
              (i === 7 ? 472 : n.x) +
              '" y="' +
              n.y +
              '" fill="' +
              fill +
              '" font-family="Helvetica Neue,Arial,PingFang SC,Microsoft YaHei,sans-serif" font-weight="' +
              (i === 4 ? 900 : 650) +
              '" font-size="' +
              n.height +
              '" letter-spacing="' +
              (i === 3 ? 1.4 : i === 4 ? -3 : 0.3) +
              '" text-anchor="' +
              (i === 7 ? 'end' : 'start') +
              '" ' +
              (Array.from(n.textContent ?? '').reduce(
                (w, c) => w + (c.charCodeAt(0) > 127 ? 1 : 0.61) * n.height,
                0
              ) > n.width
                ? 'textLength="' + n.width + '" lengthAdjust="spacingAndGlyphs"'
                : '') +
              '>' +
              esc(n.textContent ?? '') +
              '</text>';
      const outline =
        i === selected
          ? '<rect x="' +
            (n.x - 3) +
            '" y="' +
            (n.y - (n.type === 'TEXT' ? n.height * 0.88 : 0) - 3) +
            '" width="' +
            (n.width + 6) +
            '" height="' +
            (n.height + 6) +
            '" fill="none" pointer-events="none" stroke="#5263ff" stroke-width="1.5" stroke-dasharray="5 3"/>'
          : '';
      return '<g' + mark + '>' + el + outline + '</g>';
    })
    .join('');
  return start + content + '</svg>';
}
function createArtworkSvg(style) {
  if (style === 'album') {
    return `
      <svg viewBox="0 0 296 206" width="100%" height="100%" preserveAspectRatio="xMidYMid slice">
        <defs>
          <linearGradient id="alb_g" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#1e1b4b"/>
            <stop offset="55%" stop-color="#4c1d95"/>
            <stop offset="100%" stop-color="#f43f5e"/>
          </linearGradient>
        </defs>
        <rect width="296" height="206" fill="url(#alb_g)"/>
        <circle cx="212" cy="72" r="56" fill="rgba(255,255,255,0.16)"/>
        <circle cx="96" cy="148" r="78" fill="rgba(56,189,248,0.22)"/>
        <path d="M0 156 Q74 124 148 152 T296 144 L296 206 L0 206 Z" fill="rgba(15,23,42,0.34)"/>
        <text x="18" y="186" fill="rgba(255,255,255,0.72)" font-size="11" font-family="sans-serif">SOUND   /   02</text>
      </svg>`;
  }
  return `
    <svg viewBox="0 0 312 94" width="100%" height="100%" preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id="spr_g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#93c5fd"/>
          <stop offset="50%" stop-color="#a7f3d0"/>
          <stop offset="100%" stop-color="#fde68a"/>
        </linearGradient>
      </defs>
      <rect width="312" height="94" fill="url(#spr_g)"/>
      <circle cx="256" cy="28" r="36" fill="rgba(255,255,255,0.45)"/>
      <path d="M0 72 Q80 42 162 66 T312 58 L312 94 L0 94 Z" fill="rgba(16,185,129,0.38)"/>
      <text x="14" y="80" fill="rgba(15,23,42,0.68)" font-size="10.5" font-weight="600" font-family="sans-serif">SPRING   /   2026</text>
    </svg>`;
}
function layoutSvg(f, selected) {
  let count = 0;
  const prefix = f.id.replace(/[^A-Za-z0-9_]/g, '');
  function paint(n) {
    const i = count++,
      w = n.width,
      h = n.height,
      hex = color(n),
      r = n.borderRadius ?? 0;
    const stroke = n.strokes?.[0]?.type === 'SOLID' ? n.strokes[0].hex : 'none';
    const tag = ' data-layer="' + i + '"';
    const transform = 'translate(' + (i ? n.x : 0) + ' ' + (i ? n.y : 0) + ')';
    let body =
      '<rect width="' +
      w +
      '" height="' +
      h +
      '" rx="' +
      r +
      '" fill="' +
      hex +
      '" stroke="' +
      esc(stroke) +
      '" stroke-width="' +
      (n.strokeWidth ?? 1) +
      '"/>';
    if (n.type === 'TEXT') {
      const fs = n.fontSize ?? 14,
        lh = fs * (n.lineHeight ?? 1.25),
        align = n.textAlign,
        x = align === 'center' ? w / 2 : align === 'right' ? w : 0;
      const lines = [''];
      let width = 0;
      for (const ch of n.textContent ?? '') {
        const dx = fs * (ch.charCodeAt(0) > 127 ? 1 : 0.55) + (n.letterSpacing || 0);
        if ((width + dx > w || ch === '\n') && lines.length < Math.max(1, Math.floor((h + fs * 0.25) / lh))) {
          lines.push('');
          width = 0;
        }
        lines[lines.length - 1] += ch;
        width += dx;
      }
      const spans = lines
        .map((str, k) => {
          const length = [...str].reduce((sum, ch) => sum + fs * (ch.charCodeAt(0) > 127 ? 1 : 0.55), 0);
          return (
            '<tspan x="' +
            x +
            '" y="' +
            (fs * 0.93 + k * lh) +
            '" ' +
            (length > w ? 'textLength="' + w + '" lengthAdjust="spacingAndGlyphs"' : '') +
            '>' +
            esc(str) +
            '</tspan>'
          );
        })
        .join('');
      body =
        '<text font-family="' +
        esc(FONT_STACKS[n.fontFamily || 'sans']) +
        '" fill="' +
        hex +
        '" font-weight="' +
        (n.fontWeight || 400) +
        '" letter-spacing="' +
        (n.letterSpacing || 0) +
        '" font-size="' +
        fs +
        '" text-anchor="' +
        (align === 'center' ? 'middle' : align === 'right' ? 'end' : 'start') +
        '">' +
        spans +
        '</text>';
    }
    if (n.type === 'IMAGE') {
      const id = prefix + 'clip' + i;
      const art = createArtworkSvg(n.imageStyle ?? 'spring')
        .replaceAll('alb_g', prefix + 'album')
        .replaceAll('spr_g', prefix + 'spring')
        .replace('width="100%" height="100%"', 'width="' + w + '" height="' + h + '"');
      return (
        '<g transform="' +
        transform +
        '" pointer-events="none"><defs><clipPath id="' +
        id +
        '"><rect width="' +
        w +
        '" height="' +
        h +
        '" rx="' +
        r +
        '"/></clipPath></defs><g clip-path="url(#' +
        id +
        ')">' +
        art +
        '</g></g>'
      );
    }
    if (i && (n.shadowStyle === 'hard' || n.shadowStyle === 'soft' || (!n.shadowStyle && n.hasShadow))) {
      const hard = n.shadowStyle === 'hard';
      body =
        '<g style="filter:drop-shadow(' +
        (hard ? '3px 3px 0 ' : '0 14px 18px ') +
        esc(n.shadowColor || (hard ? '#111111' : 'rgba(15,23,42,.12)')) +
        ')">' +
        body +
        '</g>';
    }
    const outline =
      i > 0 && i === selected
        ? '<rect width="' +
          w +
          '" height="' +
          h +
          '" rx="' +
          r +
          '" stroke="#6254ff" stroke-width="2" stroke-dasharray="5 3" fill="none" pointer-events="none"/>'
        : '';
    return (
      '<g transform="' +
      transform +
      '"><g' +
      tag +
      '>' +
      body +
      '</g>' +
      (n.children ?? []).map(paint).join('') +
      outline +
      '</g>'
    );
  }
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" font-family="Helvetica Neue,Arial,PingFang SC,Microsoft YaHei,sans-serif" width="' +
    f.width +
    '" height="' +
    f.height +
    '" viewBox="0 0 ' +
    f.width +
    ' ' +
    f.height +
    '">' +
    paint(f) +
    '</svg>'
  );
}
export { FONT_STACKS, color, createArtworkSvg, entries, esc, layers, palette, poster, svg };
