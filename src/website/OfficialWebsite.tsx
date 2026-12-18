import { useEffect, useRef, useState } from "react";
import { ArrowRight, ArrowUpRight, Menu, Plus, X } from "lucide-react";
import { FormoLogo } from "../components/ui/FormoLogo.tsx";
import { ArtworkPreview, BloomPoster, MoonLive, MoonPoster, WorkGallery } from "./WorkGallery.tsx";
import { Inspiration } from "./Inspiration";
import { photos } from "./websiteImages";
import heroPoppyInline from "./assets/hero-poppy.jpg?inline";
import heroAlpsInline from "./assets/hero-alps.jpg?inline";
import "./official.css";

const FAQ_ITEMS = [
  {
    q: "需要注册才能使用吗？",
    a: "可以直接进入工作台，用本机模式拆解参考图、混搭版式和导出作品。使用在线模型时，请按提示登录或配置。",
  },
  {
    q: "我的作品保存在哪里？",
    a: "项目默认保存在当前浏览器中。清除浏览器数据或更换设备前，请先导出作品。",
  },
  {
    q: "哪些操作会消耗积分？",
    a: "本机排版、提取配色和导出都不消耗云端积分。使用平台云端模型前，可以在确认窗口查看预计消耗。",
  },
  {
    q: "可以导出哪些格式？",
    a: "支持高清 PNG、SVG 和多方向评审长图。也可以保存脱敏配方，复用设计参数和画布结构。",
  },
] as const;

export interface OfficialWebsiteProps {
  /** Optional authenticated user name to reflect signed-in state in header */
  userName?: string | null;
  onEnterWorkspace?: () => void;
  onOpenLogin?: () => void;
  onOpenDemo?: () => void;
  onOpenFocus?: () => void;
  onOpenLunarProject?: () => void;
}

function ExampleCanvases({
  openLunar,
  openFocus,
}: {
  openLunar: () => void;
  openFocus: () => void;
}) {
  const preview = useRef<HTMLDialogElement>(null);
  return (
    <section id="examples" className="site-column">
      <span className="example-label">示例画布</span>
      <h2>一个想法，多种可能。</h2>
      <p className="site-description">
        打开示例，比较同一主题的不同方向，
        <br className="mobile-break" />
        看看定稿怎样用在海报和周边上。
      </p>
      <div className="example-grid">
        <button type="button" className="example-card" onClick={openLunar}>
          <span className="example-heading">
            同一个月亮，三种气质
            <ArrowUpRight />
          </span>
          <span>月球漫游　/　方向对比</span>
          <span className="example-fan" aria-hidden="true">
            <MoonPoster grain />
            <span className="lunar-type">
              LUNAR
              <br />
              WALK
              <img loading="lazy" src={photos.grain} alt="" />
              <small>月球漫游</small>
            </span>
            <MoonLive />
          </span>
        </button>
        <button
          type="button"
          className="example-card"
          onClick={() => preview.current?.showModal()}
          aria-haspopup="dialog"
        >
          <span className="example-heading">
            从一张海报到一只帆布袋
            <ArrowUpRight />
          </span>
          <span>高山花卉展　/　场景延展</span>
          <span className="example-fan">
            <img loading="lazy" decoding="async" src={photos.streetPoster} alt="户外海报" />
            <img loading="lazy" decoding="async" src={photos.toteBag} alt="帆布袋" />
          </span>
        </button>
      </div>
      <dialog ref={preview} className="bloom-detail" aria-label="高山花卉展作品展示">
        <header>
          <FormoLogo className="h-7" />
          <button type="button" className="detail-back" onClick={() => preview.current?.close()}>
            ← 返回示例
          </button>
        </header>
        <div className="detail-layout">
          <div className="detail-heading">
            <h3>
              Bloom <span aria-hidden="true" />
            </h3>
            高山花卉展　/　视觉识别与应用
          </div>
          <figure>
            <img src={photos.streetPoster} alt="高山花卉展户外海报" loading="lazy" decoding="async" />
            <figcaption>
              01　户外海报<i>Street poster</i>
            </figcaption>
          </figure>
          <figure>
            <img src={photos.toteBag} alt="高山花卉展帆布袋" loading="lazy" decoding="async" />
            <figcaption>
              02　帆布袋<i>Canvas tote</i>
            </figcaption>
          </figure>
        </div>
        <button type="button" className="site-pill" onClick={openFocus}>
          开始创作 <ArrowRight />
        </button>
      </dialog>
    </section>
  );
}

const HERO_PAIRS = [
  [heroPoppyInline, heroAlpsInline],
  [photos.moon, photos.moonrise],
  [photos.grain, photos.bloom],
] as const;

const sections = [
  ["作品", "works"],
  ["创作流程", "workflow"],
  ["示例画布", "examples"],
  ["常见问题", "faq"],
] as const;

export function OfficialWebsite({
  userName,
  onEnterWorkspace,
  onOpenLogin,
  onOpenDemo,
  onOpenFocus,
  onOpenLunarProject,
}: OfficialWebsiteProps) {
  const site = useRef<HTMLDivElement>(null);
  const menuToggle = useRef<HTMLButtonElement>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [openFaq, setOpenFaq] = useState<number | null>(null);
  const [heroPairIndex, setHeroPairIndex] = useState(0);
  const [heroLeft, heroRight] = HERO_PAIRS[heroPairIndex]!;

  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          entry.target.classList.add("has-entered");
          observer.unobserve(entry.target);
        }
      },
      { root: site.current, threshold: 0.08 },
    );
    site.current
      ?.querySelectorAll(".site-workflow, .remix-stage, .example-grid, .site-end")
      .forEach((el) => observer.observe(el));
    const originalTitle = document.title;
    document.title = "Formo · 一张 AI 画布，混搭你的灵感";
    const anchor = window.location.hash.slice(1);
    if (sections.some(([, id]) => id === anchor))
      document.getElementById(anchor)?.scrollIntoView({ behavior: "instant" });
    return () => {
      observer.disconnect();
      document.title = originalTitle;
    };
  }, []);

  const goWorkspace = () => {
    if (onEnterWorkspace) onEnterWorkspace();
    else window.location.href = "/#/workspace";
  };

  const goLogin = () => {
    if (onOpenLogin) onOpenLogin();
    else window.location.href = "/#/login";
  };

  const goDemo = () => {
    if (onOpenDemo) onOpenDemo();
    else window.location.href = "/#/demo";
  };

  const goFocus = () => {
    if (onOpenFocus) onOpenFocus();
    else window.location.href = "/#/focus";
  };

  const goLunar = () => {
    if (onOpenLunarProject) onOpenLunarProject();
    else window.location.href = "/#/project/default";
  };

  const start = (
    <button type="button" className="site-pill site-start" onClick={goWorkspace}>
      开始使用 Formo
    </button>
  );
  return (
    <div ref={site} className="formo-site">
      <header
        id="top"
        className="site-nav site-column"
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) setMobileMenuOpen(false);
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape" && mobileMenuOpen) {
            setMobileMenuOpen(false);
            menuToggle.current?.focus();
          }
        }}
      >
        <a href="#top" className="site-home" aria-label="Formo 首页">
          <FormoLogo />
        </a>
        <button
          type="button"
          className="site-menu"
          ref={menuToggle}
          aria-label={mobileMenuOpen ? "关闭菜单" : "打开菜单"}
          aria-expanded={mobileMenuOpen}
          aria-controls="site-links"
          onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
        >
          {mobileMenuOpen ? <X /> : <Menu />}
        </button>
        <nav aria-label="官网导航" id="site-links" data-open={mobileMenuOpen}>
          {sections.map(([label, id]) => (
            <a key={id} href={"#" + id} onClick={() => setMobileMenuOpen(false)}>
              {label}
            </a>
          ))}
        </nav>
        <button type="button" className="site-login" onClick={userName ? goWorkspace : goLogin}>
          {userName || "登录"}
        </button>
        <button type="button" className="site-pill" onClick={goWorkspace}>
          进入工作台
        </button>
      </header>
      <main>
        <section className="site-hero">
          <h1>
            <span>一张 AI 画布</span>
            <span>
              混搭
              <span
                className="demo-pair"
                aria-hidden="true"
                title="点一下换一组灵感"
                onClick={() => setHeroPairIndex((idx) => (idx + 1) % HERO_PAIRS.length)}
              >
                <img
                  key={`l-${heroPairIndex}`}
                  src={heroLeft}
                  alt=""
                  draggable={false}
                  decoding="sync"
                  fetchPriority="high"
                />
                <img
                  key={`r-${heroPairIndex}`}
                  src={heroRight}
                  alt=""
                  draggable={false}
                  decoding="sync"
                  fetchPriority="high"
                />
              </span>
              你的灵感
            </span>
          </h1>
          <p className="site-description">
            取一张图的配色，借另一张的构图。
            <br className="mobile-break" />在 Formo 里，把它们混搭成新稿。
          </p>
          <div className="hero-actions">
            {start}
            <a className="site-demo" href="#workflow">
              体验混搭 <ArrowRight />
            </a>
          </div>
        </section>
        <WorkGallery onOpenLunar={goLunar} onOpenDemo={goDemo} onEnterWorkspace={goWorkspace} />
        <section id="workflow" className="site-workflow">
          <div className="workflow-copy">
            <span className="example-label">跨稿混搭</span>
            <h2>
              两张参考，
              <br />
              三种灵感。
            </h2>
            <p className="site-description">
              换个主体，或断开雪山背景，
              <br />
              看看三张海报会怎么变。
            </p>
          </div>
          <Inspiration />
          <button type="button" onClick={goDemo} className="site-pill remix-try">
            在画布里试试 <ArrowRight />
          </button>
        </section>
        <ExampleCanvases openLunar={goLunar} openFocus={goFocus} />
        <section id="faq" className="site-column site-faq">
          <h2>常见问题</h2>
          {FAQ_ITEMS.map(({ q, a }, i) => (
            <div className="site-question" key={q}>
              <button
                type="button"
                aria-expanded={openFaq === i}
                aria-controls={"answer-" + i}
                onClick={() => setOpenFaq(openFaq === i ? null : i)}
              >
                {q}
                <Plus />
              </button>
              <div
                id={"answer-" + i}
                className="site-answer"
                inert={openFaq !== i || undefined}
              >
                <div>
                  <p>{a}</p>
                </div>
              </div>
            </div>
          ))}
        </section>
        <section className="site-end">
          <div className="end-art" aria-hidden="true">
            <ArtworkPreview id="wave" />
            <BloomPoster />
            <ArtworkPreview id="rabbit" />
            <MoonPoster />
          </div>
          <h2>让灵感自由生长。</h2>
          <p className="site-description">无需下载，打开浏览器就能开始。</p>
          {start}
        </section>
      </main>
      <footer className="site-column">
        <FormoLogo />
        <span>© 2026 Formo</span>
        <a href="#top">回到顶部 ↑</a>
      </footer>
    </div>
  );
}
