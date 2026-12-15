import { ArrowLeft, CheckCircle2, KeyRound, Loader2, Mail, ShieldCheck } from "lucide-react";
import { useState, type FormEvent } from "react";
import {
  isSupabaseConfigured,
  sendEmailOtp,
  signInWithOAuthProvider,
  verifyEmailOtp,
  type AuthUser,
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
  const configured = isSupabaseConfigured();
  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [step, setStep] = useState<"email" | "otp">("email");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const handleSendOtp = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    const res = await sendEmailOtp(email);
    setBusy(false);
    if (res.error) {
      setError(res.error);
      return;
    }
    setStep("otp");
    setNotice(`验证码已发送至 ${email.trim()}，也可直接点击邮件内的登录链接`);
  };

  const handleVerifyOtp = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    const res = await verifyEmailOtp(email, otp);
    setBusy(false);
    if (res.error) {
      setError(res.error);
      return;
    }
    if (res.user) onSuccess(res.user);
  };

  const handleOAuth = async (provider: "github" | "google") => {
    setError(null);
    setBusy(true);
    const res = await signInWithOAuthProvider(provider);
    setBusy(false);
    if (res.error) setError(res.error);
  };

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

      <div className="altera-glass altera-tile-enter w-full max-w-[410px] rounded-[24px] border border-line p-7">
        {/* Brand header */}
        <div className="mb-6 flex flex-col items-center text-center">
          <div className="mb-3 grid h-11 w-11 place-items-center rounded-2xl border border-line bg-surface-2 shadow-sm">
            <BrandEmblem />
          </div>
          <h1 className="text-[19px] font-semibold tracking-tight text-ink">登录 Altera Studio</h1>
          <p className="mt-1 text-[12.5px] text-muted">
            使用 Supabase 账号同步云端额度与项目，未登录也可本机离线使用
          </p>
        </div>

        {!configured && (
          <div className="mb-5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-[11.5px] leading-relaxed text-amber-300">
            <div className="font-medium text-amber-200">Supabase 环境变量待配置</div>
            <p className="mt-1 text-amber-300/85">
              请参考根目录 <code className="rounded bg-black/30 px-1 py-0.5">.env.example</code>，在{" "}
              <code className="rounded bg-black/30 px-1 py-0.5">.env.local</code> 中填入{" "}
              <code className="rounded bg-black/30 px-1 py-0.5">VITE_SUPABASE_URL</code> 与{" "}
              <code className="rounded bg-black/30 px-1 py-0.5">VITE_SUPABASE_ANON_KEY</code> 并重启{" "}
              <code className="rounded bg-black/30 px-1 py-0.5">pnpm run dev</code>。
            </p>
          </div>
        )}

        {/* OAuth Quick Buttons */}
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            disabled={busy || !configured}
            onClick={() => void handleOAuth("google")}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-line bg-surface-2 text-[12.5px] font-medium text-ink hover:border-line-strong hover:bg-fill-hover disabled:cursor-not-allowed disabled:opacity-45"
          >
            <span>Google 登录</span>
          </button>
          <button
            type="button"
            disabled={busy || !configured}
            onClick={() => void handleOAuth("github")}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-line bg-surface-2 text-[12.5px] font-medium text-ink hover:border-line-strong hover:bg-fill-hover disabled:cursor-not-allowed disabled:opacity-45"
          >
            <span>GitHub 登录</span>
          </button>
        </div>

        <div className="my-5 flex items-center gap-3 text-[11px] text-muted">
          <span className="h-px flex-1 bg-line" />
          <span>或使用邮箱验证码</span>
          <span className="h-px flex-1 bg-line" />
        </div>

        {step === "email" ? (
          <form onSubmit={(e) => void handleSendOtp(e)} className="space-y-3">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-ink-2">邮箱地址</label>
              <div className="relative">
                <Mail className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@example.com"
                  className="h-10 w-full rounded-xl border border-line bg-well pr-3 pl-9 text-[13px] text-ink placeholder:text-muted/70 focus:border-accent-bright"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={busy || !configured}
              className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-primary text-[13px] font-medium text-primary-foreground hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              发送登录验证码
            </button>
          </form>
        ) : (
          <form onSubmit={(e) => void handleVerifyOtp(e)} className="space-y-3">
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label className="text-xs font-medium text-ink-2">6 位邮箱验证码</label>
                <button
                  type="button"
                  onClick={() => {
                    setStep("email");
                    setOtp("");
                    setError(null);
                  }}
                  className="text-[11px] text-accent-bright hover:underline"
                >
                  更换邮箱
                </button>
              </div>
              <div className="relative">
                <KeyRound className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted" />
                <input
                  type="text"
                  inputMode="numeric"
                  autoFocus
                  required
                  value={otp}
                  onChange={(e) => setOtp(e.target.value)}
                  placeholder="输入 6 位数字验证码"
                  className="h-10 w-full rounded-xl border border-line bg-well pr-3 pl-9 font-mono text-[14px] tracking-widest text-ink placeholder:font-sans placeholder:tracking-normal placeholder:text-muted/70 focus:border-accent-bright"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={busy}
              className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-primary text-[13px] font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
              验证并登录
            </button>
          </form>
        )}

        {notice && (
          <div className="mt-3 rounded-xl border border-jade/30 bg-jade/10 px-3 py-2 text-[11.5px] text-jade">
            {notice}
          </div>
        )}
        {error && (
          <div className="mt-3 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-[11.5px] text-rose-400">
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
