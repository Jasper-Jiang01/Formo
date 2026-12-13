import { ensureContrast, relativeLuminance } from "/src/features/exploration/colorUtils.ts";
import { BUILTIN_REFERENCES } from "./mvpFrames.js";
export const sets = BUILTIN_REFERENCES.map((r) => r.swatches);
export const esc = (x) =>
  String(x ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
export const ink = (c) => (relativeLuminance(c) > 0.18 ? "#151525" : "#ffffff");
export const pictures = new Map();
export const photo = (id) => pictures.get(id)?.url || "";
export const heights = [640, 480, 270, 920];
export const layouts = ["大图沉浸", "票面分区", "杂志编排", "模块化"];
export const ratios = ["3:4", "1:1", "16:9", "手机页"];
export const fields = {
  title: "主标题",
  sub: "副标题",
  when: "时间",
  where: "地点",
  cta: "按钮文字",
  no: "编号",
};
export function parse(text) {
  const quoted = text.match(/[「《“【]([^」》”】]+)[」》”】]/);
  const title =
    quoted?.[1] ||
    text.match(/(?:标题|主题|活动名)[：:]\s*([^，。\n]+)/)?.[1] ||
    text
      .replace(/^.*?(?:设计一张|做一张|生成一张|来一张|一张|做个|做一个)/, "")
      .split(/[，。\n、,！]/)[0]
      .replace(/(宣传|活动)?(海报|报名卡|封面).*$/, "")
      .slice(0, 14) ||
    "灵感实验";
  return {
    title,
    sub: "灵感手记",
    when: text.match(/\d+\s*月\s*\d+\s*日(?:\s*\d+[：:]\d+)?/)?.[0] || "",
    where: text.match(/(?:在|地点[：:])\s*([^，。\n]{2,16}?)(?:集合|举办|[，。\n]|$)/)?.[1] || "",
    cta:
      text.match(/(?:按钮|入口)(?:写|为|叫|[：:])?\s*[「“]?([^」”。，\n]{2,8})/)?.[1] || "了解更多",
    no: text.match(/第\s*(\d+)\s*期/)?.[1] || "01",
  };
}
export const sample = {
  title: "月球漫游",
  sub: "城市观星计划",
  when: "12 月 19 日 19:30",
  where: "佘山天文台",
  cta: "立即报名",
  no: "07",
};
export function design(values, layout, ratio, colors, main, images = [], logo = "", variant = 0) {
  return {
    values: { ...values },
    layout,
    ratio,
    colors: [...colors],
    main,
    images: [...images],
    logo,
    variant,
    paint: {},
  };
}
export function remix(a, b) {
  return { ...structuredClone(b), colors: [...a.colors], main: a.main, paint: {} };
}
export function fullPalette(f) {
  let cs = f.colors.length ? f.colors : sets[0],
    arr = [...cs].sort((a, b) => relativeLuminance(a) - relativeLuminance(b)),
    bg = arr[0],
    accent = f.main || arr[Math.floor(arr.length * 0.72)];
  if (relativeLuminance(bg) > 0.28 && !f.light) bg = "#141422";
  if (f.light) bg = arr.at(-1);
  return { bg, accent, foreground: ink(bg) };
}
export function svg(f, active = "", prefix = "") {
  const H = heights[f.ratio],
    v = f.values,
    p = f.paint,
    t = f.layout,
    u = H / 640;
  const { bg, accent, foreground } = fullPalette(f);
  let out =
    '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="' +
    H +
    '" viewBox="0 0 480 ' +
    H +
    '" font-family="Arial, PingFang SC, sans-serif">';
  const data = (k) =>
    ' data-layer="' +
    k +
    '"' +
    (active === k ? ' style="outline:4px solid #764aff;outline-offset:-3px"' : "");
  const shade = (k, d) => p[k] || d;
  const rect = (k, x, y, w, h, fill, r = 0) => {
    out +=
      "<rect" +
      data(k) +
      ' x="' +
      x +
      '" y="' +
      y * u +
      '" width="' +
      w +
      '" height="' +
      h * u +
      '" rx="' +
      r +
      '" fill="' +
      shade(k, fill) +
      '"/>';
  };
  const text = (k, str, x, y, size, back = bg, max = 418, bold = 700, center = false) => {
    if (!str) return;
    let width = Array.from(str).reduce((m, c) => m + (/[ -~]/.test(c) ? 0.61 : 1), 0);
    let sz = Math.min(size * Math.min(1.18, u ** 0.72), max / Math.max(1, width)),
      color = ensureContrast(shade(k, ink(back)), back).hex;
    out +=
      "<text" +
      data(k) +
      ' x="' +
      x +
      '" y="' +
      y * u +
      '" font-size="' +
      sz +
      '" font-weight="' +
      bold +
      '" text-anchor="' +
      (center ? "middle" : "start") +
      '" fill="' +
      color +
      '">' +
      esc(str) +
      "</text>";
  };
  function image(key, x, y, w, h, mode = "slice") {
    if (!photo(key)) return;
    out +=
      '<image x="' +
      x +
      '" y="' +
      y * u +
      '" width="' +
      w +
      '" height="' +
      h * u +
      '" href="' +
      photo(key) +
      '" preserveAspectRatio="xMidYMid ' +
      mode +
      '" pointer-events="none"/>';
  }
  function visual(x, y, w, h) {
    let list = f.images.length ? f.images : [null];
    list.forEach((id, i) => {
      let left = x + (w * i) / list.length,
        d = w / list.length;
      if (id) image(id, left, y, d, h);
      else {
        rect("visual", x, y, w, h, accent);
        out +=
          '<g pointer-events="none" fill="none" stroke="' +
          background +
          '" stroke-width="2" opacity=".65">';
        for (let n = 1; n <= 12; n++)
          out +=
            '<ellipse cx="' +
            (x + w * 0.5) +
            '" cy="' +
            (y + h * 0.49) * u +
            '" rx="' +
            w * (0.12 + n * 0.025) +
            '" ry="' +
            h * 0.36 * u +
            '" transform="rotate(' +
            (n * 6 + f.variant * 31) +
            " " +
            (x + w / 2) +
            " " +
            (y + h * 0.49) * u +
            ')"/>';
        out += "</g>";
      }
    });
  }
  const background = shade("background", bg),
    head = shade("head", accent),
    button = shade("button", accent);
  rect("background", 0, 0, 480, 640, bg);
  if (f.original) {
    const { width = 480, height = 640 } = pictures.get(f.original);
    return (
      '<svg xmlns="http://www.w3.org/2000/svg" width="' +
      width +
      '" height="' +
      height +
      '" viewBox="0 0 ' +
      width +
      " " +
      height +
      '"><image href="' +
      photo(f.original) +
      '" width="' +
      width +
      '" height="' +
      height +
      '"/></svg>'
    );
  }
  if (t === 0) {
    visual(0, 0, 480, 361);
    rect("head", 0, 0, 480, 51, accent);
    text("sub", v.sub, 24, 35, 19, head, 311);
    text("no", v.no, 428, 36, 22, head, 53, 900, true);
    text("title", v.title, 26, 449, 62, background, 426, 900);
    text("when", v.when, 28, 505, 21, background, 212);
    text("where", v.where, 258, 505, 21, background, 190);
  } else if (t === 1) {
    rect("head", 0, 0, 480, 137, accent);
    text("title", v.title, 26, 68, 46, head, 367, 900);
    text("sub", v.sub, 28, 112, 19, head, 378);
    text("arrow", "↗", 418, 75, 36, head, 53);
    if (f.ticketImage) image(f.ticketImage, 24, 155, 174, 156);
    else text("no", v.no, 23, 286, 143, background, 179, 900);
    text("detail", v.scene || "登月船票", 223, 242, 39, background, 227, 900);
    text("caption", v.tag || "EARTH   /   MOON", 225, 281, 16, background, 225);
    out +=
      '<path d="M25 ' +
      330 * u +
      "H455 M25 " +
      447 * u +
      'H455" stroke="' +
      ink(background) +
      '" opacity=".35" stroke-dasharray="6 5" pointer-events="none"/>';
    text("timeLabel", "日期  /  TIME", 28, 369, 15, background, 188);
    text("placeLabel", "地点  /  PLACE", 262, 369, 15, background, 181);
    text("when", v.when, 28, 412, 21, background, 216);
    text("where", v.where, 262, 412, 22, background, 190);
    for (let i = 0; i < 47; i++)
      out +=
        '<rect x="' +
        (28 + i * 4.6) +
        '" y="' +
        u * 484 +
        '" width="' +
        (1 + ((i * 7) % 4)) +
        '" height="' +
        u * 35 +
        '" fill="' +
        ink(background) +
        '" pointer-events="none"/>';
    text("serial", "NO. " + v.no, 353, 514, 18, background, 93);
  } else if (t === 2) {
    rect("head", 20, 20, 440, 48, accent);
    text("sub", v.sub, 34, 54, 20, head, 333);
    text("no", v.no, 409, 54, 24, head, 45);
    text("title", v.title, 22, 169, 96, background, 434, 900);
    visual(22, 206, 436, 239);
    text("when", v.when, 24, 507, 22, background, 217);
    text("where", v.where, 262, 507, 22, background, 192);
  } else {
    rect("head", 18, 18, 444, 162, accent, 16);
    text("sub", v.sub, 37, 66, 18, head, 310);
    text("title", v.title, 35, 142, 55, head, 402, 900);
    visual(19, 201, 244, 326);
    text("no", v.no, 280, 313, 99, background, 169, 900);
    text("when", v.when, 280, 401, 21, background, 172);
    text("where", v.where, 280, 468, 23, background, 172);
  }
  rect("button", 26, 553, 428, 65, accent, t === 0 ? 32 : 9);
  text("cta", v.cta, 240, 596, 23, button, 387, 700, true);
  if (f.logo) image(f.logo, t === 1 ? 390 : 374, t === 1 ? 82 : 69, 60, 44, "meet");
  return out + "</svg>";
}
export function review(frames, reason) {
  const h = Math.max(...frames.map((f) => heights[f.ratio])) + 218;
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" width="' +
    (frames.length * 520 + 40) +
    '" height="' +
    h +
    '" style="font-family:Arial,sans-serif"><rect width="100%" height="100%" fill="#f4f5fc"/><text x="40" y="56" font-weight="bold" font-size="28">Altera    /    方案对比</text>' +
    frames
      .map(
        (f, i) =>
          '<g transform="translate(' +
          (40 + i * 520) +
          ' 94)">' +
          (f.original
            ? '<image href="' + photo(f.original) + '" width="480" height="' + (h - 218) + '"/>'
            : svg(f)) +
          '<text y="' +
          (h - 180) +
          '" font-size="20">' +
          String.fromCharCode(65 + i) +
          "　" +
          layouts[f.layout] +
          " · " +
          esc(f.values.title.slice(0, 10)) +
          "</text></g>",
      )
      .join("") +
    '<text x="40" y="' +
    (h - 30) +
    '" font-size="17">' +
    esc([...reason].slice(0, frames.length * 24).join("")) +
    "</text></svg>"
  );
}
export async function download(f, format, mult, all, reason) {
  let name = (f.values.title || "Altera").replace(/[\\/:*?"<>|]/g, "-");
  const source = format === "review" ? review(all, reason) : svg(f);
  let blob = new Blob([source], { type: "image/svg+xml;charset=utf-8" });
  if (format === "json")
    blob = new Blob(
      [
        JSON.stringify(
          {
            name,
            colors: [...new Set([...f.colors, f.main, ...Object.values(f.paint)])],
            primary: f.main,
          },
          null,
          2,
        ),
      ],
      { type: "application/json" },
    );
  if (format === "png" || format === "review") {
    const img = new Image(),
      url = URL.createObjectURL(blob);
    try {
      img.src = url;
      await img.decode();
      const c = document.createElement("canvas");
      c.width = img.width * mult;
      c.height = img.height * mult;
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      blob = await new Promise((resolve) => c.toBlob(resolve));
    } finally {
      URL.revokeObjectURL(url);
    }
    if (format === "review") {
      name += "-评审对比";
      format = "png";
    }
  }
  const a = document.createElement("a");
  a.download = name + "." + format;
  a.href = URL.createObjectURL(blob);
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
