import {
  ArrowLeft,
  Loader2,
  MessageCircle,
  QrCode,
  ShieldCheck,
  Smartphone,
} from "lucide-react";
import { useEffect, useState } from "react";
import {
  getAuthConfig,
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

function BrandEmblem() {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className="h-5 w-5 text-ink">
      <circle cx="10" cy="5.5" r="2.75" fill="currentColor" opacity="0.95" />
      <circle cx="14.5" cy="10" r="2.75" fill="currentColor" opacity="0.72" />
      <circle cx="10" cy="14.5" r="2.75" fill="currentColor" opacity="0.95" />
      <circle cx="5.5" cy="10" r="2.75" fill="currentColor" opacity="0.72" />
    </svg>
  );
}

export function AuthPage({ onSuccess, onContinueLocal }: AuthPageProps) {
  const configured = isAuthConfigured();
  const config = getAuthConfig();
  const [busyChannel, setBusyChannel] = useState<OidcLoginChannel | "callback" | null>(
    hasOidcCallbackParams() ? "callback" : null,
  );
  const [error, setError] = useState<string | null>(null);

  const callbackUrl =
    config?.redirectUri ||
    (typeof window !== "undefined" ? `${window.location.origin}/` : "http://127.0.0.1:5179/");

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
    setBusyChannel(channel);
    const res = await startOidcLogin(channel);
    if (res.error) {
      setBusyChannel(null);
      setError(res.error);
    }
  };

  const busy = busyChannel !== null;

  return (
    <div className="altera-grid relative flex min-h-screen w-screen flex-col items-center justify-center overflow-y-auto px-4 py-10 text-ink">
      {/* Top-left return to workspace */}
      <button
        type="button"
        onClick={onContinueLocal}
        className="fixed top-4 left-4 inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface/80 px-3 py-1.5 text-xs text-ink-2 backdrop-blur-md hover:border-line-strong hover:text-ink"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        返回工作台
      </button>

      <div className="altera-glass altera-tile-enter w-full max-w-[420px] rounded-[24px] border border-line p-7">
        {/* Brand header */}
        <div className="mb-6 flex flex-col items-center text-center">
          <div className="mb-3 grid h-11 w-11 place-items-center rounded-2xl border border-line bg-surface-2 shadow-sm">
            <BrandEmblem />
          </div>
          <h1 className="text-[19px] font-semibold tracking-tight text-ink">登录 Altera Studio</h1>
          <p className="mt-1 text-[12.5px] text-muted">
            支持微信扫码、手机号与 QQ 登录（Authing 统一认证），未登录也可本机离线使用
          </p>
        </div>

        {!configured && (
          <div className="mb-5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-[11.5px] leading-relaxed text-amber-300">
            <div className="font-medium text-amber-200">Authing OIDC 环境变量待配置</div>
            <p className="mt-1 text-amber-300/85">
              请在根目录 <code className="rounded bg-black/30 px-1 py-0.5">.env.local</code> 中填入{" "}
              <code className="rounded bg-black/30 px-1 py-0.5">VITE_AUTHING_ISSUER</code> 与{" "}
              <code className="rounded bg-black/30 px-1 py-0.5">VITE_AUTHING_CLIENT_ID</code>，
              并在 Authing 控制台「登录回调 URL」添加{" "}
              <code className="rounded bg-black/30 px-1 py-0.5">{callbackUrl}</code>，重启{" "}
              <code className="rounded bg-black/30 px-1 py-0.5">npm run dev</code> 即可启用。
            </p>
          </div>
        )}

        {busyChannel === "callback" ? (
          <div className="flex flex-col items-center justify-center gap-2.5 py-8 text-xs text-ink-2">
            <Loader2 className="h-5 w-5 animate-spin text-accent-bright" />
            <span>正在校验登录凭证并同步会话…</span>
          </div>
        ) : (
          <>
            {/* Primary unified OIDC button */}
            <button
              type="button"
              disabled={busy || !configured}
              onClick={() => void handleLogin("unified")}
              className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary text-[13.5px] font-medium text-primary-foreground hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45"
            >
              {busyChannel === "unified" ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <QrCode className="h-4 w-4" />
              )}
              微信扫码 / 手机号 / QQ 登录
            </button>

            <div className="my-5 flex items-center gap-3 text-[11px] text-muted">
              <span className="h-px flex-1 bg-line" />
              <span>或直接选择登录方式</span>
              <span className="h-px flex-1 bg-line" />
            </div>

            {/* Channel quick buttons */}
            <div className="grid grid-cols-3 gap-2.5">
              <button
                type="button"
                disabled={busy || !configured}
                onClick={() => void handleLogin("wechat")}
                className="inline-flex h-11 flex-col items-center justify-center gap-0.5 rounded-xl border border-line bg-surface-2 text-[11.5px] font-medium text-ink hover:border-line-strong hover:bg-fill-hover disabled:cursor-not-allowed disabled:opacity-45"
              >
                {busyChannel === "wechat" ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <QrCode className="h-3.5 w-3.5 text-jade" />
                )}
                <span>微信扫码</span>
              </button>
              <button
                type="button"
                disabled={busy || !configured}
                onClick={() => void handleLogin("phone")}
                className="inline-flex h-11 flex-col items-center justify-center gap-0.5 rounded-xl border border-line bg-surface-2 text-[11.5px] font-medium text-ink hover:border-line-strong hover:bg-fill-hover disabled:cursor-not-allowed disabled:opacity-45"
              >
                {busyChannel === "phone" ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Smartphone className="h-3.5 w-3.5 text-accent-bright" />
                )}
                <span>手机号</span>
              </button>
              <button
                type="button"
                disabled={busy || !configured}
                onClick={() => void handleLogin("qq")}
                className="inline-flex h-11 flex-col items-center justify-center gap-0.5 rounded-xl border border-line bg-surface-2 text-[11.5px] font-medium text-ink hover:border-line-strong hover:bg-fill-hover disabled:cursor-not-allowed disabled:opacity-45"
              >
                {busyChannel === "qq" ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <MessageCircle className="h-3.5 w-3.5 text-sky-400" />
                )}
                <span>QQ 登录</span>
              </button>
            </div>
          </>
        )}

        {error && (
          <div className="mt-4 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-[11.5px] text-rose-400">
            {error}
          </div>
        )}

        <div className="mt-6 border-t border-line pt-4">
          <button
            type="button"
            onClick={onContinueLocal}
            className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-xl border border-line bg-well text-[12.5px] text-ink-2 hover:border-line-strong hover:text-ink"
          >
            <ShieldCheck className="h-3.5 w-3.5 text-jade" />
            暂不登录，以本地模式进入工作台
          </button>
        </div>
      </div>
    </div>
  );
}
