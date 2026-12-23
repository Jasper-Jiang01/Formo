import type { MockupSceneId } from "./mockupEngine.ts";

export interface CreativePlan {
  intent: "explore" | "mockup" | "pick" | "retry" | "edit" | "resume" | "stop" | "undo";
  prompt: string;
  mode: "visual" | "poster";
  count: number;
  ratio?: string;
  draft: boolean;
  scene?: MockupSceneId;
  replace?: boolean;
  /** Zero-based position in the current task's directions. */
  direction?: number;
  /** Zero-based position in the explicitly supplied images. null means style only. */
  main?: number | null;
  fresh?: boolean;
}

interface CreativeContext {
  hasImages: boolean;
  imageCount?: number;
  hasTask: boolean;
  mode?: string;
}

const scenes: [MockupSceneId, RegExp][] = [
  ["tote_bag", /手提袋|帆布袋|购物袋|托特包|帆布包|\btote(?: bag)?\b/i],
  ["coffee_cup", /咖啡杯|马克杯|纸杯|杯子|\b(?:cup|mug)\b/i],
  ["street_wall", /海报墙|街头墙面|\bposter wall\b/i],
  ["phone_screen", /手机(?:屏幕|屏|样机)?|\b(?:phone|smartphone|iphone)\b/i],
  ["magazine", /杂志(?:封面)?|\bmagazine\b/i],
  ["lightbox", /灯箱|\blightbox\b/i],
];
const mockup = /样机|贴图预览|\bmock-?ups?\b/i;
const poster =
  /海报(?!墙)|排版|邀请函|宣传单|活动卡|宣传页|封面|标题|文案|传单|易拉宝|\b(?:poster|flyer|typography)\b/i;
const noCopy =
  /纯视觉|纯图|无字|无文字|(?:不要|别|不用|无需|禁止)(?:添加|加|写|叠加|做)?(?:任何)?(?:字|文字|文案|标题|海报)|\b(?:no|without) text\b/i;
const edit =
  /换(?:个|成|掉)?(?:背景|颜色|场景|环境|光影)|(?:替换|更换|修改|调整|只改|改下|换一下|改变)|背景.{0,6}(?:换|改|变|浅|深|亮|暗)|把.{0,16}放[在到]|精修|修图|抠图|去除|去掉|移除|调色|调亮|变亮|换色|重绘|裁剪|扩图|\b(?:edit|retouch|replace|swap|remove|recolor|change)\b/i;
const visual =
  /主视觉|纯视觉|商品图|产品图|主图|插画|照片|图标|壁纸|图案|头像|场景图|效果图|渲染图|贴纸|表情包|设计方向|变体|\b(?:image|picture|illustration|photo|logo|icon|artwork|visual|design|variations?)\b/i;
const create =
  /生成|绘制|创作|设计|(?:^|请|帮我)画|画(?:一|个|张|出)|探索|发散|生图|出图|做(?:一|个|张|套|几)|\b(?:generate|draw|create|make|design|explore)\b/i;
const draftOnly =
  /(?:只|先|仅)(?:要|需|帮我)?搭(?:建|好)?|(?:搭建?|创建|规划).{0,16}(?:流程|节点)|(?:不要|不用|无需|先不|暂不|别)(?:立即|直接|急着|自动|重新)?(?:开始)?(?:生图|生成|出图|运行|执行|扣费)|\b(?:draft only|workflow only|do not generate|don't generate)\b/i;

const ordinals = ["一", "二", "三", "四", "五", "六", "七", "八", "九", "十", "十一", "十二"];
const words = [
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
];
function numberOf(value: string) {
  return (
    Number(value) ||
    ordinals.indexOf(value.replace("两", "二")) + 1 ||
    words.indexOf(value.toLowerCase()) + 1
  );
}

function directionIndex(text: string, allowImageNumber = true) {
  // “第二张图” usually identifies an input, whereas “第二版” is a result.
  const position = text.match(
    /第\s*(\d+|十[一二]?|[一二两三四五六七八九])\s*(?:版|稿|个方向|个方案)|\b(?:option|direction|version)\s+(\d+)\b/i,
  );
  if (position) return numberOf(position[1] ?? position[2]!) - 1;
  const image =
    allowImageNumber && text.match(/第\s*(\d+|十[一二]?|[一二两三四五六七八九])\s*(?:张|个)/);
  if (image) return numberOf(image[1]!) - 1;
  const letter =
    text.match(
      /(?:^|选|用|选择|选定|要|方向|重试|方案|基于|\b(?:use|pick|retry|choose|option|version)\b)\s*\b([a-l])\b(?!\s+[a-z])/i,
    )?.[1] ?? text.match(/\b([a-l])\b\s*(?:版|稿|方向|方案|重试)/i)?.[1];
  return letter ? letter.toUpperCase().charCodeAt(0) - 65 : undefined;
}

function imageRole(text: string, imageCount?: number) {
  const images = text.matchAll(
    /(?:图(?:片)?\s*|第\s*)([一二两三四五六七八九]|\d+)(?!版|稿|个方向)(?:\s*张(?:图)?)?|\b(?:image|photo)\s*#?(\d+)\b|\b(first|second|third) (?:image|photo)\b/gi,
  );
  let style: number | undefined;
  for (const match of images) {
    const index = match[3]
      ? ["first", "second", "third"].indexOf(match[3].toLowerCase())
      : numberOf(match[1] ?? match[2]!) - 1;
    const before = text.slice(Math.max(0, match.index! - 16), match.index).trim();
    const end = match.index! + match[0].length;
    const after = text.slice(end, end + 32).trim();
    if (
      /^(?:的|是|做|作|为|作为|当作|当|用作|设为|保留)?(?:主图|主体|主角|产品|商品|原图)|^为主|^as (?:the )?(?:subject|main|product)\b/i.test(
        after,
      ) ||
      /(?:保留|锁定|主图(?:选|用|是)?|主体(?:选|用|是)?)$|\b(?:keep|preserve)$/i.test(before)
    )
      return index;
    if (
      /参考$/.test(before) ||
      /^(?:只|仅)?(?:的|用作|做|作|为|作为|当作|用来)?(?:参考|风格|配色|构图)|^as (?:the )?(?:reference|style)\b/i.test(
        after,
      )
    )
      style = index;
  }
  if (
    /(?:全部?|都)(?:仅|只)?(?:用来|作为|做|作)?(?:参考|风格)|不要主图|\ball as references\b/i.test(
      text,
    )
  )
    return null;
  if (style !== undefined && imageCount === 2 && (style === 0 || style === 1)) return 1 - style;
  if (/(?:只|仅)(?:作为?|用来|做)?(?:参考|风格)|\bstyle only\b/i.test(text)) return null;
}

export function countOf(text: string, styleCount = 0): number | undefined {
  if (styleCount > 1) {
    const each = text.match(/(?:每(?:种|个)(?:风格|画风|方向)?|各)\s*(?:画|做|来|出)?\s*(\d+|十[一二]?|[一二两三四五六七八九])\s*(?:张|版|幅|款)/);
    if (each) return styleCount * numberOf(each[1]!);
    return countOf(text.replace(/一组|多个方向|几张|多版|多款/g, "")) ?? styleCount;
  }
  // Ignore input ordinals and quantities of objects in the picture, e.g. “参考第二张图，保留两只羊”.
  // A ratio between a quantity and a noun (e.g. "two 4:5 posters") is not a count.
  const outputs = text.replace(/(?<!\d)\d+\s*[:：比]\s*\d+(?!\d)/g, " ").replace(
    /(?:第|参考|上传|这|那|用|保留|选择|选中|选定|选好|挑选)\s*(?:\d+|十[一二]?|[一二两三四五六七八九])\s*(?:张|版|幅)/g,
    "",
  );
  const count = outputs.match(
    /(\d+|十[一二]?|[一二两三四五六七八九])\s*(?:张|版|幅|套方案|款|(?:种|个)?(?:不同的?)?(?:方形|正方形|横版|竖版)?(?:插画|设计|视觉|海报|创意|风格的?)?(?:方向|方案|图案|版本|变体))|\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s+(?:different\s+)?(?:square\s+)?(?:images?|options?|versions?|variations?|directions?|posters?|designs?|concepts?)\b/i,
  );
  // Preserve explicit counts above the user's limit for the normal quote guard.
  if (count) return Math.max(1, numberOf(count[1] ?? count[2]!));
  const variants = text.match(
    /再(?:来|做|出|探索)\s*(\d+|十[一二]?|[一二两三四五六七八九])\s*个(?:$|[，。！])/,
  );
  if (variants) return Math.max(1, numberOf(variants[1]!));
  return /多(?:个|种)?方向|几(?:张|版|个方向)|多版|一组|多款|\b(?:several|multiple) (?:options|versions|variations|designs)\b/i.test(
    text,
  )
    ? 3
    : undefined;
}

export function ratioOf(text: string) {
  const ratio = text
    .replace(/\s*[:：比]\s*/g, ":")
    .match(/(?:^|[^\d])(1:1|3:4|4:5|16:9|9:16)(?!\d)/)?.[1];
  if (ratio) return ratio;
  if (/方形|方图|\bsquare\b/i.test(text)) return "1:1";
  if (/横版|横屏|\blandscape\b/i.test(text)) return "16:9";
  if (/竖版|竖屏|\bportrait format\b/i.test(text)) return "9:16";
}

// Keep the user's original copy intact. Only remove a sequenced output step from
// the image prompt, so “选好后印到手提袋” doesn't draw a bag in the artwork.
function separateOutput(masked: string) {
  const markers =
    /[，,。；;\n]\s*(?=我?选|挑|做|印|放|应用|贴|延展|再|然后|之后|最后|接着|并|手提袋|样机|\bthen\b)|选(?:好|定|完)(?:一版)?后|然后|之后|再(?:做|来|加|放|印|贴|延展)|\b(?:then|afterwards)\b/gi;
  for (const marker of masked.matchAll(markers)) {
    const start = marker.index!;
    const tail = masked.slice(start);
    if (!mockup.test(tail) && !scenes.some(([, re]) => re.test(tail)))
      continue;
    const head = masked.slice(0, start);
    if (countOf(head) || create.test(head) || poster.test(head) || edit.test(head)) return start;
  }
  return masked.length;
}

export function creativeMode(text: string, mode?: string) {
  return !noCopy.test(text) && (mode === "poster" || (mode !== "visual" && poster.test(text)))
    ? "poster" : "visual";
}

/** Only deterministic canvas instructions are handled here. Leave other requests to chat/tools. */
export function parseCreativePlan(text: string, context: CreativeContext): CreativePlan | null {
  const raw = text.trim();
  const masked = raw.replace(/[「“"【][^」”"】]*[」”"】]/g, (m) => " ".repeat(m.length));
  const command = masked.replace(/[。！!.\s]+$/, "");
  if (
    !command ||
    /^(?:[/#]|你好|您好|在吗)|怎么|如何|为什么|什么|建议|适合|能否|可不可以|[?？]|[吗呢]$|\b(?:why|how|what|advice|suggest|recommend|should)\b/i.test(
      command,
    )
  )
    return null;
  if (
    /提取.{0,8}(?:颜色|配色|色板)|取色|技法卡|保存.{0,8}技法|变量矩阵|(?:创建|建|合并|整理).{0,5}(?:参考组|情绪板)|定位到|聚焦|断开|连接.{0,16}节点|更新需求|\b(?:palette|moodboard|matrix|recipe|connect|focus)\b/i.test(
      command,
    )
  )
    return null;

  const result: CreativePlan = {
    intent: "explore",
    prompt: raw,
    mode: "visual",
    count: 1,
    draft: false,
  };
  if (context.hasTask) {
    if (
      /^(?:停止|取消|暂停|停下|停)(?:执行|生成|任务|当前任务|一下)?$|^(?:stop|cancel|pause)$/i.test(
        command,
      )
    )
      return { ...result, intent: "stop" };
    if (/^(?:撤销|撤回|回退)(?:上一步|刚才的操作|操作)?$|^undo$/i.test(command))
      return { ...result, intent: "undo" };
    if (/^(?:继续|开始|恢复)(?:执行|生成|探索|任务|流程|吧)?$|^(?:resume|continue)$/i.test(command))
      return { ...result, intent: "resume" };
    if (
      /重试|重新生成|重做|再试一次|\bretry\b/i.test(command) &&
      !/另起|从零|不要|先不|不用|别/.test(command)
    ) {
      return { ...result, intent: "retry", direction: directionIndex(command) };
    }
    if (
      /^(?:(?:我|就)?(?:选|选择|用|选定|要)|\b(?:pick|choose|use)\b)?\s*(?:方向|方案)?\s*(?:[a-l](?:版|稿)?|第\s*[一二两三四五六七八九十\d]+\s*(?:版|稿|张|个方向|个方案|个))(?:吧|继续)?$/i.test(
        command,
      )
    ) {
      const direction = directionIndex(command);
      return direction != null ? { ...result, intent: "pick", direction } : null;
    }
  }

  const attached = context.hasImages || context.hasTask;
  const start = separateOutput(masked);
  const output = start === masked.length ? command : command.slice(start);
  const replacement = output.match(
    /换成|改成|换为|改为|替换为|\b(?:switch to|change to|replace .+? with)\b/i,
  );
  const placement = output.match(
    /印(?:在|到|上)|贴(?:在|到|上)|放(?:到|在|上)|套(?:到|用)|应用到|上袋|\b(?:print|put|place|onto|on a)\b/i,
  );
  const action = replacement ?? placement;
  const target = action ? output.slice(action.index! + action[0].length) : output;
  const scene = scenes.find(([, pattern]) => pattern.test(target))?.[0];
  const followup =
    attached &&
    /再(?:来|加|做)|换成|改成|换个|换为|做成|新增|加个|\b(?:another|switch|replace|add)\b/i.test(
      output,
    );
  const wantsMockup =
    mockup.test(output) ||
    (scene &&
      (placement ||
        followup ||
        start < masked.length ||
        (attached && command.length < 8 && !/生成|画|商品图|产品图|设计/.test(command))));
  if (wantsMockup) result.scene = scene ?? "lightbox";
  const prompt = raw.slice(0, start).trim();
  const primary = masked.slice(0, prompt.length);
  const count = countOf(primary);
  result.mode = creativeMode(primary, context.mode);
  const isPoster = result.mode === "poster";
  result.prompt = prompt;
  result.count = count ?? 1;
  result.draft = draftOnly.test(command);
  if (result.draft) {
    // Editing the workflow is separate from describing the image to the model.
    const content = prompt
      .replace(
        /^(?:请|帮我)?(?:只|先|仅)(?:要|需|帮我)?搭(?:建|好)?(?:一个|一套)?(?:节点)?流程[，,。\s]*/,
        "",
      )
      .replace(
        /[，,。\s]+(?:先不|不要|别|暂不|不用|无需)(?:立即|直接|自动)?(?:生成|生图|出图|执行|扣费)[。！!\s]*$/,
        "",
      );
    result.prompt = content.trim() || prompt;
  }
  result.ratio = ratioOf(primary);
  result.main = imageRole(command, context.imageCount);
  result.fresh = /另起|重新开始|全新任务|从零|新建任务|\b(?:from scratch|new task)\b/i.test(
    command,
  );

  const hasCreation =
    (count && count > 1) ||
    /探索|出图|生图|创作|绘制|画一|生成(?!样机)|\b(?:generate|draw|explore)\b/i.test(primary);
  if (
    result.scene &&
    prompt === raw &&
    (!hasCreation || mockup.test(primary) || result.draft)
  ) {
    result.intent = "mockup";
    result.replace = !!replacement || /换个|替换|\b(?:switch|replace|change)\b/i.test(command);
    if (context.hasTask) result.direction = directionIndex(command);
    return result;
  }
  const change = edit.test(primary) || (attached && /(?:一点|一些|换成|改成)/.test(primary));
  if (
    context.hasTask &&
    !result.fresh &&
    /第.{1,3}(?:版|稿|个方向)|(?:基于|方向|用)\s*\b[A-L]\b|\b[A-L]\b\s*(?:方向|版)/i.test(primary)
  )
    result.direction = directionIndex(primary, false);
  if (
    context.mode === "edit" ||
    (change && !hasCreation && !result.draft && !isPoster && context.mode !== "visual")
  ) {
    if (context.hasTask) result.direction = directionIndex(primary);
    return { ...result, intent: "edit" };
  }
  if (
    count ||
    hasCreation ||
    result.draft ||
    create.test(primary) ||
    poster.test(primary) ||
    visual.test(primary)
  )
    return result;
  return null;
}
