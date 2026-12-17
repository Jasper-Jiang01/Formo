import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  Cloud,
  Layers,
  Loader2,
  MessageCircle,
  QrCode,
  RefreshCw,
  Share2,
  ShieldCheck,
  Smartphone,
  Sparkles,
} from "lucide-react";
import { useEffect, useState } from "react";
import {
  handleOidcCallback,
  hasOidcCallbackParams,
  isAuthConfigured,
  startOidcLogin,
  type AuthUser,
  type OidcLoginChannel,
} from "@core/auth.ts";

interface AuthPageProps {
  onSuccess: (user: AuthUser) => void;
  onContinueLocal: () => void;
}

interface DemoGenePreset {
  id: string;
  label: string;
  paletteName: string;
  colors: [string, string, string, string, string];
  layout: string;
  typography: string;
  lighting: string;
  cardTitle: string;
  cardSub: string;
}

const DEMO_PRESETS: DemoGenePreset[] = [
  {
    id: "editorial",
    label: "杂志暗调",
    paletteName: "曜石琥珀",
    colors: ["#121318", "#232530", "#D98A4E", "#E6C7A8", "#F4EFE9"],
    layout: "杂志分栏",
    typography: "高对比衬线体",
    lighting: "柔和窗边侧光",
    cardTitle: "AUTUMN ISSUE",
    cardSub: "留白构图 · 衬线层级",
  },
  {
    id: "studio",
    label: "冷调棚拍",
    paletteName: "冰川雾蓝",
    colors: ["#0E1621", "#1E3148", "#5B8EC9", "#A8CBE8", "#EAF3FA"],
    layout: "大图沉浸",
    typography: "几何无衬线",
    lighting: "轮廓冷光棚拍",
    cardTitle: "PURE OBJECT",
    cardSub: "主体突出 · 玻璃折射",
  },
  {
    id: "warm",
    label: "暖砂展讯",
    paletteName: "陶土暖砂",
    colors: ["#261C17", "#5A3D2E", "#C96A44", "#E7B99B", "#F9F3EC"],
    layout: "票面分区",
    typography: "粗黑标题体",
    lighting: "自然漫射暖光",
    cardTitle: "DESIGN EXPO",
    cardSub: "票面秩序 · 纸感颗粒",
  },
];

function BrandEmblem({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className={`${className} text-ink`}>
      <circle cx="10" cy="5.5" r="2.75" fill="currentColor" opacity="0.95" />
      <circle cx="14.5" cy="10" r="2.75" fill="currentColor" opacity="0.72" />
      <circle cx="10" cy="14.5" r="2.75" fill="currentColor" opacity="0.95" />
      <circle cx="5.5" cy="10" r="2.75" fill="currentColor" opacity="0.72" />
    </svg>
  );
}

function StudioPreviewStage() {
  const [presetIdx, setPresetIdx] = useState(0);
  const preset = DEMO_PRESETS[presetIdx]!;

  return (
    <section
      aria-label="Formo 设计解构与混搭演示"
      className="altera-grid relative hidden flex-col justify-between overflow-hidden border-r border-line bg-canvas p-10 lg:flex xl:p-12"
    >
      {/* Subtle warm ambient glow strictly restrained to Warm Sand palette */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 -left-24 h-80 w-80 rounded-full opacity-25 blur-3xl transition-colors duration-500"
        style={{ background: preset.colors[2] }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-24 -bottom-24 h-72 w-72 rounded-full opacity-15 blur-3xl transition-colors duration-500"
        style={{ background: preset.colors[1] }}
      />

      {/* Top brand wordmark */}
      <div className="relative z-10 flex items-center justify-between">
        <div className="inline-flex items-center gap-2.5">
          <span className="grid h-9 w-9 place-items-center rounded-xl border border-line bg-surface shadow-[var(--al-highlight)]">
            <BrandEmblem className="h-4.5 w-4.5" />
          </span>
          <div>
            <div className="text-[14px] font-semibold tracking-tight text-ink">Formo</div>
            <div className="text-[11px] text-muted">AI 灵感探索与设计解构画布</div>
          </div>
        </div>

        <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface/80 px-3 py-1 text-[11px] text-ink-2 backdrop-blur-md">
          <span className="h-1.5 w-1.5 rounded-full bg-jade" />
          本机优先 · 所连即所得
        </span>
      </div>

      {/* Interactive Deconstruct -> Remix Mini Canvas */}
      <div className="relative z-10 my-auto py-8">
        <div className="mb-6 max-w-md">
          <h2 className="text-[26px] leading-[1.25] font-semibold tracking-tight text-ink">
            把喜欢的参考图解构成基因，
            <br />
            只挑你要的那一部分去混搭。
          </h2>
          <p className="mt-2.5 text-[13px] leading-relaxed text-ink-2">
            拆解配色、排版、主体、字体与光影质感，自由连线组合，不再靠盲抽提示词碰运气。
          </p>
        </div>

        {/* Preset switcher pills */}
        <div className="mb-5 flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-[11px] text-muted">切换解构样本：</span>
          {DEMO_PRESETS.map((item, idx) => {
            const active = idx === presetIdx;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setPresetIdx(idx)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11.5px] transition ${
                  active
                    ? "border-line-strong bg-surface-2 font-medium text-ink shadow-sm"
                    : "border-line bg-surface/60 text-muted hover:border-line-strong hover:text-ink-2"
                }`}
              >
                <span
                  className="h-2.5 w-2.5 rounded-full border border-white/20"
                  style={{ background: item.colors[2] }}
                />
                {item.label}
              </button>
            );
          })}
        </div>

        {/* 2-Card Connected Graph Preview */}
        <div className="grid max-w-[540px] grid-cols-[1fr_auto_1fr] items-center gap-3">
          {/* Left node: Deconstructed Genes */}
          <div className="rounded-2xl border border-line bg-surface p-3.5 shadow-[var(--al-highlight),var(--al-shadow-float)]">
            <div className="mb-2.5 flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-ink">
                <Layers className="h-3.5 w-3.5 text-ink-2" />
                设计解构
              </span>
              <span className="rounded-md bg-well px-1.5 py-0.5 text-[10px] text-muted">
                {preset.paletteName}
              </span>
            </div>

            {/* Extracted 5-color swatch bar */}
            <div className="mb-3 flex h-6 overflow-hidden rounded-lg border border-line">
              {preset.colors.map((hex) => (
                <span
                  key={hex}
                  className="flex-1 transition-colors duration-300"
                  style={{ background: hex }}
                />
              ))}
            </div>

            {/* Gene tags */}
            <div className="space-y-1.5 text-[11px]">
              <div className="flex items-center justify-between rounded-lg border border-line bg-well/80 px-2.5 py-1.5">
                <span className="text-muted">排版</span>
                <span className="font-medium text-ink">{preset.layout}</span>
              </div>
              <div className="flex items-center justify-between rounded-lg border border-line bg-well/80 px-2.5 py-1.5">
                <span className="text-muted">字体</span>
                <span className="font-medium text-ink">{preset.typography}</span>
              </div>
              <div className="flex items-center justify-between rounded-lg border border-line bg-well/80 px-2.5 py-1.5">
                <span className="text-muted">光影</span>
                <span className="font-medium text-ink">{preset.lighting}</span>
              </div>
            </div>
          </div>

          {/* Connecting wire */}
          <div className="flex flex-col items-center gap-1 text-muted">
            <div className="flex items-center">
              <span className="h-2 w-2 rounded-full border border-line-strong bg-surface-2" />
              <span className="h-px w-6 bg-line-strong" />
              <span className="grid h-6 w-6 place-items-center rounded-full border border-line-strong bg-surface text-ink">
                <Sparkles className="h-3 w-3" />
              </span>
              <span className="h-px w-6 bg-line-strong" />
              <span className="h-2 w-2 rounded-full border border-line-strong bg-primary" />
            </div>
            <span className="text-[10px] text-muted">基因混搭</span>
          </div>

          {/* Right node: Mixed Poster Result */}
          <div className="rounded-2xl border border-line bg-surface p-3 shadow-[var(--al-highlight),var(--al-shadow-float)]">
            <div className="mb-2 flex items-center justify-between px-0.5">
              <span className="text-[11.5px] font-medium text-ink">我的成稿</span>
              <span className="rounded-md bg-well px-1.5 py-0.5 font-mono text-[10px] text-muted">
                3:4
              </span>
            </div>

            <div
              className="relative flex aspect-[4/4.6] flex-col justify-between overflow-hidden rounded-xl border border-white/10 p-3.5 transition-colors duration-300"
              style={{
                background: `linear-gradient(145deg, ${preset.colors[0]} 0%, ${preset.colors[1]} 100%)`,
              }}
            >
              <div className="flex items-center justify-between">
                <span
                  className="rounded-full px-2 py-0.5 text-[9.5px] font-medium tracking-wide"
                  style={{
                    background: `${preset.colors[2]}33`,
                    color: preset.colors[4],
                    border: `1px solid ${preset.colors[2]}66`,
                  }}
                >
                  {preset.layout}
                </span>
                <span
                  className="h-2.5 w-2.5 rounded-full"
                  style={{ background: preset.colors[2] }}
                />
              </div>

              {/* Abstract geometric visual subject */}
              <div className="my-auto flex items-center justify-center py-2">
                <div className="relative h-20 w-20">
                  <div
                    className="absolute inset-0 rounded-2xl opacity-90 transition-all duration-300"
                    style={{
                      background: `radial-gradient(circle at 30% 30%, ${preset.colors[3]}, ${preset.colors[2]})`,
                    }}
                  />
                  <div
                    className="absolute -right-2 -bottom-2 h-11 w-11 rounded-full border border-white/25 backdrop-blur-md transition-all duration-300"
                    style={{ background: `${preset.colors[4]}26` }}
                  />
                </div>
              </div>

              <div>
                <div
                  className="text-[13px] font-semibold tracking-wider"
                  style={{ color: preset.colors[4] }}
                >
                  {preset.cardTitle}
                </div>
                <div
                  className="mt-0.5 text-[10px] opacity-80"
                  style={{ color: preset.colors[3] }}
                >
                  {preset.cardSub}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom privacy & local-first reassurance */}
      <div className="relative z-10 flex items-center justify-between border-t border-line pt-4 text-[11.5px] text-muted">
        <span className="inline-flex items-center gap-1.5">
          <ShieldCheck className="h-3.5 w-3.5 text-jade" />
          私人原图与文案默认留在本机 IndexedDB，外发云端前均需确认
        </span>
        <span className="font-mono text-[10.5px] opacity-75">WCAG 4.5:1 · OKLab</span>
      </div>
    </section>
  );
}

export function AuthPage({ onSuccess, onContinueLocal }: AuthPageProps) {
  const configured = isAuthConfigured();
  const [busyChannel, setBusyChannel] = useState<OidcLoginChannel | "callback" | null>(
    hasOidcCallbackParams() ? "callback" : null,
  );
  const [lastChannel, setLastChannel] = useState<OidcLoginChannel>("unified");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!hasOidcCallbackParams()) return;
    let cancelled = false;
    setBusyChannel("callback");
    void handleOidcCallback().then((res) => {
      if (cancelled) return;
      setBusyChannel(null);
      if (res.error) {
        setError(res.error);
        return;
      }
      if (res.user) {
        onSuccess(res.user);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [onSuccess]);

  const handleLogin = async (channel: OidcLoginChannel) => {
    setError(null);
    setLastChannel(channel);
    setBusyChannel(channel);
    const res = await startOidcLogin(channel);
    if (res.error) {
      setBusyChannel(null);
      setError(res.error);
    }
  };

  const busy = busyChannel !== null;

  return (
    <div className="grid min-h-screen w-screen grid-cols-1 bg-canvas text-ink lg:grid-cols-[1.15fr_0.85fr]">
      {/* Left: Interactive Studio Showcase (desktop) */}
      <StudioPreviewStage />

      {/* Right: Auth Panel */}
      <main className="relative flex min-h-screen flex-col justify-between bg-surface/35 px-5 py-6 sm:px-8 lg:px-12 lg:py-8">
        {/* Top nav */}
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={onContinueLocal}
            className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface px-3 py-1.5 text-[12px] text-ink-2 transition hover:border-line-strong hover:text-ink"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            返回工作台
          </button>

          <span className="inline-flex items-center gap-1.5 text-[11px] text-muted">
            <span
              className={`h-1.5 w-1.5 rounded-full ${configured ? "bg-jade" : "bg-amber-400"}`}
            />
            {configured ? "云端账号已就绪" : "当前为本机体验模式"}
          </span>
        </div>

        {/* Center Auth Card */}
        <div className="altera-tile-enter mx-auto my-auto w-full max-w-[400px] py-8">
          {/* Header */}
          <div className="mb-7">
            <div className="mb-4 inline-flex h-11 w-11 items-center justify-center rounded-2xl border border-line bg-surface-2 shadow-[var(--al-highlight)] lg:hidden">
              <BrandEmblem className="h-5 w-5" />
            </div>
            <h1 className="text-[22px] font-semibold tracking-tight text-ink">
              {busyChannel === "callback" ? "正在完成登录" : "登录 Formo"}
            </h1>
            <p className="mt-1.5 text-[13px] leading-relaxed text-muted">
              {busyChannel === "callback"
                ? "正在校验安全凭证并同步你的工作区设置，请稍候片刻。"
                : "登录后解锁云端视觉解构、AI 生图额度与跨设备同步；也可直接离线体验。"}
            </p>
          </div>

          {busyChannel === "callback" ? (
            <div
              aria-live="polite"
              className="rounded-2xl border border-line bg-surface p-5 shadow-[var(--al-highlight)]"
            >
              <div className="space-y-3 text-[12.5px]">
                <div className="flex items-center gap-2.5 text-ink">
                  <span className="grid h-5 w-5 place-items-center rounded-full bg-jade/15 text-jade">
                    <Check className="h-3 w-3 stroke-[2.5]" />
                  </span>
                  <span>已接收安全授权回调</span>
                </div>
                <div className="flex items-center gap-2.5 text-ink">
                  <span className="grid h-5 w-5 place-items-center rounded-full bg-fill-selected text-ink">
                    <Loader2 className="h-3 w-3 animate-spin" />
                  </span>
                  <span>正在校验会话凭证并拉取账户信息…</span>
                </div>
                <div className="flex items-center gap-2.5 text-muted">
                  <span className="grid h-5 w-5 place-items-center rounded-full border border-line text-[10px]">
                    3
                  </span>
                  <span>自动进入你的灵感画布</span>
                </div>
              </div>
            </div>
          ) : (
            <>
              {/* Unconfigured graceful banner */}
              {!configured && (
                <div className="mb-5 rounded-2xl border border-amber-500/30 bg-amber-500/8 p-4 text-[12px] leading-relaxed">
                  <div className="font-medium text-amber-200">在线账号服务暂未开放</div>
                  <p className="mt-1 text-amber-300/85">
                    当前环境未配置云端 OIDC 凭据。你可以直接以本地模式进入工作台，免费使用参考解构、色板提取、局部精修与导出。
                  </p>
                </div>
              )}

              {/* Primary CTA */}
              {configured ? (
                <div className="space-y-3">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleLogin("unified")}
                    className="group inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 text-[13.5px] font-medium text-primary-foreground transition hover:opacity-92 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {busyChannel === "unified" ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <QrCode className="h-4 w-4" />
                    )}
                    <span>{busyChannel === "unified" ? "正在跳转安全登录…" : "立即登录 / 注册"}</span>
                    {busyChannel !== "unified" && (
                      <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                    )}
                  </button>

                  {/* Quick Channel Buttons */}
                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleLogin("wechat")}
                      className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-line bg-surface text-[12px] text-ink-2 transition hover:border-line-strong hover:bg-fill-hover hover:text-ink disabled:opacity-45"
                    >
                      {busyChannel === "wechat" ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <MessageCircle className="h-3.5 w-3.5 text-jade" />
                      )}
                      微信扫码
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleLogin("phone")}
                      className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-line bg-surface text-[12px] text-ink-2 transition hover:border-line-strong hover:bg-fill-hover hover:text-ink disabled:opacity-45"
                    >
                      {busyChannel === "phone" ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Smartphone className="h-3.5 w-3.5 text-ink-2" />
                      )}
                      手机号
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleLogin("qq")}
                      className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-line bg-surface text-[12px] text-ink-2 transition hover:border-line-strong hover:bg-fill-hover hover:text-ink disabled:opacity-45"
                    >
                      {busyChannel === "qq" ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <QrCode className="h-3.5 w-3.5 text-sky-400" />
                      )}
                      QQ 登录
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={onContinueLocal}
                  className="group inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 text-[13.5px] font-medium text-primary-foreground transition hover:opacity-92"
                >
                  <ShieldCheck className="h-4 w-4" />
                  <span>以本地模式进入工作台</span>
                  <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                </button>
              )}

              {/* Error feedback with retry */}
              {error && (
                <div
                  role="alert"
                  className="mt-4 rounded-xl border border-rose-500/35 bg-rose-500/10 p-3 text-[12px] text-rose-300"
                >
                  <div className="flex items-start gap-2">
                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" />
                    <div className="min-w-0 flex-1">
                      <div className="leading-relaxed">{error}</div>
                      <div className="mt-2 flex items-center gap-2">
                        {configured && (
                          <button
                            type="button"
                            onClick={() => void handleLogin(lastChannel)}
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-400/30 bg-rose-500/15 px-2.5 py-1 text-[11px] font-medium text-rose-200 transition hover:bg-rose-500/25"
                          >
                            <RefreshCw className="h-3 w-3" />
                            重试登录
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={onContinueLocal}
                          className="rounded-lg px-2 py-1 text-[11px] text-ink-2 transition hover:bg-fill-hover hover:text-ink"
                        >
                          改用本地模式
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Value props */}
              <div className="mt-6 rounded-2xl border border-line bg-well/70 p-4">
                <div className="mb-2.5 text-[11px] font-medium tracking-wide text-muted">
                  登录账号后可获得
                </div>
                <ul className="space-y-2.5 text-[12px] text-ink-2">
                  <li className="flex items-start gap-2.5">
                    <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink" />
                    <span>
                      <strong className="font-medium text-ink">云端 AI 额度</strong> · 启用深度设计解构、多图混搭与高清生图
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <Cloud className="mt-0.5 h-3.5 w-3.5 shrink-0 text-jade" />
                    <span>
                      <strong className="font-medium text-ink">跨设备同步</strong> · 个人项目、色板与技法卡随账号保留
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <Share2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-400" />
                    <span>
                      <strong className="font-medium text-ink">在线分享与 Fork</strong> · 生成只读展示页，团队一键复用思路
                    </span>
                  </li>
                </ul>
              </div>

              {/* Local-first secondary exit (when cloud auth is configured) */}
              {configured && (
                <div className="mt-5">
                  <div className="mb-3 flex items-center gap-3 text-[11px] text-muted">
                    <span className="h-px flex-1 bg-line" />
                    <span>或直接开始</span>
                    <span className="h-px flex-1 bg-line" />
                  </div>
                  <button
                    type="button"
                    onClick={onContinueLocal}
                    className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-xl border border-line bg-surface text-[12.5px] text-ink-2 transition hover:border-line-strong hover:bg-fill-hover hover:text-ink"
                  >
                    <ShieldCheck className="h-3.5 w-3.5 text-jade" />
                    暂不登录，以本地模式进入工作台
                  </button>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer note */}
        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4 text-[11px] text-muted">
          <span>支持 PKCE 安全授权 · 退出后立即清除本地令牌</span>
          <span>本地模式无需注册</span>
        </footer>
      </main>
    </div>
  );
}
