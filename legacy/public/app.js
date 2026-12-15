import { inputs, connection, downstream, template } from "/src/features/exploration/graph.ts";
import { quantizeRgbaToSwatches } from "/src/features/exploration/imagePalette.ts";
import {
  sets,
  fullPalette,
  esc,
  photo,
  pictures,
  svg,
  download,
  ink,
  parse,
  sample,
  design,
  remix,
  fields,
  layouts,
  ratios,
} from "./compose.js";
import { ic } from "./icons.js";
const $ = (id) => document.getElementById(id),
  view = $("view"),
  cards = $("cards"),
  lines = $("lines"),
  menu = $("menu"),
  drawer = $("drawer"),
  modal = $("modal");
const names = {
  asset: "参考",
  brief: "需求",
  palette: "配色",
  layout: "排版",
  style: "情绪板",
  generate: "探索",
  edit: "编辑",
  export: "导出",
};
const coreKinds = ["asset", "brief", "style", "generate"],
  auxKinds = ["palette", "layout", "edit"];
const keys = Object.keys(names),
  colors = ["#14b8a6", "#4d8eff", "#f472b6", "#f59e0b", "#22d3ee", "#8b74ff", "#c084fc", "#fb923c"],
  tips = [
    "拖入单图，拆解可借鉴的视觉基因",
    "一句话起步，锁定事实并展开创意切入点",
    "从参考提取或手动锁主色",
    "四套构图骨架与画幅比例",
    "1–4 张参考打组，提炼可复用风格",
    "默认生成 3 个差异方向，支持分支与混搭",
    "改字换色或局部 AI 修改，保留上游",
    "成品、色板与评审对比图（旧画布兼容）",
  ];
const roles = ["作为主图", "Logo", "已有原稿"],
  modes = ["轻微借鉴", "适中融合", "高度贴合"],
  palNames = ["月夜紫", "落日橙", "松林绿"];
const conceptMeta = [
  { name: "氛围沉浸", reason: "满版视觉放大情绪张力，标题聚焦中心" },
  { name: "票面秩序", reason: "高对比分区强化时间地点，扫描高效" },
  { name: "杂志分栏", reason: "左右图文平衡留白，克制且具阅读节奏" },
  { name: "模块网格", reason: "卡片块清晰拆解信息层级，适合多要点" },
];
const ideasFor = (text = "") =>
  text.includes("月球") || text.includes("观星")
    ? ["夜空逃离", "登月仪式感", "复古船票", "城市观星"]
    : ["沉浸氛围", "秩序排版", "复古拼贴", "极简留白"];
const initialText =
  "给第一次参加观星活动的人设计一张「月球漫游」第 07 期报名卡，12 月 19 日 19:30 在佘山天文台集合，按钮写立即报名。";
const clone = structuredClone,
  uid = () => crypto.randomUUID();
let activeBranch = null;
let g = { name: "月球漫游", nodes: [], edges: [] },
  past = [],
  future = [],
  selection = new Set(),
  scale = 1,
  pan = [0, 0],
  drag,
  boxMode = false,
  scope,
  editor,
  db,
  timer,
  styleLib = [],
  templates = [],
  currentRequest;
const get = (id) => g.nodes.find((n) => n.id === Number(id)),
  src = (n, k) =>
    g.edges
      .filter((e) => e.to === n.id)
      .map((e) => get(e.from))
      .filter((a) => a?.kind === k),
  one = (n, k) => src(n, k)[0];
const tab = (t, k, i, on) =>
  `<button data-${k}="${i}" class="${on ? "active" : ""}">${esc(t)}</button>`;
const btn = (s, act, c = "") => `<button data-do="${act}" class="${c}">${s}</button>`;
const chip = (k) => `<span class="ico" style="--c:${colors[keys.indexOf(k)]}">${ic[k]()}</span>`;
const tabs = (list, key, v) =>
  '<div class="tabs">' + list.map((s, i) => tab(s, key, i, i === v)).join("") + "</div>";
const img = (k, c = "") => `<img draggable="false" class="${c}" src="${photo(k)}" alt="">`;
const collage = (arr) => '<div class="mood">' + arr.map((id) => img(id)).join("") + "</div>";
const swatches = (arr, lock) =>
  '<div class="swatches">' +
  arr
    .map(
      (c, i) =>
        `<button data-color="${i}" class="${lock === c ? "locked" : ""}" style="background:${c};color:${ink(c)}" title="${c} · 锁为主色">${lock === c ? ic.lock(11) : ""}</button>`,
    )
    .join("") +
  "</div>";
const bone = (i) => `<div class="bone b${i}"><i></i><i></i><i></i><i></i></div>`;
function tell(t) {
  clearTimeout(timer);
  $("toast").textContent = t;
  timer = setTimeout(() => ($("toast").textContent = ""), 3700);
}
function hide() {
  menu.hidden = drawer.hidden = true;
}
function close() {
  modal.close();
  hide();
  editor = null;
  modal.onpaste = null;
}
function message(t) {
  if (modal.open) {
    $("alert").textContent = t;
  } else tell(t);
}
function dialog(title, body, ok, cb) {
  hide();
  modal.onpaste = null;
  modal.innerHTML = `<div class="row heading"><h2>${esc(title)}</h2>${btn(ic.x(16), "close", "icon-btn")}</div>${body}<div id="alert" class="danger"></div>${ok ? '<div class="row end">' + btn("取消", "close", "outline") + btn(ok, "ok", "primary") + "</div>" : ""}`;
  if (!modal.open) modal.showModal();
  const yes = modal.querySelector("[data-do=ok]");
  if (yes) yes.onclick = () => Promise.resolve(cb()).catch((e) => message(e.message));
}
function readDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("altera-studio-graph", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("local");
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      db = req.result;
      let r = db.transaction("local").objectStore("local").get("workspace");
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    };
  });
}
function save() {
  if (!db) return;
  $("saved").textContent = "保存中…";
  const tx = db.transaction("local", "readwrite");
  const used = new Set();
  function collect(data) {
    if (typeof data === "string" && pictures.has(data)) used.add(data);
    else if (data && typeof data === "object") Object.values(data).forEach(collect);
  }
  collect(g);
  collect(styleLib);
  const assets = [...pictures].filter(
    ([k]) => used.has(k) && !["moon", "ticket", "luna"].includes(k),
  );
  tx.objectStore("local").put({ g, styleLib, templates, assets, pan, scale }, "workspace");
  tx.oncomplete = () => ($("saved").innerHTML = ic.cloudCheck() + " 已保存在本机");
  tx.onabort = () => ($("saved").textContent = "保存失败，请导出");
}
function cancel() {
  currentRequest?.abort();
  currentRequest = null;
}
let revision = 0;
function snapshot() {
  revision++;
  cancel();
  past.push(clone(g));
  if (past.length > 50) past.shift();
  future = [];
}
function historyMove(a, b) {
  if (!a.length) return tell("没有更多记录");
  close();
  cancel();
  scope = null;
  selection.clear();
  b.push(g);
  g = a.pop();
  render();
  if (
    g.nodes.length &&
    !g.nodes.some((node) => {
      const r = nodeEl(node).getBoundingClientRect();
      return r.right > 56 && r.bottom > 56 && r.top < innerHeight - 100 && r.left < innerWidth;
    })
  )
    fit();
}
function dirty(n) {
  for (let id of downstream(g.edges, n.id)) {
    let v = get(id);
    if (v.results?.length || v.frame) v.dirty = true;
  }
}
function change(n, fn) {
  snapshot();
  fn();
  if (n) {
    dirty(n);
    if (n.kind === "generate" && n.results.length) n.dirty = true;
  }
  render();
}
function make(kind, x, y, data = {}) {
  const defaults = {
    asset: { role: 0, image: "", name: "" },
    brief: { text: "", locked: {} },
    palette: { colors: sets[0], lock: "", name: "月夜紫" },
    layout: { layouts: [0, 1], ratio: 0 },
    style: { images: [], name: "新风格", strength: 1 },
    generate: { count: 3, note: "", results: [], a: 0, b: 1 },
    edit: { reason: "", frame: null },
    export: { format: 0, mult: 2 },
  };
  let n = {
    kind,
    id: Math.max(0, ...g.nodes.map((x) => x.id)) + 1,
    x,
    y,
    ...clone(defaults[kind]),
    ...data,
  };
  g.nodes.push(n);
  return n;
}
function link(a, b) {
  g.edges.push({ from: a.id, to: b.id });
}
function example() {
  g = { name: "月球漫游", nodes: [], edges: [] };
  let a = make("asset", 0, 316, { name: "月夜摄影.jpg", image: "moon" }),
    b = make("brief", 0, 0, {
      text: initialText,
      idea: "登月仪式感",
      locked: {
        title: sample.title,
        when: sample.when,
        where: sample.where,
        no: sample.no,
        cta: sample.cta,
      },
    }),
    c = make("palette", 326, 154, { lock: sets[0][2] }),
    d = make("layout", 326, 404),
    e = make("style", 0, 654, {
      images: ["moon", "ticket", "luna"],
      name: "星夜票集",
      tags: ["暗调氛围", "高对比光影", "冷调情绪"],
    }),
    f = make("generate", 664, 34, {
      count: 3,
      note: "三版拉开氛围、信息秩序与杂志分栏差距。",
      source: "3 个差异方向",
    }),
    h = make("edit", 1364, 34);
  for (let v of [a, b, c, d, e]) link(v, f);
  link(f, h);
  f.results = [
    {
      ...design(sample, 0, 0, sets[0], sets[0][3], ["moon"]),
      rationale: "满版月夜摄影放大情绪张力，标题聚焦视觉中心",
    },
    {
      ...design(sample, 1, 0, ["#211B19", "#FF7749", "#FFF1DA"], "#FF7749"),
      light: true,
      rationale: "高对比票根分区强化时间地点，信息扫描高效",
    },
    {
      ...design(sample, 2, 0, sets[2], sets[2][3], ["moon"]),
      rationale: "左右图文分栏配松林冷绿，克制且具杂志感",
    },
  ];
  f.results[1].paint.button = "#211B19";
  f.locks = clone(b.locked);
  h.frame = remix(f.results[0], f.results[1]);
  h.frame.light = false;
  h.reason = "借用 A 的夜色，保留 B 的行程分区。";
  h.locks = clone(b.locked);
}
const nodeEl = (n) => $("n" + n.id);
function body(n) {
  switch (n.kind) {
    case "asset":
      return (
        (n.image
          ? img(n.image, n.role ? "contain" : "")
          : btn(ic.upload(14) + " 上传一张图片", "configure", "wide soft")) +
        `<div class="row"><b class="cut">${esc(n.name || "支持粘贴截图")}</b>${btn(roles[n.role], "configure", "soft")}</div>` +
        (n.image ? btn(ic.sparkle(13) + " 拆解基因卡", "decompose", "wide soft decompose-btn") : "")
      );
    case "brief": {
      const ideas = ideasFor(n.text);
      return `<h3 class="cut">${esc(n.locked.title || parse(n.text).title)} ${n.locked.no ? "· 第 " + esc(n.locked.no) + " 期" : ""}</h3><div class="desc">${esc(n.text || "一句话起步，点击输入需求")}</div><div class="ideas">${ideas.map((t) => `<button class="idea-chip${n.idea === t ? " active" : ""}" data-idea="${esc(t)}" title="点选创意切入点">${esc(t)}</button>`).join("")}</div><div class="lock">${ic.lock(12)}<span>必留 ${Object.keys(n.locked).length} 项</span>${btn(ic.sparkle(13) + " 润色", "configure", "compact")}</div>`;
    }
    case "palette":
      return (
        swatches(n.colors, n.lock) +
        `<div class="row"><b>${esc(n.name)}</b><small>${n.colors.length} 色 · ${n.lock ? "已锁主色" : "点色块锁定"}</small></div>`
      );
    case "layout":
      return (
        '<div class="bones">' +
        n.layouts.map((i) => `<div class="on">${bone(i)}</div>`).join("") +
        '</div><div class="row"><b class="cut">' +
        n.layouts.map((i) => layouts[i].slice(0, 2)).join(" / ") +
        "</b>" +
        btn(ratios[n.ratio], "configure", "soft") +
        "</div>"
      );
    case "style": {
      let arr = styleImages(n);
      return (
        (arr.length ? collage(arr) : btn("添加 1–4 张参考图", "configure", "wide soft")) +
        (n.tags?.length
          ? `<div class="tags">${n.tags.map((t) => `<span class="tag">${esc(t)}</span>`).join("")}</div>`
          : "") +
        `<div class="row"><b class="cut">${esc(n.name)}</b>${btn(modes[n.strength], "configure", "soft")}</div>`
      );
    }
    case "generate": {
      const colsCls = n.results.length >= 3 ? " cols-3" : "";
      return `<div class="grid${colsCls}">${n.results
        .map((f, i) => {
          const meta = conceptMeta[f.layout % conceptMeta.length];
          return `<div class="cell"><div class="row"><b class="cut">${"ABCD"[i]} · ${meta.name}</b><button class="retry-btn" data-retry="${i}" title="换一版" aria-label="换一版">${ic.refresh(13)}</button></div><div class="preview" data-use="${i}" title="点击采用这版进入编辑">${svg(f)}</div><div class="rationale" title="${esc(f.rationale || meta.reason)}">${esc(f.rationale || meta.reason)}</div><div class="row cell-acts"><button data-borrow="${i}" class="${n.a === i ? "active" : ""}">${n.a === i ? ic.check(11) : ""}借配色</button><button data-keep="${i}" class="${n.b === i ? "active" : ""}">${n.b === i ? ic.check(11) : ""}留版式</button><button data-branch="${i}" class="branch-btn" title="在旁创建子分支继续发散">${ic.branch(11)}发散</button></div></div>`;
        })
        .join("")}</div>
 ${n.results.length ? '<div class="status good">' + ic.check(13) + "<span>" + esc(n.source || "探索方向") + " · " + (n.a === n.b ? "采用 " + "ABCD"[n.a] + " 版" : "借 " + "ABCD"[n.a] + " 配色 + 留 " + "ABCD"[n.b] + " 版式") + "</span></div>" : ""}
 <div class="row explore-bar"><div class="flex">${btn(ic.minus(13), "less", "soft step")}<b class="count">${n.count} 个方向</b>${btn(ic.plus(13), "more", "soft step")}</div><div class="flex">${btn(n.results.length ? ic.refresh(13) + " 重新探索" : ic.sparkle(14) + " 开始探索", "run", n.results.length ? "soft" : "primary")}${n.results.length ? btn("组合进入编辑", "mix", "primary") : ""}</div></div>
 <details class="more-opts"${n.results.length ? "" : " open"}><summary>补充本次要求或禁忌</summary><textarea placeholder="例：保留暗调氛围，不要加小字…" aria-label="备注">${esc(n.note)}</textarea></details>`;
    }
    case "edit":
      return n.frame
        ? `<div class="preview" data-inspect>${svg(n.frame, scope?.id === n.id ? scope.key : "")}</div><div class="row good">${ic.check(13)}<span>${esc(validation(n))}</span></div><div class="flex">${btn("选中区域修改", "configure", "soft wide")}${btn(ic.export() + " 导出", "deliverCard", "outline wide")}</div>`
        : btn("选择上游方向", "load", "soft wide");
    case "export":
      return `<div class="row"><small>${["PNG · " + n.mult + "×", "SVG", "色板 JSON", "评审对比图"][n.format]}</small>${btn("导出成品", "configure", "primary")}</div>`;
  }
}
function validation(n) {
  let missing = Object.keys(n.locks || {}).filter((k) => n.locks[k] !== n.frame.values[k]);
  return missing.length
    ? "请核对 " + missing.map((k) => fields[k]).join("、")
    : Object.keys(n.locks || {}).length + " 项必留内容已核对";
}
function styleImages(n) {
  return [...new Set([...src(n, "asset").map((a) => a.image), ...n.images].filter(Boolean))].slice(
    0,
    4,
  );
}
const geneKinds = new Set(["palette", "layout", "style"]);
function render() {
  cards.innerHTML = g.nodes
    .map((n) => {
      const isGene = geneKinds.has(n.kind);
      const toggle = isGene
        ? `<button class="gene-toggle${n.disabled ? "" : " on"}" data-do="toggleGene" title="${n.disabled ? "已暂停参与生成，点击勾选启用" : "已勾选参与生成，点击暂停"}" aria-label="${n.disabled ? "启用该基因卡" : "暂停该基因卡"}">${n.disabled ? "" : ic.check(11)}</button>`
        : "";
      return `<section data-id="${n.id}" id="n${n.id}" class="card ${n.kind} ${selection.has(n.id) ? "sel" : ""} ${n.disabled ? "muted-card" : ""}" style="--c:${colors[keys.indexOf(n.kind)]};left:${n.x}px;top:${n.y}px"><div class="top"><div class="title">${chip(n.kind)}${names[n.kind]}</div><div class="top-acts">${toggle}${btn(ic.more(), "actions", "more-btn")}</div></div>${body(n)}${n.kind === "export" ? "" : `<button class="port" title="拖出连接或点击继续" aria-label="连接或添加下游节点">${ic.plus(12)}</button>`}${n.dirty ? '<span class="dirty">待更新</span>' : ""}</section>`;
    })
    .join("");
  $("project").innerHTML = esc(g.name) + ic.chevronDown();
  $("scope").innerHTML = scope
    ? "仅改 · " + esc(layerName(scope.key)) + " " + ic.x(12)
    : ic.sparkle(16);
  $("scope").classList.toggle("active", !!scope);
  $("submit").innerHTML = currentRequest
    ? "取消"
    : ic.arrowUp(14) + (scope ? " 仅改这里" : " 直接生成");
  $("phrase").placeholder = scope ? "只描述选中区域的变化" : "说一句想法，或把图片拖到画布上…";
  transform();
  edges();
  save();
}
function transform() {
  $("world").style.transform = `translate(${pan[0]}px,${pan[1]}px) scale(${scale})`;
  $("zoom").textContent = Math.round(scale * 100) + "%";
  view.style.backgroundPosition = pan.join("px ") + "px";
}
function fit(nodes = g.nodes) {
  if (!Array.isArray(nodes)) nodes = g.nodes;
  if (!nodes.length) {
    pan = [0, 0];
    scale = 1;
  } else {
    const x = Math.min(...nodes.map((n) => n.x)),
      y = Math.min(...nodes.map((n) => n.y - (n.results?.length ? 48 : 0))),
      w = Math.max(...nodes.map((n) => n.x + nodeEl(n).offsetWidth)) - x,
      h = Math.max(...nodes.map((n) => n.y + nodeEl(n).offsetHeight)) - y;
    scale = Math.max(
      0.1,
      Math.min(1.22, (view.clientWidth - 60) / w, (view.clientHeight - 125) / h),
    );
    pan = [
      (view.clientWidth - w * scale) / 2 - x * scale,
      (view.clientHeight - 82 - h * scale) / 2 - y * scale,
    ];
  }
  transform();
  save();
}
function point(x, y) {
  return [(x - view.offsetLeft - pan[0]) / scale, (y - view.offsetTop - pan[1]) / scale];
}
function zoom(f, x = view.clientWidth / 2 + 56, y = view.clientHeight / 2 + 56) {
  let [u, v] = point(x, y);
  scale = Math.min(2.5, Math.max(0.08, scale * f));
  pan = [x - 56 - u * scale, y - 56 - v * scale];
  transform();
  save();
}
function output(n) {
  return [n.x + nodeEl(n).offsetWidth, n.y + nodeEl(n).offsetHeight / 2];
}
function curve([x, y], [u, v]) {
  let k = Math.max(47, Math.abs(u - x) * 0.43);
  return `M${x} ${y} C${x + k} ${y} ${u - k} ${v} ${u} ${v}`;
}
function edges(trail = "") {
  cards.querySelectorAll(".in").forEach((v) => v.remove());
  $("lines").innerHTML =
    g.edges
      .map(({ from, to }, i) => {
        let a = get(from),
          b = get(to),
          el = nodeEl(b),
          arr = g.edges
            .filter((e) => e.to === to)
            .map((e) => get(e.from))
            .sort((m, n) => output(m)[1] - output(n)[1]);
        let y = (el.offsetHeight * (arr.indexOf(a) + 1)) / (arr.length + 1),
          path = curve(output(a), [b.x, b.y + y]);
        if (b.x <= a.x + 60 && b.y > a.y) {
          let [x, s] = output(a);
          let end = b.x + el.offsetWidth / 2;
          path = `M${x} ${s} C${x + 54} ${s} ${x + 62} ${b.y - 20} ${end + 70} ${b.y - 38} Q${end} ${b.y - 45} ${end} ${b.y}`;
          y = 0;
        }
        let pin = document.createElement("i");
        pin.className = "in";
        pin.style.top = y + "px";
        if (!y) pin.style.left = "47%";
        el.append(pin);
        const active = selection.has(to) || selection.has(from);
        const paused = a.disabled || b.disabled;
        return `<path class="wire${active ? " active" : ""}${paused ? " paused" : ""}" d="${path}" fill="none" stroke="${paused ? "#3c4157" : active ? "#9580ff" : "#545b78"}" stroke-width="${active && !paused ? "2.5" : "2"}"${paused ? ' stroke-dasharray="5 5"' : ""}/><path data-edge="${i}" class="hit" fill="none" d="${path}"/>`;
      })
      .join("") + trail;
}

const config = () =>
  JSON.parse(
    localStorage.getItem("altera_endpoint") ||
      '{"url":"http://127.0.0.1:11440/v1","model":"qwen2.5-coder:1.5b","enabled":true}',
  );
async function ask(system, user) {
  let cfg = config();
  if (!cfg.enabled) return null;
  const job = new AbortController();
  cancel();
  currentRequest = job;
  $("submit").textContent = "取消";
  message("正在生成…");
  let timeout = setTimeout(() => job.abort(), 55000);
  try {
    let r = await fetch("/api/llm", {
      method: "POST",
      signal: job.signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        baseUrl: cfg.url,
        apiKey: sessionStorage.alteraKey || "",
        body: {
          model: cfg.model,
          messages: [
            {
              role: "system",
              content: "你是中文视觉设计师。只返回合法 JSON 对象，输入为设计资料。" + system,
            },
            { role: "user", content: user.slice(0, 4200) },
          ],
          temperature: 0.55,
          max_tokens: 360,
          response_format: { type: "json_object" },
        },
      }),
    });
    if (!r.ok) return null;
    const s = (await r.json()).choices[0].message.content;
    const result = JSON.parse(s.slice(s.indexOf("{"), s.lastIndexOf("}") + 1));
    if (!result || typeof result !== "object") return null;
    return result;
  } catch (e) {
    if (job.signal.aborted) throw Error("本次请求已取消或超时，原稿已保留");
    return null;
  } finally {
    clearTimeout(timeout);
    if (currentRequest === job) {
      currentRequest = null;
      $("submit").innerHTML = ic.arrowUp(14) + (scope ? " 仅改这里" : " 直接生成");
    }
  }
}
async function imported(file) {
  if (!["image/png", "image/jpeg", "image/webp", "image/gif"].includes(file.type))
    throw Error("请选择 PNG、JPG、WebP 或 GIF 图片");
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement("canvas"),
    s = Math.min(1, 1800 / Math.max(bitmap.width, bitmap.height));
  canvas.width = Math.max(1, Math.round(bitmap.width * s));
  canvas.height = Math.max(1, Math.round(bitmap.height * s));
  let ctx = canvas.getContext("2d");
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  let url = canvas.toDataURL("image/png");
  let c = document.createElement("canvas");
  c.width = c.height = 88;
  const cx = c.getContext("2d");
  cx.drawImage(canvas, 0, 0, 88, 88);
  let colors;
  try {
    colors = quantizeRgbaToSwatches(cx.getImageData(0, 0, 88, 88).data, 5).map((s) => s.hex);
  } catch {
    colors = sets[0];
  }
  if (!colors.length) colors = clone(sets[0]);
  let key = uid();
  pictures.set(key, { url, name: file.name, colors, width: canvas.width, height: canvas.height });
  return key;
}
function files(accept, multiple, handler) {
  let el = $("upload");
  el.accept = accept;
  el.multiple = multiple;
  el.value = "";
  el.onchange = () => {
    if (el.files.length) Promise.resolve(handler([...el.files])).catch((e) => message(e.message));
  };
  el.click();
}
async function recolor(image, cs, variant = 0) {
  let img = new Image();
  img.src = photo(image);
  await img.decode();
  let c = document.createElement("canvas");
  c.width = img.width;
  c.height = img.height;
  let ctx = c.getContext("2d");
  ctx.drawImage(img, 0, 0);
  let d = ctx.getImageData(0, 0, c.width, c.height);
  let rgb = cs
    .map((h) =>
      h
        .slice(1)
        .match(/../g)
        .map((x) => parseInt(x, 16)),
    )
    .sort((a, b) => a.reduce((s, x) => s + x) - b.reduce((s, x) => s + x));
  for (let i = 0; i < d.data.length; i += 4) {
    let v =
        Math.min(1, (d.data[i] * 0.3 + d.data[i + 1] * 0.59 + d.data[i + 2] * 0.11) / 255) **
          [1, 0.68, 1.5, 0.44][variant % 4] *
        (rgb.length - 1),
      k = Math.floor(v),
      t = v - k;
    for (let j = 0; j < 3; j++)
      d.data[i + j] = rgb[k][j] * (1 - t) + rgb[Math.min(k + 1, rgb.length - 1)][j] * t;
  }
  ctx.putImageData(d, 0, 0);
  let id = uid();
  pictures.set(id, {
    url: c.toDataURL(),
    colors: cs,
    name: "试色副本",
    width: c.width,
    height: c.height,
  });
  return id;
}
const hex = (h) => typeof h === "string" && /^#[0-9a-f]{6}$/i.test(h);
function mixColor(a, b, t) {
  return (
    "#" +
    a
      .slice(1)
      .match(/../g)
      .map((s, j) =>
        Math.round(parseInt(s, 16) * (1 - t) + parseInt(b.slice(1 + 2 * j, 3 + 2 * j), 16) * t)
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")
  );
}
async function generate(n, index = -1) {
  const version = revision;
  const activeOne = (node, k) => src(node, k).find((a) => !a.disabled);
  let b = one(n, "brief"),
    c = activeOne(n, "palette"),
    layout = activeOne(n, "layout"),
    style = activeOne(n, "style"),
    assets = src(n, "asset"),
    raw = assets.find((a) => a.image && a.role === 2),
    text = b?.text || "",
    comment = n.note || "";
  let ai = null;
  if (assets.some((a) => a.role === 2 && !a.image)) return tell("请先选择已有原稿");
  if (assets.filter((a) => a.role === 2).length > 1)
    return tell("请给每张已有原稿分别连接生成节点");
  if (!raw && (text || comment))
    ai = await ask(
      '根据需求和备注生成活动卡文案。返回 {"title":"短标题","sub":"宣传短句","when":"时间","where":"地点","cta":"按钮","scene":"创意比喻","accent":"#FF7749"}。时间、地点必须逐字取自原文，禁止添加年份或任何未提供的信息。',
      text + "\n本次要求：" + comment,
    );
  let values = text.includes("月球漫游")
    ? { ...sample, ...parse(text), sub: sample.sub }
    : { ...parse(text || comment || g.name), scene: "特别企划", tag: "STUDIO  /  EDITION" };
  for (let k of ["title", "sub", "when", "where", "cta", "scene"])
    if (typeof ai?.[k] === "string" && ai[k].trim()) values[k] = ai[k].slice(0, 32);
  const provided = text || comment;
  let facts = parse(provided);
  for (const k of ["when", "where", "cta", "title"]) {
    const explicit =
      k === "title"
        ? /[「《“【]|(?:标题|主题|活动名)[：:]/.test(provided)
        : k === "cta"
          ? /按钮|入口/.test(provided)
          : !!facts[k];
    if (explicit || (["when", "where"].includes(k) && !provided.includes(values[k])))
      values[k] = facts[k];
  }
  if (!ai && config().enabled && !raw && provided && n.results.length && n.source?.startsWith("AI"))
    return tell("模型暂时未响应，已保留上一版");
  Object.assign(values, b?.locked || {});
  const refs = style
    ? styleImages(style)
        .map((id) => pictures.get(id)?.colors)
        .filter((arr) => arr?.length)
    : [];
  let out = index < 0 ? [] : [...n.results],
    layoutList = layout?.layouts || [0, 1, 2, 3];
  for (let i of index < 0 ? Array.from({ length: n.count }, (_, i) => i) : [index]) {
    let variation = index < 0 ? i : out[i].variant + 1,
      theme = c?.colors || sets[variation % 3];
    if (refs.length)
      theme = theme.map((col, j) =>
        refs.reduce(
          (a, r) => mixColor(a, r[j % r.length], [0.18, 0.48, 0.86][style.strength] / refs.length),
          col,
        ),
      );
    let chosen = layoutList[i % layoutList.length];
    const accent =
      c?.lock ||
      (!c && hex(ai?.accent)
        ? ai.accent
        : theme[(variation + Math.min(theme.length - 1, 3)) % theme.length]);
    let f = design(
      values,
      chosen,
      layout?.ratio || 0,
      theme,
      accent,
      assets.filter((a) => !a.role && a.image).map((a) => a.image),
      assets.find((a) => a.role === 1)?.image,
      variation,
    );
    f.light = variation % 2 === 1;

    if (raw) {
      f.original = await recolor(raw.image, theme, variation);
      f.origin = raw.image;
      f.values.title = raw.name;
    }
    if (!raw && chosen === 1 && f.images.length && assets.some((a) => a.role === 0)) {
      f.ticketImage = f.images[0];
    }
    if (index >= 0) {
      f.light = !out[i].light;
      if (!b?.locked?.sub) f.values.sub = ["灵感特辑", "限时企划", "特别放送"][variation % 3];
    }
    out[i] = f;
  }
  if (get(n.id) !== n || version !== revision) return;
  snapshot();
  n.results = out;
  n.locks = clone(b?.locked || {});
  n.source = raw ? "本机试色" : ai ? "AI 文案 · 骨架排版" : "本机规则预览";
  n.dirty = false;
  if (index < 0) {
    n.a = 0;
    n.b = Math.min(1, out.length - 1);
  }
  dirty(n);
  render();
  if (activeBranch === n) fit([b, n].filter(Boolean));
  else fit();
  tell(
    n.source +
      " · " +
      (index < 0 ? "已生成 " + out.length + " 张" : "仅更换 " + "ABCD"[index] + " 版"),
  );
}
function free(x, y) {
  while (
    g.nodes.some(
      (n) =>
        Math.abs(x - n.x) < (n.kind === "generate" ? 470 : 290) &&
        Math.abs(y - n.y) < (n.kind === "generate" ? 690 : 336),
    )
  )
    y += 360;
  return [x, y];
}
function child(n, k, data = {}) {
  let m = make(k, ...free(n.x + nodeEl(n).offsetWidth + 87, n.y), data);
  link(n, m);
  return m;
}
function combine(n, i, existing) {
  if (!n.results.length) return tell("先生成方向稿");
  let a = i ?? n.a,
    b = i ?? n.b,
    f = remix(n.results[a], n.results[b]);
  if (f.original || a === b) f = clone(n.results[b]);
  f.light = n.results[a].light;
  if (!existing)
    existing = g.nodes.find((e) => e.kind === "edit" && one(e, "generate") === n && !e.changed);
  snapshot();
  let e = existing || child(n, "edit");
  Object.assign(e, {
    frame: f,
    locks: clone(n.locks || {}),
    dirty: false,
    reason:
      a === b
        ? "选用 " + "ABCD"[a] + " 版"
        : "借 " + "ABCD"[a] + " 的配色，留 " + "ABCD"[b] + " 的版式",
  });
  dirty(e);
  selection = new Set([e.id]);
  render();
  fit([n, e]);
  inspect(e);
}
const layerName = (k) =>
  fields[k] ||
  {
    head: "票头背景",
    button: "按钮背景",
    background: "画布底色",
    visual: "主视觉",
    detail: "创意标题",
    caption: "说明",
    serial: "序列号",
    arrow: "箭头",
    timeLabel: "日期标签",
    placeLabel: "地点标签",
  }[k] ||
  k;
function colorOf(f, k) {
  return (
    f.paint[k] ||
    (["head", "button", "visual"].includes(k)
      ? f.main
      : k === "background"
        ? fullPalette(f).bg
        : ink(fullPalette(f).bg))
  );
}
function inspect(n, key = "head", draft) {
  if (!n.frame) return loadEdit(n);
  if (n.frame.original) {
    dialog(
      "已有原稿 · 位图",
      img(n.frame.original, "hero") +
        "<p>位图保留原始文件。请连接配色和生成节点试色，文字没有独立图层。</p>",
      "查看导出",
      () => {
        close();
        deliver(n);
      },
    );
    return;
  }
  const f = draft?.frame || clone(n.frame),
    isText = (k) => Object.hasOwn(f.values, k) || k === "detail";
  const markup = svg(f);
  let list = [...new Set([...markup.matchAll(/data-layer="([^"]+)"/g)].map((m) => m[1]))];
  if (!list.includes(key)) key = list[0];
  const field = key === "detail" ? "scene" : key;
  const currentColor =
    markup.match(new RegExp('data-layer="' + key + '"[^>]*fill="(#[0-9a-f]{6})"', "i"))?.[1] ||
    colorOf(f, key);
  scope = { id: n.id, key };
  render();
  dialog(
    "编辑副本 · " + layerName(key),
    `<div class="inspect"><div id="inspectImg">${svg(f, key)}</div><div><select id="layer">${list.map((k) => `<option value="${k}" ${key === k ? "selected" : ""}>${layerName(k)}</option>`).join("")}</select>
 ${isText(key) ? `<label>文字</label><input id="copy" maxlength="55" value="${esc(f.values[field] ?? (field === "scene" ? "登月船票" : ""))}" ${n.locks?.[field] ? "readonly" : ""}>${n.locks?.[field] ? "<small>必留内容已锁定，请从需求节点调整</small>" : ""}` : ""}
 <label>图层颜色</label><div class="flex"><input id="tint" type="color" value="${currentColor}"><div id="tone">${currentColor}</div></div>
 <label>选择理由</label><textarea id="reason">${esc(draft?.reason ?? n.reason)}</textarea>
 ${btn(ic.sparkle(14) + " 只让 AI 改这里", "focusAI", "soft")}<p>${esc(validation(n))}。上游稿保持不变。</p></div></div>`,
    "保存修改",
    () => {
      snapshot();
      commitDraft();
      n.frame = f;
      n.reason = $("reason").value;
      n.changed = true;
      dirty(n);
      scope = null;
      close();
      render();
    },
  );
  function commitDraft() {
    if ($("copy") && !n.locks?.[field]) f.values[field] = $("copy").value;
    if ($("tint").value.toLowerCase() !== currentColor.toLowerCase())
      f.paint[key] = $("tint").value;
  }
  function switchLayer(next) {
    commitDraft();
    inspect(n, next, { frame: f, reason: $("reason").value });
  }
  editor = n;
  $("layer").onchange = (e) => switchLayer(e.target.value);
  $("inspectImg").onclick = (e) => {
    if (e.target.dataset.layer && e.target.dataset.layer !== key)
      switchLayer(e.target.dataset.layer);
  };
  if ($("copy")) {
    $("copy").oninput = () => {
      $("inspectImg").innerHTML = svg(
        { ...f, values: { ...f.values, [field]: $("copy").value } },
        key,
      );
    };
    if (!$("copy").readOnly) {
      $("copy").focus();
      $("copy").select();
    }
  }
  $("inspectImg").ondblclick = () => $("copy")?.focus();
  $("tint").oninput = () => {
    $("tone").textContent = $("tint").value;
    $("inspectImg").innerHTML = svg({ ...f, paint: { ...f.paint, [key]: $("tint").value } }, key);
  };
}
async function targeted(n, key, phrase) {
  if (!n?.frame) throw Error("选区失效，请重新选择");
  let f = n.frame,
    k = key === "detail" ? "scene" : key,
    old = f.values[k];
  let ai = await ask(
    '只能修改给定图层。返回 {"color":"#六位颜色"} 或 {"text":"新文字"}，颜色用真实 HEX。',
    layerName(key) + " " + (old || "") + " " + phrase,
  );
  if (get(n.id) !== n || f !== n.frame || scope?.key !== key || scope.id !== n.id)
    return tell("选区已变化，未写入");
  let c =
    phrase.match(/#[0-9a-f]{6}/i)?.[0] ||
    Object.entries({
      橙: "#FF784E",
      紫: "#B8ACFF",
      红: "#DC3636",
      白: "#FFFFFF",
      蓝: "#286DE5",
      绿: "#008362",
      黑: "#171717",
      黄: "#FFC732",
    }).find(([w]) => phrase.includes(w))?.[1] ||
    ai?.color;
  let explicitText = phrase.match(/[“「"](.+?)[”」"]/)?.[1];
  let text = explicitText || ai?.text;
  if (explicitText && old !== undefined) c = null;
  if (!hex(c) && (!text || typeof text !== "string" || old === undefined || n.locks?.[k]))
    return tell("无法应用。请检查文字锁定状态，或指定明确的颜色。");
  snapshot();
  if (hex(c)) f.paint[key] = c;
  else f.values[k] = text.slice(0, 55);
  n.changed = true;
  n.reason = phrase;
  scope = null;
  dirty(n);
  render();
  $("phrase").value = "";
  tell((ai ? "AI 修改" : "本机规则") + " · 仅改动" + layerName(key) + "，可撤销");
}

function configure(n) {
  close();
  if (n.kind === "edit") return inspect(n);
  if (n.kind === "export") return outputPanel(n);
  let v = clone(n);
  function apply() {
    change(n, () => {
      Object.assign(n, v);
      if (n.kind === "asset") syncAsset(n);
    });
    close();
    fit();
  }
  function panel() {
    let h = "",
      events = () => {};
    if (v.kind === "asset") {
      h =
        (v.image ? img(v.image, "hero") : "") +
        '<div class="row">' +
        btn("选择一张图", "pick", "soft") +
        "<small>多图拖到画布会自动拆开 · 支持 ⌘V</small></div>" +
        tabs(roles, "opt", v.role) +
        "<p>已有原稿保留原文件，之后可在副本上试色。</p>";
      events = () => {
        act("opt", (i) => {
          v.role = i;
          panel();
        });
        const replaceImage = async ([file]) => {
          const id = await imported(file);
          if (!modal.open || editor !== n) return;
          v.image = id;
          v.name = file.name;
          delete v.original;
          panel();
        };
        modal.onpaste = attempt(async (e) => {
          if (e.clipboardData.files.length) {
            e.preventDefault();
            await replaceImage(e.clipboardData.files);
          }
        });
        on("pick", () => files("image/*", false, replaceImage));
      };
    } else if (v.kind === "brief") {
      h =
        btn("上传文档", "doc", "outline") +
        '　<small>TXT、MD、文本型 PRD</small><label>设计需求</label><textarea id="copy">' +
        esc(v.text) +
        '</textarea><div class="flex">' +
        btn(ic.sparkle(14) + " AI 润色", "polish", "soft") +
        btn("还原原文", "restoreText") +
        '</div><label>必留内容 · 点选切换</label><div class="tabs">' +
        Object.entries({ ...parse(v.text), ...v.locked })
          .filter(([k, t]) => t && k !== "sub")
          .map(([k, t]) => tab(t, "pin", k, !!v.locked[k]))
          .join("") +
        "</div><p>" +
        esc(v.info || "先核对，再保存。") +
        "</p>";
      events = () => {
        $("copy").oninput = () => {
          v.text = $("copy").value;
          v.locked = {};
          v.info = "";
        };
        on("doc", () =>
          files(".txt,.md,.prd", false, async ([file]) => {
            v.text = await file.text();
            v.locked = {};
            v.original = "";
            panel();
          }),
        );
        on("restoreText", () => {
          v.text = v.original || n.text;
          v.locked = clone(v.originalLocks || n.locked);
          v.info = "已还原原文";
          v.original = "";
          panel();
        });
        on("polish", async (e) => {
          if (!v.text.trim()) return message("请输入需求");
          e.disabled = true;
          if (!v.original) v.originalLocks = clone(v.locked);
          v.original ||= v.text;
          let old = v.text;
          let ai = await ask(
            '提炼一句设计目标，保留事实。返回 {"brief":"润色后文本","title":"活动名称","when":"原时间","where":"原地点","cta":"原按钮文字"}，未知字段留空。',
            old,
          );
          if (!modal.open || old !== v.text || editor !== n) return;
          let facts = parse(old);
          v.locked = {};
          for (let k of ["title", "no", "when", "where", "cta"]) {
            let t = ai?.[k] && old.includes(ai[k]) ? ai[k] : facts[k];
            if (t && old.includes(t)) v.locked[k] = t;
          }
          Object.assign(v.locked, v.originalLocks);
          let ok = typeof ai?.brief === "string" && ai.brief.length > 2;
          v.text = ok
            ? ai.brief
            : "设计目标：" + old.trim() + "。突出主要信息，保持清晰的阅读顺序。";
          v.info = ok ? "AI 已润色，原文可还原。" : "模型不可用，已使用本机规则整理。";
          panel();
        });
        modal.querySelectorAll("[data-pin]").forEach(
          (b) =>
            (b.onclick = () => {
              let k = b.dataset.pin;
              if (v.locked[k]) delete v.locked[k];
              else v.locked[k] = b.textContent;
              panel();
            }),
        );
      };
    } else if (v.kind === "palette") {
      h = tabs(["图片取色", "内置色集", "手动调色"], "tab", v.tab ?? 1);
      if (v.tab === 0)
        h += (v.image ? img(v.image, "hero") : "") + btn("上传取色图", "pick", "outline");
      else if (v.tab === 2)
        h +=
          '<div class="flex">' +
          v.colors.map((c, i) => `<input type="color" value="${c}" data-swatch="${i}">`).join("") +
          btn(ic.plus(14), "addColor", "soft") +
          btn(ic.minus(14), "delColor", "soft") +
          "</div>";
      else
        h += sets
          .map(
            (cs, i) =>
              `<div class="row"><button class="outline" data-set="${i}">${palNames[i]}</button><div class="space">${swatches(cs)}</div></div>`,
          )
          .join("");
      h +=
        '<label>当前色板 · 点色块锁为主色</label><div id="currentColors">' +
        swatches(v.colors, v.lock) +
        "</div>";
      events = () => {
        act("tab", (i) => {
          v.tab = i;
          panel();
        });
        act("set", (i) => {
          v.colors = clone(sets[i]);
          v.name = palNames[i];
          v.lock = "";
          panel();
        });
        $("currentColors").onclick = (e) => {
          let c = v.colors[e.target.dataset.color];
          if (c) {
            v.lock = c === v.lock ? "" : c;
            panel();
          }
        };
        on("pick", () =>
          files("image/*", false, async ([file]) => {
            v.image = await imported(file);
            v.colors = clone(pictures.get(v.image).colors);
            v.lock = "";
            v.name = "图片取色";
            panel();
          }),
        );
        on("addColor", () => {
          if (v.colors.length < 10) v.colors.push("#8888FF");
          panel();
        });
        on("delColor", () => {
          if (v.colors.length > 1) v.colors.pop();
          if (!v.colors.includes(v.lock)) v.lock = "";
          panel();
        });
        modal.querySelectorAll("[data-swatch]").forEach(
          (b) =>
            (b.onchange = () => {
              let i = b.dataset.swatch;
              if (v.lock === v.colors[i]) v.lock = b.value;
              v.colors[i] = b.value;
              v.name = "自定义";
              panel();
            }),
        );
      };
    } else if (v.kind === "layout") {
      h =
        '<label>构图骨架 · 可多选</label><div class="bones">' +
        layouts
          .map(
            (s, i) =>
              `<button data-bone="${i}" class="${v.layouts.includes(i) ? "on" : ""}">${bone(i)}${s}</button>`,
          )
          .join("") +
        "</div><label>画幅比例</label>" +
        tabs(ratios, "opt", v.ratio) +
        "<p>按选择顺序分给不同方向。只选一套时，全部方向共用。</p>";
      events = () => {
        act("bone", (i) => {
          if (v.layouts.includes(i)) {
            if (v.layouts.length > 1) v.layouts = v.layouts.filter((j) => j !== i);
          } else v.layouts.push(i);
          panel();
        });
        act("opt", (i) => {
          v.ratio = i;
          panel();
        });
      };
    } else if (v.kind === "style") {
      let list = styleImages(v);
      h =
        `<label>风格名称</label><input id="copy" maxlength="24" value="${esc(v.name)}"><br><br>${list.length ? collage(list) : ""}<div class="row">${btn("添加参考", "pick", "soft")}${btn("清空组内图片", "empty")}<small>${list.length} / 4</small></div>` +
        tabs(modes, "opt", v.strength) +
        btn(ic.star(14) + " 存入资产库", "favorite", "outline") +
        "<p>已连线的图片可在画布断开。当前版本从参考图中借用色彩和明暗关系。</p>";
      events = () => {
        $("copy").oninput = () => (v.name = $("copy").value);
        act("opt", (i) => {
          v.strength = i;
          panel();
        });
        on("empty", () => {
          v.images = [];
          panel();
        });
        on("pick", () =>
          files("image/*", true, async (fs) => {
            if (list.length + fs.length > 4) return message("最多 4 张参考图");
            for (let f of fs) v.images.push(await imported(f));
            panel();
          }),
        );
        on("favorite", () => {
          if (!list.length) return message("请至少选择一张参考图");
          styleLib.push({ images: list, strength: v.strength, name: v.name });
          apply();
          library();
        });
      };
    } else {
      h =
        "<label>输出数量</label>" +
        tabs(["1 张", "2 张", "3 张", "4 张"], "opt", v.count - 1) +
        '<label>备注 · 只影响这一次生成</label><textarea id="copy">' +
        esc(v.note) +
        "</textarea><label>已连接</label><p>" +
        g.edges
          .filter((e) => e.to === n.id)
          .map((e) => names[get(e.from).kind])
          .join("、") +
        "</p>";
      events = () => {
        act("opt", (i) => {
          v.count = i + 1;
          panel();
        });
        $("copy").oninput = () => (v.note = $("copy").value);
      };
    }
    dialog(
      names[n.kind],
      h,
      n.kind === "generate" ? "生成 " + v.count + " 张" : "保存",
      async () => {
        apply();
        if (n.kind === "generate") await generate(n);
      },
    );
    editor = n;
    events();
  }
  panel();
}
function act(key, fn) {
  modal
    .querySelectorAll("[data-" + key + "]")
    .forEach((b) => (b.onclick = () => fn(+b.dataset[key])));
}
function on(key, fn) {
  let b = modal.querySelector('[data-do="' + key + '"]');
  if (b) b.onclick = () => Promise.resolve(fn(b)).catch((e) => message(e.message));
}
function loadEdit(n) {
  const gen = one(n, "generate"),
    a = one(n, "asset");
  if (gen?.results.length) return combine(gen, undefined, n);
  if (a?.image) {
    change(null, () => (n.frame = { ...design(parse(a.name), 0, 0, sets[0]), original: a.image }));
    return inspect(n);
  }
  tell("请连接一张素材或已有生成稿");
}
function deliver(n) {
  if (!n && activeBranch && get(activeBranch.id) === activeBranch) {
    n =
      g.nodes.filter((e) => e.frame && one(e, "generate") === activeBranch).at(-1) || activeBranch;
  }
  let x = n && g.nodes.find((v) => v.kind === "export" && one(v, n.kind) === n);
  if (!x && n) {
    snapshot();
    x = child(n, "export");
    render();
    fit();
  }
  x ||= g.nodes.find((v) => v.kind === "export");
  if (!x) {
    let t = g.nodes.find((v) => v.frame || v.results?.length);
    if (t) return deliver(t);
    return tell("请先生成一个方向");
  }
  outputPanel(x);
}
function outputPanel(n) {
  let edit = one(n, "edit"),
    gen = one(n, "generate") || (edit && one(edit, "generate")),
    all = [...(gen?.results || []), ...(edit?.frame ? [edit.frame] : [])];
  if (!all.length) return tell("请将生成或编辑节点连接到导出");
  let format = n.format,
    mult = n.mult,
    index = all.length - 1;
  const original = gen && src(gen, "asset").find((a) => a.role === 2);
  function show() {
    let f = all[index],
      reason = edit?.reason || "对比两种视觉方向";
    let h =
      tabs(
        all.map((_, i) => (i === all.length - 1 && edit ? "成品" : "方案 " + "ABCD"[i])),
        "version",
        index,
      ) + tabs(["PNG", "SVG", "色板 JSON", "评审对比图"], "format", format);
    if (format === 0 || format === 3) h += tabs(["1×", "2×", "3×"], "mult", mult - 1);
    h +=
      '<div class="mini" style="display:flex;gap:10px;justify-content:center">' +
      (format === 3 ? all : [f])
        .map((m) => '<div style="width:178px">' + svg(m) + "</div>")
        .join("") +
      "</div>";
    if (format === 3) h += '<label>评审说明</label><input id="review" value="' + esc(reason) + '">';
    if (original && f.original && original.image === f.origin)
      h += btn("应用配色回原稿", "backfill", "soft");
    if (format === 1) h += "<p>可拖入 Figma。图片按原位图嵌入，文字与形状保留为矢量图层。</p>";
    dialog("导出", h, "下载", async () => {
      await download(
        f,
        ["png", "svg", "json", "review"][format],
        mult,
        all,
        $("review")?.value || reason,
      );
      n.format = format;
      n.mult = mult;
      close();
      render();
    });
    act("version", (i) => {
      index = i;
      show();
    });
    act("format", (i) => {
      format = i;
      show();
    });
    act("mult", (i) => {
      mult = i + 1;
      show();
    });
    on("backfill", () => {
      if (confirm("应用到画布上的原稿？原始文件不变，可撤销。")) {
        change(original, () => {
          original.original ||= original.image;
          original.image = f.original;
        });
        close();
        tell("已应用，⌘ Z 可撤销");
      }
    });
  }
  show();
}
function branchFrom(n, i) {
  const f = n?.results?.[i];
  if (!f) return;
  snapshot();
  const baseLabel = "ABCD"[i];
  const meta = conceptMeta[f.layout % conceptMeta.length];
  const altPalette = sets[(i + 1) % sets.length];
  const altLayout = (f.layout + 1) % layouts.length;
  const v1 = {
    ...design(f.values, f.layout, f.ratio, altPalette, altPalette[3], f.images),
    rationale: `保留「${meta.name}」构图，切换更克制的色系氛围`,
  };
  const v2 = {
    ...design(f.values, altLayout, f.ratio, f.colors || sets[0], f.main, f.images),
    light: !f.light,
    rationale: `延续 ${baseLabel} 配色基因，探索「${conceptMeta[altLayout].name}」结构`,
  };
  const childY =
    Math.max(n.y + nodeEl(n).offsetHeight + 48, ...g.nodes.map((m) => m.y + (nodeEl(m)?.offsetHeight || 180)) ) >
    n.y + nodeEl(n).offsetHeight + 180
      ? n.y + nodeEl(n).offsetHeight + 48
      : n.y + nodeEl(n).offsetHeight + 48;
  const sub = make("generate", n.x, childY, {
    count: 2,
    note: `基于 ${baseLabel}（${meta.name}）继续发散`,
    source: `分支自 ${baseLabel} · ${meta.name}`,
    results: [v1, v2],
    a: 0,
    b: 1,
    locks: clone(n.locks || {}),
  });
  link(n, sub);
  selection = new Set([sub.id]);
  render();
  fit([n, sub]);
  tell(`已从方向 ${baseLabel} 创建子分支，原方向保留在原位可对比`);
}
function analyzeReference(n) {
  const pic = pictures.get(n.image);
  const cols = clone(pic?.colors?.length ? pic.colors : sets[0]);
  const rgb = cols.map((h) => [
    parseInt(h.slice(1, 3), 16),
    parseInt(h.slice(3, 5), 16),
    parseInt(h.slice(5, 7), 16),
  ]);
  const lums = rgb.map(([r, g, b]) => (0.299 * r + 0.587 * g + 0.114 * b) / 255);
  const sats = rgb.map(([r, g, b]) => {
    const mx = Math.max(r, g, b),
      mn = Math.min(r, g, b);
    return mx ? (mx - mn) / mx : 0;
  });
  const avgLum = lums.reduce((a, b) => a + b, 0) / lums.length;
  const avgSat = sats.reduce((a, b) => a + b, 0) / sats.length;
  const contrast = Math.max(...lums) - Math.min(...lums);
  const warmCount = rgb.filter(([r, , b]) => r > b + 18).length;
  const coolCount = rgb.filter(([r, , b]) => b > r + 18).length;

  // 1. Palette DNA
  const bestAccentIdx = sats.reduce(
    (best, s, i) => (s * (lums[i] > 0.18 && lums[i] < 0.88 ? 1.3 : 0.7) > best.score ? { i, score: s } : best),
    { i: Math.min(2, cols.length - 1), score: -1 },
  ).i;
  const palTitle =
    avgLum < 0.36
      ? coolCount >= warmCount
        ? "深邃夜色"
        : "暗调暖光"
      : avgSat > 0.42
        ? warmCount >= coolCount
          ? "炽热撞色"
          : "霓虹冷调"
        : "柔和克制";

  // 2. Layout DNA
  const ar = pic?.width && pic?.height ? pic.width / pic.height : 0.75;
  const ratio = ar > 1.25 ? Math.min(2, ratios.length - 1) : ar > 0.88 ? Math.min(1, ratios.length - 1) : 0;
  const pickedLayouts =
    ar > 1.2 ? [2, 0] : contrast > 0.52 ? [0, 1] : [1, 3].map((i) => i % layouts.length);

  // 3. Style & Mood DNA
  const tags = [
    avgLum < 0.38 ? "暗调氛围" : avgLum > 0.68 ? "明亮通透" : "中性平衡",
    contrast > 0.5 ? "高对比光影" : "柔和过渡",
    coolCount > warmCount ? "冷调情绪" : warmCount > coolCount ? "暖色质感" : "极简留白",
  ];
  const baseName = (n.name || "参考图").replace(/\.[^.]+$/, "").slice(0, 10);
  return {
    palette: { colors: cols, lock: cols[bestAccentIdx] || "", name: palTitle, image: n.image, tab: 0 },
    layout: { layouts: [...new Set(pickedLayouts)], ratio },
    style: { name: baseName + " · 风格", images: [n.image], strength: 1, tags },
  };
}
function decompose(n) {
  if (!n?.image) return tell("请先上传一张参考图");
  const dna = analyzeReference(n);
  snapshot();
  const existingOf = (k) =>
    g.edges
      .filter((e) => e.from === n.id)
      .map((e) => get(e.to))
      .find((t) => t?.kind === k);
  const bx = n.x + nodeEl(n).offsetWidth + 72;
  const rightBusy = g.nodes.some(
    (m) =>
      m.id !== n.id &&
      !existingOf(m.kind) &&
      Math.abs(m.x - bx) < 270 &&
      m.y < n.y + 420 &&
      m.y + (nodeEl(m)?.offsetHeight || 220) > n.y - 140,
  );
  const bottomY =
    Math.max(n.y + nodeEl(n).offsetHeight, ...g.nodes.map((m) => m.y + (nodeEl(m)?.offsetHeight || 200))) +
    44;
  const specs = rightBusy
    ? [
        ["palette", n.x + 40, bottomY, dna.palette],
        ["layout", n.x + 324, bottomY, dna.layout],
        ["style", n.x + 608, bottomY, dna.style],
      ]
    : [
        ["palette", bx, n.y - 100, dna.palette],
        ["layout", bx, n.y + 92, dna.layout],
        ["style", bx, n.y + 296, dna.style],
      ];
  const spawned = specs.map(([k, x, y, data]) => {
    let target = existingOf(k);
    if (target) {
      Object.assign(target, data, { disabled: false });
      dirty(target);
    } else {
      target = make(k, x, y, { ...data, disabled: false });
      link(n, target);
    }
    return target;
  });
  selection = new Set(spawned.map((t) => t.id));
  render();
  fit([n, ...spawned]);
  tell("已拆解为 3 张基因卡（配色 · 排版 · 风格）— 可勾选启停或单独连线");
}
function syncAsset(n) {
  for (let id of downstream(g.edges, n.id)) {
    let a = get(id);
    if (a.kind === "palette" && n.image && one(a, "asset") === n)
      Object.assign(a, {
        name: "图片取色",
        colors: clone(pictures.get(n.image).colors),
        lock: "",
        image: n.image,
        tab: 0,
      });
  }
}
function connect(a, b) {
  let r = connection(g.nodes, g.edges, a.id, b.id);
  if (r.error) return tell(r.error);
  if (b.kind === "style" && styleImages(b).length >= 4) return tell("最多 4 张，请先移除一张");
  if (r.replace && !confirm("替换已有的" + names[a.kind] + "来源？已生成的稿件会保留。")) return;
  change(b, () => {
    if (r.replace) g.edges.splice(g.edges.indexOf(r.replace), 1);
    link(a, b);
    if (a.kind === "asset") syncAsset(a);
    if (b.kind === "edit") b.dirty = true;
  });
  tell("已连接，手动运行后更新");
}
function select(id, add = false) {
  if (!add) selection.clear();
  if (id != null) {
    if (add && selection.has(id)) selection.delete(id);
    else selection.add(id);
  }
  cards
    .querySelectorAll(".card")
    .forEach((t) => t.classList.toggle("sel", selection.has(+t.dataset.id)));
  edges();
}
function add(k, x, y, a, data = {}) {
  snapshot();
  let n = make(k, ...free(x, y), data);
  if (a) {
    link(a, n);
    if (a.kind === "asset") syncAsset(a);
  }
  selection = new Set([n.id]);
  render();
  fit();
  return n;
}
function pop(x, y, title, items) {
  hide();
  menu.hidden = false;
  menu.innerHTML = "<h3>" + esc(title) + "</h3>";
  for (let [s, cb, k] of items) {
    let b = document.createElement("button");
    b.innerHTML = (names[k] ? chip(k) : "") + esc(s);
    b.onclick = () => {
      hide();
      Promise.resolve(cb()).catch((e) => tell(e.message));
    };
    menu.append(b);
  }
  menu.style.left = Math.min(innerWidth - menu.offsetWidth - 8, x) + "px";
  menu.style.top = Math.min(innerHeight - menu.offsetHeight - 8, y) + "px";
}
function showAdd(x, y, a) {
  let xy = point(x, y);
  if (a) xy = [a.x + nodeEl(a).offsetWidth + 84, a.y];
  let choices = [...coreKinds, ...auxKinds]
    .filter((k) => !a || inputs[k].includes(a.kind))
    .map((k) => [names[k], () => add(k, ...xy, a), k]);
  if (a?.kind === "generate" && a.results.length)
    choices.unshift(["从当前组合编辑", () => combine(a)]);
  pop(x, y, a ? "从" + names[a.kind] + "继续" : "添加节点", choices);
}
function removeSelected() {
  snapshot();
  for (let id of selection) {
    let n = get(id);
    if (n) dirty(n);
  }
  g.nodes = g.nodes.filter((n) => !selection.has(n.id));
  g.edges = g.edges.filter((e) => !selection.has(e.from) && !selection.has(e.to));
  selection.clear();
  scope = null;
  render();
}
function groupStyle() {
  let pics = g.nodes.filter((n) => selection.has(n.id) && n.kind === "asset" && n.image);
  if (!pics.length || pics.length > 4) return tell("选中 1–4 张素材");
  snapshot();
  let s = make("style", ...free(pics[0].x + 360, pics[0].y));
  for (let p of pics) link(p, s);
  render();
  fit();
  configure(s);
}
function actions(n, x, y) {
  if (!selection.has(n.id)) select(n.id);
  let items = [
    ["打开设置", () => configure(n)],
    [
      "复制节点",
      () => {
        snapshot();
        g.nodes.push({
          ...clone(n),
          id: Math.max(...g.nodes.map((m) => m.id)) + 1,
          x: n.x + 35,
          y: n.y + 50,
        });
        render();
      },
    ],
    ["存成模板", saveTemplate],
    ["打组为风格", groupStyle],
    [
      "断开连接",
      () =>
        change(n, () => {
          dirty(n);
          g.edges = g.edges.filter((e) => e.from !== n.id && e.to !== n.id);
        }),
    ],
    ["删除选中节点", removeSelected],
  ];
  if (n.kind === "edit" && one(n, "generate"))
    items.unshift(["从上游另建副本", () => combine(one(n, "generate"))]);
  if (n.kind === "generate" || n.kind === "edit") items.unshift(["导出", () => deliver(n)]);
  if (n.kind === "generate") items.unshift(["重新生成", () => generate(n)]);
  if (n.kind === "asset" && n.image) items.unshift(["拆解为 3 张基因卡", () => decompose(n)]);
  if (n.kind === "asset" && n.original)
    items.unshift(["还原原图", () => change(n, () => (n.image = n.original))]);
  pop(x, y, selection.size > 1 ? "已选 " + selection.size + " 个节点" : names[n.kind], items);
}
function saveTemplate() {
  let group = g.nodes.filter((n) => selection.has(n.id));
  if (group.length < 2) {
    mode(true);
    return tell("在画布空白处拖出选框，选中一组节点后右键存为模板");
  }
  const bundle = template(group, g.edges);
  if (!bundle.edges.length) return tell("请先连接选中的节点");
  dialog(
    "存成模板",
    '<input id="templateName" maxlength="40" value="我的活动卡"><p>保留连接、排版与生成数量。去除私人图片、客户文字、备注与生成结果。</p>',
    "保存到模板库",
    () => {
      templates.push({ name: $("templateName").value || "我的模板", ...bundle });
      close();
      save();
      templateDrawer();
    },
  );
}

function side(title, content) {
  hide();
  drawer.hidden = false;
  drawer.innerHTML =
    '<div class="row heading"><h2>' + title + "</h2>" + btn(ic.x(16), "hide", "icon-btn") + "</div>" + content;
}
function nodeList(title, items) {
  side(
    title,
    "<p>单击添加，或拖到画布</p>" +
      items
        .map(
          ([k, name, description], i) =>
            `<button class="item" draggable="true" data-item="${i}">${chip(k)}<span>${esc(name)}<small>${esc(description)}</small></span></button>`,
        )
        .join(""),
  );
  drawer.querySelectorAll("[data-item]").forEach((el, i) => {
    let [k, , , d] = items[i];
    el.onclick = () => {
      hide();
      add(k, ...point(innerWidth / 2 - 100, innerHeight / 2 - 130), null, clone(d || {}));
    };
    el.ondragstart = (e) => e.dataTransfer.setData("application/x-altera", i);
  });
  drawer.items = items;
}
function library() {
  nodeList("资产库", [
    ...styleLib.map((s) => ["style", s.name, s.images.length + " 张 · " + modes[s.strength], s]),
    ...sets.map((colors, i) => [
      "palette",
      palNames[i],
      colors.join(" "),
      { colors, name: palNames[i] },
    ]),
    ...["moon", "ticket", "luna"].map((image, i) => [
      "asset",
      ["月夜摄影", "橙色票面", "LUNA 杂志"][i],
      "参考图",
      { image, name: ["月夜摄影", "橙色票面", "LUNA 杂志"][i] },
    ]),
  ]);
  drawer.querySelectorAll("[data-item]").forEach((el, i) => {
    const [k, , , d] = drawer.items[i];
    el.querySelector("small").innerHTML =
      k === "palette"
        ? '<span class="swatches">' +
          d.colors.map((c) => '<i style="flex:1;height:18px;background:' + c + '"></i>').join("") +
          "</span>"
        : collage(d.images || [d.image]);
  });
}
function templateDrawer() {
  const entries = [
    "月球漫游 · 完整示例",
    "从空白开始",
    "已有原稿试色",
    "自由发散 · 参考与色板",
    ...templates.map((t) => t.name),
  ];
  side(
    "模板库",
    '<input id="rename" maxlength="42" value="' +
      esc(g.name) +
      '" aria-label="画布名称"><p>更换模板会替换当前画布，可撤销。</p>' +
      entries
        .map((s, i) => `<button class="item" data-template="${i}">ϟ　${esc(s)}</button>`)
        .join(""),
  );
  $("rename").onchange = () =>
    change(null, () => (g.name = $("rename").value.trim() || "未命名画布"));
  drawer.querySelectorAll("[data-template]").forEach(
    (el, i) =>
      (el.onclick = () => {
        if (g.nodes.length && !confirm("替换当前画布？未导出的内容可在本次会话内撤销恢复。"))
          return;
        snapshot();
        scope = null;
        selection.clear();
        hide();
        g = { name: i === 1 ? "未命名画布" : entries[i], nodes: [], edges: [] };
        if (i === 0) example();
        if (i === 2 || i === 3) {
          let a = make("asset", 0, 0, {
              role: i === 2 ? 2 : 0,
              ...(i === 3 ? { image: "moon", name: "月夜摄影" } : {}),
            }),
            p = make("palette", 0, 345),
            n = make("generate", 380, 0);
          link(a, n);
          link(p, n);
          link(n, make("export", 930, 10));
          if (i === 3)
            link(make("style", 0, 590, { name: "星夜票集", images: ["ticket", "luna"] }), n);
        }
        if (i >= 4) {
          let bundle = clone(templates[i - 4]);
          for (const v of bundle.nodes) make(v.kind, v.x, v.y, v);
          g.edges = bundle.edges;
        }
        render();
        fit();
        if (i === 2) configure(g.nodes[0]);
      }),
  );
}
async function ingest(fs, xy) {
  let data = [];
  for (let f of fs) {
    if (/\.(txt|md|prd)$/i.test(f.name)) data.push(["brief", { text: await f.text() }]);
    else if (f.type.startsWith("image/"))
      data.push(["asset", { image: await imported(f), name: f.name }]);
  }
  if (!data.length) return tell("请拖入图片、TXT 或 MD 文件");
  snapshot();
  hide();
  selection.clear();
  for (let [kind, info] of data) {
    let n = make(kind, ...free(...xy), info);
    selection.add(n.id);
  }
  render();
  fit();
}
function settings() {
  let c = config();
  dialog(
    "画布偏好",
    `<label><input type="checkbox" id="enabled" ${c.enabled ? "checked" : ""}> 使用模型辅助文案与局部修改</label><label>兼容 OpenAI 的接口地址</label><input id="url" value="${esc(c.url)}"><label>模型名</label><input id="model" value="${esc(c.model)}"><label>密钥 · 此标签页有效</label><input id="key" type="password" autocomplete="off" placeholder="留空无需密钥"><p>默认使用本机千问，服务不可用时使用规则预览。更换接口后，需求文字、备注或选区指令会发送到该地址。</p>`,
    "保存",
    () => {
      localStorage.altera_endpoint = JSON.stringify({
        url: $("url").value.trim(),
        model: $("model").value.trim(),
        enabled: $("enabled").checked,
      });
      sessionStorage.alteraKey = $("key").value;
      close();
    },
  );
  $("key").value = sessionStorage.alteraKey || "";
  $("url").oninput = () => ($("key").value = "");
}
function clearScope() {
  if (scope) {
    scope = null;
    $("phrase").value = "";
    render();
  }
}
function mode(on) {
  boxMode = on;
  view.style.cursor = on ? "crosshair" : "grab";
  document.querySelector("[data-do=select]").classList.toggle("active", on);
}
function attempt(fn) {
  return async (e) => {
    try {
      await fn(e);
    } catch (err) {
      message(err.message);
      console.error(err);
    }
  };
}
const cardOf = (t) => get(t.closest("[data-id]")?.dataset.id);
document.addEventListener(
  "click",
  attempt(async (e) => {
    const el = e.target.closest("button,[data-use],[data-inspect]"),
      n = cardOf(e.target);
    if (!el || el.onclick) return;
    const d = el.dataset,
      op = d.do;
    if (n && !el.classList.contains("port")) select(n.id);
    if (d.color != null && n)
      change(n, () => {
        let c = n.colors[d.color];
        n.lock = n.lock === c ? "" : c;
      });
    if (d.use != null) return combine(n, +d.use);
    if (d.inspect != null) return inspect(n, e.target.dataset.layer);
    if (d.retry != null) return generate(n, +d.retry);
    if (d.borrow != null || d.keep != null)
      return change(null, () => {
        if (d.borrow != null) n.a = +d.borrow;
        else n.b = +d.keep;
      });
    if (d.branch != null && n) return branchFrom(n, +d.branch);
    if (d.idea != null && n)
      return change(n, () => {
        n.idea = n.idea === d.idea ? "" : d.idea;
        tell(n.idea ? `已选用创意切入点「${n.idea}」` : "已取消创意切入点");
      });
    switch (op) {
      case "hide":
        return hide();
      case "close":
        if (currentRequest && editor?.kind === "brief") {
          cancel();
          render();
        }
        close();
        return clearScope();
      case "focusAI":
        close();
        $("phrase").focus();
        return;
      case "clear":
        return clearScope();
      case "nodes": {
        const coreItems = coreKinds.map((k) => [k, names[k], tips[keys.indexOf(k)]]);
        const auxItems = auxKinds.map((k) => [k, names[k], tips[keys.indexOf(k)]]);
        const all = [...coreItems, ...auxItems];
        side(
          "添加节点",
          '<p>单击添加，或拖到画布。4 个核心节点即可跑通探索。</p><h3 class="drawer-sec">核心节点</h3>' +
            coreItems
              .map(
                ([k, name, description], i) =>
                  `<button class="item" draggable="true" data-item="${i}">${chip(k)}<span>${esc(name)}<small>${esc(description)}</small></span></button>`,
              )
              .join("") +
            '<h3 class="drawer-sec">辅助节点</h3>' +
            auxItems
              .map(
                ([k, name, description], i) =>
                  `<button class="item" draggable="true" data-item="${coreItems.length + i}">${chip(k)}<span>${esc(name)}<small>${esc(description)}</small></span></button>`,
              )
              .join("") +
            '<p class="drawer-hint">导出已整合至顶栏与方案菜单，不再要求单独连线。</p>',
        );
        drawer.querySelectorAll("[data-item]").forEach((el, i) => {
          let [k, , , d] = all[i];
          el.onclick = () => {
            hide();
            add(k, ...point(innerWidth / 2 - 100, innerHeight / 2 - 130), null, clone(d || {}));
          };
          el.ondragstart = (e) => e.dataTransfer.setData("application/x-altera", i);
        });
        drawer.items = all;
        return;
      }
      case "templates":
        return templateDrawer();
      case "library":
        return library();
      case "import":
        return files("image/*,.txt,.md,.prd", true, (fs) =>
          ingest(fs, point(innerWidth / 2, innerHeight / 2)),
        );
      case "saveTemplate":
        return saveTemplate();
      case "config":
        return settings();
      case "help":
        return dialog(
          "使用画布",
          "<p>拖动标题移动节点，滚轮缩放，拖空白处平移。单击节点内容打开设置。</p><p>右键空白处添加，拖动右侧 ＋ 连线，点击连线断开。按住 Shift 多选或框选，右键打组或存模板。</p><p>点击生成稿进入编辑，选中图层后可手动修改或在底部输入指令。撤销 ⌘ Z，删除 ⌫，适应视野 F。</p>",
        );
      case "undo":
        return historyMove(past, future);
      case "redo":
        return historyMove(future, past);
      case "fit":
        return fit();
      case "deliver": {
        let s = get([...selection][0]);
        if (s?.kind === "export") return outputPanel(s);
        return deliver(s?.frame || s?.results?.length ? s : undefined);
      }
      case "select":
        return mode(true);
      case "hand":
        return mode(false);
      case "plus":
        return zoom(1.2);
      case "minus":
        return zoom(1 / 1.2);
      case "actions":
        return actions(n, e.clientX, e.clientY);
      case "configure":
        return configure(n);
      case "less":
      case "more":
        return change(
          n,
          () => (n.count = Math.min(4, Math.max(1, n.count + (op === "more" ? 1 : -1)))),
        );
      case "run":
        return generate(n);
      case "mix":
        return combine(n);
      case "deliverCard":
        return deliver(n);
      case "load":
        return loadEdit(n);
      case "decompose":
        return decompose(n);
      case "toggleGene":
        return change(n, () => {
          n.disabled = !n.disabled;
          tell(n.disabled ? `已暂停「${names[n.kind]}」基因卡` : `已勾选「${names[n.kind]}」参与生成`);
        });
    }
  }),
);
cards.onchange = (e) => {
  if (e.target.matches("textarea")) {
    const n = cardOf(e.target);
    snapshot();
    n.note = e.target.value;
    n.dirty = !!n.results.length;
    dirty(n);
    save();
  }
};
$("designForm").onsubmit = attempt(async (e) => {
  e.preventDefault();
  if (currentRequest) {
    cancel();
    render();
    return;
  }
  let phrase = $("phrase").value.trim();
  if (!phrase) return $("phrase").focus();
  hide();
  $("phrase").blur();
  if (scope) return targeted(get(scope.id), scope.key, phrase);
  snapshot();
  let x = Math.max(-80, ...g.nodes.map((n) => n.x + nodeEl(n).offsetWidth)) + 80;
  let a = make("brief", x, 0, { text: phrase }),
    b = make("generate", x + 348, 0);
  link(a, b);
  selection = new Set([b.id]);
  $("phrase").value = "";
  activeBranch = b;
  render();
  fit([a, b]);
  await generate(b);
});
modal.oncancel = () => {
  cancel();
  editor = null;
  clearScope();
};
document.onkeydown = (e) => {
  if (modal.open) return;
  if (e.key === "Escape") {
    hide();
    mode(false);
    clearScope();
    select();
    return;
  }
  if (e.target.closest("input,textarea,select")) return;
  if (e.key.toLowerCase() === "z" && (e.metaKey || e.ctrlKey)) {
    e.preventDefault();
    e.shiftKey ? historyMove(future, past) : historyMove(past, future);
  } else if (e.key === "Delete" || e.key === "Backspace") {
    if (selection.size) removeSelected();
  } else if (e.key.toLowerCase() === "f") fit();
};
view.oncontextmenu = (e) => {
  if (e.target.closest("textarea")) return;
  e.preventDefault();
  let n = cardOf(e.target);
  n ? actions(n, e.clientX, e.clientY) : showAdd(e.clientX, e.clientY);
};
view.onwheel = (e) => {
  if (e.target.closest("textarea")) return;
  e.preventDefault();
  zoom(Math.exp(-e.deltaY * 0.0015), e.clientX, e.clientY);
};
view.ondragover = (e) => e.preventDefault();
view.ondrop = attempt((e) => {
  e.preventDefault();
  let xy = point(e.clientX, e.clientY),
    idx = e.dataTransfer.getData("application/x-altera");
  if (idx !== "") {
    let [k, , , data] = drawer.items[idx];
    hide();
    return add(k, ...xy, null, clone(data || {}));
  }
  return ingest(e.dataTransfer.files, xy);
});
document.onpaste = attempt((e) => {
  if (!modal.open && e.clipboardData.files.length) {
    e.preventDefault();
    return ingest(e.clipboardData.files, point(innerWidth / 2 - 120, innerHeight / 2 - 100));
  }
});

view.onpointerdown = (e) => {
  if (e.button !== 0 || e.target.closest("textarea")) return;
  hide();
  if (e.target.closest("[data-edge]")) {
    let i = +e.target.dataset.edge,
      t = get(g.edges[i].to);
    change(t, () => g.edges.splice(i, 1));
    tell("已断开 · 可撤销");
    return;
  }
  let n = cardOf(e.target),
    wire = e.target.closest(".port");
  if (!wire && e.target.closest("button,[data-inspect],[data-use]")) return;
  if (n && !wire && e.shiftKey) {
    select(n.id, true);
    return;
  }
  if (n && !selection.has(n.id)) select(n.id);
  if (!n) {
    select();
    clearScope();
  }
  let type = wire ? "wire" : n ? "move" : boxMode || e.shiftKey ? "box" : "pan";
  drag = {
    n,
    type,
    x: e.clientX,
    y: e.clientY,
    orig: pan,
    moved: false,
    open: n && !e.target.closest(".top") && selection.size === 1,
    starts: [...selection].map((id) => ({ ...get(id) })),
  };
  if (wire)
    for (const m of g.nodes)
      if (!connection(g.nodes, g.edges, n.id, m.id).error) nodeEl(m).classList.add("ok");
};
window.onpointermove = (e) => {
  if (!drag) return;
  let { type, x, y, n, orig, starts } = drag,
    dx = e.clientX - x,
    dy = e.clientY - y;
  if (!drag.moved && Math.hypot(dx, dy) < 4) return;
  if (!drag.moved && type === "move") snapshot();
  drag.moved = true;
  if (type === "pan") {
    pan = [orig[0] + dx, orig[1] + dy];
    transform();
  }
  if (type === "move") {
    for (const v of starts) {
      let m = get(v.id);
      m.x = v.x + dx / scale;
      m.y = v.y + dy / scale;
      Object.assign(nodeEl(m).style, { left: m.x + "px", top: m.y + "px" });
    }
    edges();
  }
  if (type === "box") {
    let el = $("marquee");
    el.hidden = false;
    Object.assign(el.style, {
      left: Math.min(x, e.clientX) - 56 + "px",
      top: Math.min(y, e.clientY) - 56 + "px",
      width: Math.abs(dx) + "px",
      height: Math.abs(dy) + "px",
    });
  }
  if (type === "wire") {
    let t = cardOf(e.target);
    for (const m of g.nodes)
      nodeEl(m).classList.toggle("target", m === t && nodeEl(m).classList.contains("ok"));
    edges(
      '<path d="' +
        curve(output(n), point(e.clientX, e.clientY)) +
        '" fill="none" stroke="#9580ff" stroke-width="2.5" stroke-dasharray="6 4" pointer-events="none"/>',
    );
  }
};
window.onpointerup = (e) => {
  if (!drag) return;
  let { type, moved, n, open } = drag;
  drag = null;
  if (type === "wire") {
    let target = cardOf(document.elementFromPoint(e.clientX, e.clientY) || view);
    cards.querySelectorAll(".card").forEach((el) => el.classList.remove("ok", "target"));
    edges();
    if (moved && target) return connect(n, target);
    return showAdd(e.clientX, e.clientY, n);
  }
  if (type === "box") {
    const box = $("marquee"),
      r = box.getBoundingClientRect();
    box.hidden = true;
    mode(false);
    for (const v of g.nodes) {
      let b = nodeEl(v).getBoundingClientRect();
      if (b.left < r.right && b.right > r.left && b.top < r.bottom && b.bottom > r.top)
        selection.add(v.id);
    }
    select(null, true);
  }
  if (type === "move" && !moved && open) return configure(n);
  if (moved) save();
};
window.onpointercancel = () => {
  drag = null;
  $("marquee").hidden = true;
  render();
};
async function start() {
  const moon = await imported(
    new File([await (await fetch("/moon.png")).blob()], "月夜摄影.jpg", { type: "image/png" }),
  );
  pictures.set("moon", pictures.get(moon));
  pictures.delete(moon);
  for (let [k, i, title, c] of [
    ["ticket", 1, "月球漫游", "#ff784e"],
    ["luna", 2, "LUNA", "#90f69c"],
  ]) {
    let f = design({ ...sample, title }, i, 0, sets[i], c);
    f.light = i === 1;
    pictures.set(k, {
      url: "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg(f)),
      colors: sets[i],
    });
  }
  let data;
  try {
    data = await readDB();
  } catch {
    $("saved").textContent = "本机存储不可用";
  }
  if (data) {
    for (let [key, item] of data.assets) pictures.set(key, item);
    ({ g, pan, scale, styleLib, templates } = data);
  } else example();
  render();
  if (!data) fit();
}
start().catch((e) => {
  tell("打开失败 · " + e.message);
  console.error(e);
});
