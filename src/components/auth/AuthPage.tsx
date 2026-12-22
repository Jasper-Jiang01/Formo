import {
  type AuthUser,
  handleOidcCallback,
  hasOidcCallbackParams,
  isAuthConfigured,
  type OidcLoginChannel,
  startOidcLogin,
} from "@core/auth.ts";
import {
  ArrowLeft,
  ArrowRight,
  CircleHelp,
  Clock3,
  Cloud,
  HardDrive,
  KeyRound,
  Layers,
  Loader2,
  Monitor,
  RefreshCw,
  ScanLine,
  ShieldCheck,
  Smartphone,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { FormoKineticMark } from "@/components/ui/AlteraLogoLoader.tsx";
import { FormoLogo } from "@/components/ui/FormoLogo.tsx";
import "./auth.css";

interface AuthPageProps {
  onSuccess: (user: AuthUser) => void;
  onContinueLocal: () => void;
}

const channels = [
  { channel: "wechat", label: "微信扫码" },
  { channel: "phone", label: "手机号" },
  { channel: "qq", label: "QQ 登录" },
] as const;

function AuthArtwork() {
  const art = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = art.current;
    if (!el) return;
    const motion = window.matchMedia(
      "(min-width: 851px) and (hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)",
    );
    const reset = () => {
      el.style.removeProperty("--pointer-x");
      el.style.removeProperty("--pointer-y");
    };
    const follow = (event: PointerEvent) => {
      if (!motion.matches || event.pointerType !== "mouse") return;
      const rect = el.getBoundingClientRect();
      el.style.setProperty(
        "--pointer-x",
        String((2 * (event.clientX - rect.left)) / rect.width - 1),
      );
      el.style.setProperty(
        "--pointer-y",
        String((2 * (event.clientY - rect.top)) / rect.height - 1),
      );
    };
    el.addEventListener("pointermove", follow);
    el.addEventListener("pointerleave", reset);
    el.addEventListener("pointercancel", reset);
    window.addEventListener("blur", reset);
    motion.addEventListener("change", reset);
    return () => {
      el.removeEventListener("pointermove", follow);
      el.removeEventListener("pointerleave", reset);
      el.removeEventListener("pointercancel", reset);
      window.removeEventListener("blur", reset);
      motion.removeEventListener("change", reset);
    };
  }, []);

  return (
    <div className="auth-showcase" aria-hidden="true">
      <div className="auth-art" ref={art}>
        <div className="auth-sculpture">
          <picture>
            <source media="(max-width: 850px)" srcSet="/auth/formo-materials-wide.jpg" />
            <img src="/auth/formo-materials.jpg" alt="" draggable={false} fetchPriority="high" />
          </picture>
          <span className="auth-petal" />
          <span className="auth-glass" />
          <span className="auth-fiber" />
        </div>
      </div>
    </div>
  );
}

function AuthIcon({ name }: { name: "wechat" | "qq" | "expired" | "network" }) {
  return (
    <picture>
      <source media="(max-width: 850px)" srcSet={"/auth/" + name + "-mobile.svg"} />
      <img className="auth-icon" src={"/auth/" + name + ".svg"} alt="" draggable={false} />
    </picture>
  );
}

const screens = {
  login: ["欢迎来到 Formo", "请先注册或登录账号，进入工作台开始创作。"],
  callback: ["正在登录", "正在确认你的身份，完成后会自动进入工作台。"],
  help: ["登录遇到问题？", "试试以下方法，或切换其他登录方式。"],
  local: ["当前未配置账号服务", "请联系管理员配置登录服务后使用。"],
  expired: ["登录链接已过期", "请重新登录以进入工作台。"],
  cancelled: ["已取消登录", "请先完成注册或登录，才能进入工作台。"],
  network: ["暂时无法连接", "请检查网络后重试登录。"],
  error: ["登录未完成", "请重新登录，或选择其他登录方式。"],
};
type View = keyof typeof screens;

const guides = {
  help: [
    [
      ScanLine,
      "扫码没有反应",
      "请用微信扫一扫，扫码后在手机上确认。",
      "微信无法登录",
      "确认微信已登录，也可以换用手机号。",
    ],
    [Clock3, "链接已过期", "回到登录页，重新选择登录方式。"],
    [KeyRound, "没有收到验证码", "核对手机号和拦截短信，稍后再试。"],
  ],
  local: [
    [Layers, "可直接使用", "拆解参考图、混搭素材、排版和导出。"],
    [HardDrive, "项目保存在当前浏览器", "清除浏览器数据前，请先导出项目。"],
    [Cloud, "需要云端功能？", "登录后可使用云端生图和视觉分析。"],
  ],
} as const;

function ResponsiveText({ desktop, mobile }: { desktop: string; mobile?: string }) {
  if (!mobile) return desktop;
  return (
    <>
      <span className="auth-desktop">{desktop}</span>
      <span className="auth-mobile">{mobile}</span>
    </>
  );
}

function AuthGuide({ view }: { view: "help" | "local" }) {
  return (
    <ul className="auth-guide">
      {guides[view].map(([Icon, label, text, mobileLabel, mobileText]) => (
        <li key={label}>
          <span className="auth-badge">
            <Icon aria-hidden="true" />
          </span>
          <div>
            <h2>
              <ResponsiveText desktop={label} mobile={mobileLabel} />
            </h2>
            <p>
              <ResponsiveText desktop={text} mobile={mobileText} />
            </p>
          </div>
        </li>
      ))}
    </ul>
  );
}

function failureView({
  errorCode,
  error,
  retryChannel,
}: Awaited<ReturnType<typeof startOidcLogin>>): View {
  const reason = [errorCode, error].join(" ");
  if (/过期|已失效|校验超时|expired|invalid_grant/i.test(reason)) return "expired";
  if (/cancel|取消|access_denied|user_denied/i.test(reason)) return "cancelled";
  if (retryChannel || /network|timeout|temporarily_unavailable|server_error|网络/i.test(reason))
    return "network";
  return "error";
}

export function AuthPage({ onSuccess, onContinueLocal }: AuthPageProps) {
  const configured = isAuthConfigured();
  const initialView = configured ? "login" : "local";
  const [view, setView] = useState<View>(() =>
    hasOidcCallbackParams() ? "callback" : initialView,
  );
  const [busyChannel, setBusyChannel] = useState<OidcLoginChannel | null>(null);
  const retryChannel = useRef<OidcLoginChannel>("unified");
  const request = useRef<AbortController | null>(null);
  const page = useRef<HTMLDivElement>(null);

  useEffect(() => () => request.current?.abort(), []);
  const focusHeading = useCallback((node: HTMLHeadingElement | null) => {
    if (!node) return;
    page.current?.scrollTo(0, 0);
    node.focus({ preventScroll: true });
  }, []);

  // Keep the same exchange when StrictMode replays the effect after URL cleanup.
  const exchange = useRef<AbortController | null>(null);
  const callback = useRef<ReturnType<typeof handleOidcCallback> | null>(null);
  useEffect(() => {
    if (view !== "callback") return;
    exchange.current ??= new AbortController();
    callback.current ??= handleOidcCallback(exchange.current.signal);
    let cancelled = false;
    void callback.current.then((res) => {
      if (cancelled || exchange.current?.signal.aborted) return;
      if (res.user) {
        onSuccess(res.user);
        return;
      }
      retryChannel.current = res.retryChannel ?? "unified";
      setView(res.error ? failureView(res) : initialView);
    });
    return () => {
      cancelled = true;
    };
  }, [onSuccess, view, initialView]);

  async function handleLogin(channel: OidcLoginChannel) {
    const controller = new AbortController();
    request.current = controller;
    retryChannel.current = channel;
    setBusyChannel(channel);
    const result = await startOidcLogin(channel, controller.signal);
    if (!controller.signal.aborted && result.error) {
      setBusyChannel(null);
      setView(failureView(result));
    }
  }

  function backToLogin() {
    if (view === "callback") {
      exchange.current?.abort();
      window.history.replaceState(null, "", "#/login");
    }
    setView(initialView);
  }

  function returnToWorkspace() {
    exchange.current?.abort();
    request.current?.abort();
    onContinueLocal();
  }

  const busy = busyChannel !== null;
  const guide = view === "help" || view === "local";
  const failed = !guide && view !== "login" && view !== "callback";
  const showHelp = configured && view !== "help" && view !== "callback";
  const [title, description] = screens[view];
  const spinner = <Loader2 className="motion-safe:animate-spin" aria-hidden="true" />;

  return (
    <div className="auth-page" ref={page}>
      <div className="auth-layout">
        <header className="auth-header">
          <button
            type="button"
            className="auth-brand"
            aria-label="Formo 工作台"
            onClick={returnToWorkspace}
          >
            <FormoLogo decorative className="auth-logo" />
          </button>
          <button type="button" className="auth-link" onClick={returnToWorkspace}>
            <ArrowLeft aria-hidden="true" />
            {configured ? "返回官网" : "返回工作台"}
          </button>
        </header>
        <AuthArtwork />
        <main className="auth-body" key={view} data-view={view}>
          {(failed || view === "callback") && (
            <div className="auth-ring" aria-hidden="true">
              <div className="auth-disc">
                {view === "callback" ? (
                  <FormoKineticMark className="auth-mark" />
                ) : view === "network" || view === "expired" ? (
                  <AuthIcon name={view} />
                ) : (
                  <KeyRound />
                )}
              </div>
            </div>
          )}
          <div className="auth-heading" role={failed ? "alert" : undefined}>
            <h1 ref={focusHeading} tabIndex={-1}>
              {title}
            </h1>
            <p>
              {view === "local" && !configured
                ? "当前环境尚未开放在线账号服务，你仍可在本机创作。"
                : description}
            </p>
          </div>
          {guide && <AuthGuide view={view} />}
          <div className="auth-actions" aria-busy={busy}>
            {view === "login" && (
              <>
                <button
                  type="button"
                  className="studio-action studio-primary"
                  disabled={busy}
                  onClick={() => void handleLogin("unified")}
                >
                  {busyChannel === "unified" ? (
                    <>正在跳转登录{spinner}</>
                  ) : (
                    <>
                      登录 / 注册
                      <ArrowRight aria-hidden="true" />
                    </>
                  )}
                </button>
                <div className="auth-divider">快捷登录</div>
                <div className="auth-channels">
                  {channels.map(({ channel, label }) => (
                    <button
                      key={channel}
                      type="button"
                      className="studio-action"
                      disabled={busy}
                      onClick={() => void handleLogin(channel)}
                    >
                      {busyChannel === channel ? (
                        spinner
                      ) : channel === "phone" ? (
                        <Smartphone aria-hidden="true" />
                      ) : (
                        <AuthIcon name={channel} />
                      )}
                      <ResponsiveText
                        desktop={label}
                        mobile={channel === "wechat" ? "微信登录" : undefined}
                      />
                    </button>
                  ))}
                </div>
              </>
            )}
            {view === "callback" && (
              <div className="auth-progress">
                <progress className="sr-only" aria-label="正在登录" />
              </div>
            )}
            {failed && configured && (
              <button
                type="button"
                className="studio-action studio-primary"
                disabled={busy}
                onClick={
                  view === "network" ? () => void handleLogin(retryChannel.current) : backToLogin
                }
              >
                {view === "cancelled" ? (
                  <>
                    选择其他登录方式
                    <ArrowRight aria-hidden="true" />
                  </>
                ) : (
                  <>
                    {view === "network" ? "重试" : "重新登录"}
                    {busy ? spinner : <RefreshCw aria-hidden="true" />}
                  </>
                )}
              </button>
            )}
            {view === "help" && (
              <button type="button" className="studio-action studio-primary" onClick={backToLogin}>
                返回登录
              </button>
            )}
            {view === "local" && (
              <button
                type="button"
                className="studio-action studio-primary"
                onClick={returnToWorkspace}
              >
                进入本机工作台
                <ArrowRight aria-hidden="true" />
              </button>
            )}
            {!configured && (view === "help" || view === "expired" || view === "error") && (
              <button type="button" className="auth-link" onClick={() => setView("local")}>
                <Monitor aria-hidden="true" />
                查看本机模式
              </button>
            )}
            {!configured && (view === "cancelled" || view === "network") && (
              <button type="button" className="auth-link" onClick={returnToWorkspace}>
                <Monitor aria-hidden="true" />
                以本机模式继续
              </button>
            )}
            {(view === "callback" || (configured && view === "local")) && (
              <button type="button" className="auth-link" onClick={backToLogin}>
                <ArrowLeft aria-hidden="true" />
                返回登录
              </button>
            )}
          </div>
        </main>
        <footer className="auth-privacy">
          <p>
            <ShieldCheck aria-hidden="true" />
            <a href="/beta-terms.html" target="_blank" rel="noopener noreferrer" className="underline-offset-4 hover:underline">
              <ResponsiveText desktop="项目保存在当前浏览器 · 内测与隐私说明" mobile="内测与隐私说明" />
            </a>
          </p>
          {showHelp && (
            <button
              type="button"
              className="auth-link"
              disabled={busy}
              onClick={() => setView("help")}
            >
              <CircleHelp aria-hidden="true" />
              登录帮助
            </button>
          )}
        </footer>
      </div>
    </div>
  );
}
