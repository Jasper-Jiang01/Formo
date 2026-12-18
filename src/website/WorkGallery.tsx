import { ChevronLeft, ChevronRight } from "lucide-react";
import { useGalleryMotion } from "./useGalleryMotion";
import { galleryPrints, photos } from "./websiteImages";

const SWATCH_COLORS = ["#f0e0b9", "#fca52b", "#fb5919", "#ac2b12", "#145897", "#202f43"] as const;
const works = [
  ["phone", "赤铜光影", "产品摄影"],
  ["wave", "声波计划", "音乐节主视觉"],
  ["moon", "月球漫游", "活动海报"],
  ["bloom", "高山花卉展", "展览海报"],
  ["vinyl", "黑胶放映室", "唱片封套"],
  ["rabbit", "街角兔子", "插画系列"],
  ["sunset", "山间月升", "社交媒体"],
] as const;
type Artwork = (typeof works)[number][0];

export function BloomPoster() {
  return (
    <span className="art-bloom">
      <img
        src={photos.bloom}
        alt="高山花卉展"
        draggable={false}
        decoding="async"
        fetchPriority="high"
      />
      <span className="bloom-name">Bloom</span>
      <span className="bloom-info">
        Alpine Flower
        <br />
        Exhibition
      </span>
      <span className="bloom-date">05.16 — 06.21</span>
    </span>
  );
}

export function MoonPoster({ grain = false }: { grain?: boolean }) {
  return (
    <span className="art-moon">
      <strong>月球漫游</strong>
      <span>LUNAR WALK　/　2026</span>
      <img src={grain ? photos.grain : photos.moon} alt="" draggable={false} decoding="async" />
      <b>12.19</b>
      <small>
        19:30
        <br />
        金山天文台
      </small>
    </span>
  );
}

export function MoonLive() {
  return (
    <span className="lunar-live">
      <img draggable={false} src={photos.moon} alt="" decoding="async" />
      <small>FORMO　/　LIVE</small>
      <b>月球漫游</b>12.19　19:30　·　金山天文台
    </span>
  );
}

function Swatches() {
  return (
    <span className="site-swatches" role="img" aria-label="花卉配色">
      {SWATCH_COLORS.map((color) => (
        <span key={color} title={color} style={{ backgroundColor: color }} />
      ))}
    </span>
  );
}

function BloomGrid() {
  return (
    <span className="bloom-grid">
      <span>
        <span>
          高山花卉展
          <br />
          2026
        </span>
        <span>
          05.16
          <br />
          06.21
        </span>
      </span>
      <b>BLOOM</b>
      <img src={photos.bloom} draggable={false} alt="" decoding="async" />
      <span>
        <span>
          Alpine Flower
          <br />
          Exhibition
        </span>
        <span>
          BOTANICAL
          <br />
          GARDEN
        </span>
      </span>
    </span>
  );
}

function GalleryPrint({ id }: { id: keyof typeof galleryPrints }) {
  return (
    <img className={"art-" + id} {...galleryPrints[id]} draggable={false} decoding="async" alt="" />
  );
}

export function ArtworkPreview({ id }: { id: Artwork }) {
  switch (id) {
    case "bloom":
      return (
        <>
          <BloomGrid />
          <BloomPoster />
          <Swatches />
        </>
      );
    case "moon":
      return (
        <>
          <MoonLive />
          <MoonPoster />
        </>
      );
    case "phone":
    case "wave":
    case "rabbit":
      return <GalleryPrint id={id} />;
    case "vinyl":
      return (
        <>
          <span className="record-disc" />
          <GalleryPrint id={id} />
        </>
      );
    case "sunset":
      return (
        <span className="art-sunset">
          <img src={photos.moonrise} alt="" draggable={false} decoding="async" />
          <small>ALPINE JOURNAL　/　06</small>
          After
          <br />
          <em>Hours</em>
        </span>
      );
  }
}

const references = {
  bloom: [
    ["花卉", photos.flower],
    ["雪山", photos.mountain],
  ],
  moon: [
    ["月球", photos.moon],
    ["颗粒", photos.grain],
  ],
  sunset: [
    ["月色", photos.moonrise],
    ["山脊", photos.mountain],
  ],
  wave: [
    ["字体", "type"],
    ["配色", "wave"],
  ],
  vinyl: [
    ["黑胶", "disc"],
    ["配色", "coral"],
  ],
  rabbit: [
    ["线稿", "/website/figma/rabbit-icon.svg"],
    ["配色", "violet"],
  ],
  phone: [
    ["光影", "sky"],
    ["金属", "copper"],
  ],
} as const satisfies Record<Artwork, readonly [string, string][]>;

function Origins({ id }: { id: Artwork }) {
  return (
    <span className="work-origins">
      <svg viewBox="0 0 100 85" fill="none">
        <path pathLength="1" d="M15 33 C15 44 29 35 29 46 M85 52 C85 40 72 52 72 39" />
        <circle cx="29" cy="46" r="1.35" />
        <circle cx="72" cy="39" r="1.35" />
      </svg>
      {references[id].map(([label, source]) => (
        <span className="origin-card" key={label}>
          {source.startsWith("/") ? (
            <img src={source} draggable={false} loading="lazy" decoding="async" alt="" />
          ) : (
            <span data-sample={source}>{source === "type" ? "Aa" : null}</span>
          )}
          {label}
        </span>
      ))}
    </span>
  );
}

const initialIndex = works.findIndex(([id]) => id === "bloom");

export function WorkGallery({
  onOpenLunar,
  onOpenDemo,
  onEnterWorkspace,
}: {
  onOpenLunar: () => void;
  onOpenDemo: () => void;
  onEnterWorkspace: () => void;
}) {
  const { gallery, step } = useGalleryMotion(initialIndex);

  return (
    <section ref={gallery} id="works" aria-label="精选作品" aria-roledescription="轮播">
      <div className="work-strip">
        {works.map(([id, title, category], index) => {
          const open = id === "moon" ? onOpenLunar : id === "bloom" ? onOpenDemo : onEnterWorkspace;
          const action =
            id === "moon" ? "打开示例画布" : id === "bloom" ? "体验混搭" : "进入工作台";
          return (
            <button
              type="button"
              key={id}
              data-index={index}
              className={"work-card work-" + id}
              aria-label={title + "，" + action}
              onClick={open}
            >
              <span className="artwork" aria-hidden="true">
                <span className="work-main">
                  <ArtworkPreview id={id} />
                </span>
                <Origins id={id} />
              </span>
              <span className="work-meta">
                <b>{title}</b>
                <small>{category}</small>
              </span>
            </button>
          );
        })}
      </div>
      <button type="button" className="work-prev" aria-label="上一件作品" onClick={() => step(-1)}>
        <ChevronLeft />
      </button>
      <button type="button" className="work-next" aria-label="下一件作品" onClick={() => step(1)}>
        <ChevronRight />
      </button>
    </section>
  );
}
