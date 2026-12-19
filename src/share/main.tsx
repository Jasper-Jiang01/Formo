import { creditShortfall } from "@core/platform.ts";
import { CreditDialog, CreditShortfallHost } from "@/components/ui/CreditDialog.tsx";
import { FormoLogo } from "@/components/ui/FormoLogo.tsx";
import { createRoot } from "react-dom/client";
import { lazy, Suspense, useEffect, useState, useRef, type FormEvent } from "react";
import "../styles/tokens.css";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogClose,
} from "../components/ui/dialog.tsx";
import { renderArtworkSvg } from "../core/posterSvg.ts";
import { Link2, Copy } from "lucide-react";
import { loadShare } from "../core/shareApi.ts";
import { directionLabel } from "../core/explorationSettings.ts";
import { Comparison } from "./Comparison.tsx";
import { TrajectoryReplay } from "./TrajectoryReplay.tsx";
import { renderExample, sampleCopy, type PosterCopy } from "./renderExample.ts";
import { guestQuote, planGuestPosters } from "./guestPlan.ts";

type Example = Awaited<ReturnType<typeof loadShare>>;
const fields = [
  ["title", "标题", 64],
  ["sub", "时间或说明", 120],
  ["badge", "角标", 16],
  ["cta", "按钮文字", 24],
] as const;
const primary =
  "rounded-xl bg-primary px-5 py-3 text-sm font-medium text-primary-foreground disabled:opacity-50";
const secondary =
  "rounded-xl border border-line-strong px-4 py-3 text-sm text-ink-2 hover:bg-fill-hover disabled:opacity-50";

function CopyDialog({ example, onClose }: { example: Example; onClose: () => void }) {
  const [name, setName] = useState("设计思路 · 副本");
  const [error, setError] = useState("");
  const { recipe } = example;
  function create(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) return;
    try {
      // Keep the private name out of shared URLs and API payloads.
      sessionStorage.setItem("altera_fork_name_" + example.id, name.trim());
      location.assign("./#/fork/" + example.id);
    } catch {
      setError("无法暂存项目名称，请允许当前站点使用浏览器存储。");
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent size="lg" className="overflow-y-auto">
        <DialogTitle className="flex items-center gap-2 border-b border-line pb-5">
          <Copy size={18} />
          复用到新项目
        </DialogTitle>
        <div className="my-7 flex flex-wrap items-center gap-3">
          {recipe.mode === "visual"
            ? recipe.directions.map((d, i) => (
                <div key={i} className="flex h-24 w-20 overflow-hidden rounded-xl">
                  {[d.bg, d.fg, d.accent].map((c, j) => (
                    <span className="flex-1" key={j} style={{ backgroundColor: c }} />
                  ))}
                </div>
              ))
            : renderExample(recipe, sampleCopy).map((art, i) => (
                <img
                  key={i}
                  alt={"示例方向 " + directionLabel(i)}
                  className="w-[19%] rounded-lg"
                  src={
                    "data:image/svg+xml;charset=utf-8," + encodeURIComponent(renderArtworkSvg(art))
                  }
                />
              ))}
          <DialogDescription className="min-w-32 flex-1 leading-6">
            保留配色、版式与探索步骤。原图与私人文案不会复制。
          </DialogDescription>
        </div>
        <form onSubmit={create}>
          <label className="block text-sm text-ink-2">
            项目名称
            <input
              required
              maxLength={64}
              className="mt-3 block w-full rounded-xl border border-line bg-well p-3 text-ink"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          {error && (
            <p role="alert" className="mt-3 text-sm text-rose-400">
              {error}
            </p>
          )}
          <div className="mt-6 flex justify-end gap-3 border-t border-line pt-5">
            <DialogClose type="button" className={secondary}>
              取消
            </DialogClose>
            <button type="submit" disabled={!name.trim()} className={primary}>
              创建副本
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const GuestCreditCenter = lazy(() => import("./GuestCreditCenter.tsx"));

function GuestView({ example }: { example: Example }) {
  const { recipe } = example;
  const [copy, setCopy] = useState<PosterCopy>({ title: "", sub: "", badge: "", cta: "" });
  const [copyOpen, setCopyOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [changed, setChanged] = useState(false);
  const [result, setResult] = useState<{
    artworks: ReturnType<typeof renderExample>;
    model?: string;
    notes?: string[];
  }>();
  const [recharge, setRecharge] = useState(false);
  const openCreditPacks = () => setRecharge(true);
  const [approval, setApproval] = useState<Awaited<ReturnType<typeof guestQuote>>>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  function local(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setApproval(undefined);
    setError("");
    try {
      setResult({ artworks: renderExample(recipe, copy) });
      setChanged(false);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function prepare() {
    setBusy(true);
    setError("");
    try {
      setApproval(await guestQuote());
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function confirm() {
    if (!approval || request.current || !copy.title.trim() || creditShortfall(approval.cost, approval.available)) return;
    const controller = new AbortController();
    request.current = controller;
    setApproval(undefined);
    setBusy(true);
    try {
      const next = await planGuestPosters(recipe, copy, approval.config, controller.signal);
      if (!controller.signal.aborted) {
        setResult(next);
        setChanged(false);
      }
    } catch (e) {
      if (!controller.signal.aborted) setError("平台排版失败，未自动重试。" + (e as Error).message);
    } finally {
      request.current = null;
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto h-dvh overflow-y-auto max-w-[1536px] px-5 py-10 sm:px-12">
      <header className="mb-12 flex flex-wrap items-center justify-between gap-3 border-b border-line pb-7 text-sm">
        <strong className="flex items-center gap-3 text-base">
          <FormoLogo />
          <span className="font-normal text-muted">只读示例</span>
        </strong>
        <div className="flex flex-wrap items-center gap-4">
          <span className="text-muted">
            {new Date(example.expiresAt).toLocaleDateString()} 到期
          </span>
          <button
            className={primary + " flex items-center gap-2"}
            onClick={() => setCopyOpen(true)}
          >
            <Copy size={16} />
            复制到我的工作台
          </button>
        </div>
        {copyOpen && <CopyDialog example={example} onClose={() => setCopyOpen(false)} />}
      </header>
      <h1 className="text-3xl lg:text-[40px] font-medium tracking-tight">
        {result ? "我的海报副本" : "设计思路与方向对比"}
      </h1>
      <p className="mb-6 mt-3 text-sm leading-6 text-ink-2">
        保留分享者的发散步骤、版式骨架与配色规律，原图与私密文案已自动脱敏。可以回放设计步骤，或复制到自己的工作台。
      </p>
      {recipe.mode === "visual" && <TrajectoryReplay recipe={recipe} />}
      {editing && (
        <form onSubmit={local} className="mb-6 rounded-2xl border border-line bg-surface p-5">
          <fieldset disabled={busy} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {fields.map(([key, label, max]) => (
              <label key={key} className="text-xs text-ink-2">
                {label}
                {key === "title" && "（必填）"}
                <input
                  type="text"
                  maxLength={max}
                  autoFocus={key === "title"}
                  required={key === "title"}
                  className="mt-2 block w-full rounded-xl border border-line bg-well p-2.5 text-sm text-ink"
                  value={copy[key]}
                  placeholder={sampleCopy[key]}
                  onChange={(e) => {
                    setCopy({ ...copy, [key]: e.target.value });
                    setChanged(true);
                    setApproval(undefined);
                    setError("");
                  }}
                />
              </label>
            ))}
          </fieldset>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button className={primary} disabled={busy || !copy.title.trim()}>
              本机换字重跑 · 免费
            </button>
            <button
              className={secondary}
              type="button"
              disabled={busy || !copy.title.trim()}
              onClick={() => void prepare()}
            >
              查看智能排版用量
            </button>
            <button
              type="button"
              className="text-sm text-muted"
              disabled={busy}
              onClick={() => {
                setResult(undefined);
                setEditing(false);
                setError("");
                setApproval(undefined);
              }}
            >
              返回原示例
            </button>
          </div>
          {approval && (
            <CreditDialog
              title="智能排版"
              description="仅发送新文案和可用版式，使用访客积分"
              model={approval.label}
              available={approval.available}
              onRecharge={openCreditPacks}
              cost={approval.cost}
              confirmLabel="确认排版"
              onConfirm={() => void confirm()}
              onCancel={() => setApproval(undefined)}
            />
          )}
          {busy && (
            <p className="mt-3 text-sm" role="status">
              处理中…
            </p>
          )}
          {error && (
            <p className="mt-3 text-sm" role="alert">
              {error}
            </p>
          )}
        </form>
      )}
      {result && (
        <p className="mb-3 text-sm text-jade">
          {result.model ? "智能排版 · " + result.model : "本机排版 · 未调用模型"}
        </p>
      )}
      {result && changed && (
        <p role="status" className="mb-3 text-sm text-ink-2">
          文案已修改，下方仍是上次结果。请重新排版后再下载新版。
        </p>
      )}
      {recipe.mode !== "visual" && (
        <Comparison
          recipe={recipe}
          artworks={result?.artworks ?? renderExample(recipe, sampleCopy)}
          downloadable={!!result}
        />
      )}
      {result?.notes?.map((note, i) => (
        <p className="mt-3 text-sm text-ink-2" key={i}>
          {directionLabel(i)}　{note}
        </p>
      ))}
      <div className="mt-7 flex flex-wrap items-start justify-between gap-4">
        {recipe.mode !== "visual" && !editing && (
          <button className={secondary} onClick={() => setEditing(true)}>
            在当前页换字试一次
          </button>
        )}
        {recipe.mode === "visual" && (
          <p className="text-sm text-muted">复制后可拖入自己的参考图，重用相同的探索步骤。</p>
        )}
        <a href={`./#/fork/${example.id}`} className={secondary}>
          一键复用思路
        </a>
      </div>
      {recipe.mode !== "visual" && (
        <details className="mt-6">
          <summary className="mb-4 cursor-pointer text-sm text-ink-2">回放设计步骤</summary>
          <TrajectoryReplay recipe={recipe} />
        </details>
      )}
      <CreditShortfallHost onRecharge={openCreditPacks} />
      {recharge && (
        <Suspense fallback={null}>
          <GuestCreditCenter onClose={() => setRecharge(false)} />
        </Suspense>
      )}
    </main>
  );
}

function SharedPage({ id }: { id: string }) {
  const [example, setExample] = useState<Example>();
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    loadShare(id, controller.signal)
      .then(setExample)
      .catch((e) => {
        if (!controller.signal.aborted)
          setError(e instanceof SyntaxError ? "分享服务不可用" : e.message);
      });
    return () => controller.abort();
  }, [id]);
  if (example) return <GuestView example={example} />;
  return (
    <main className="grid min-h-dvh place-content-center gap-4 text-center">
      <strong className="absolute left-8 top-8 flex gap-2">
        <FormoLogo />
      </strong>
      <Link2 size={36} className="mx-auto mb-4 text-muted" />
      <h1 className="text-3xl font-medium">{error ? "无法打开分享链接" : "Formo · 只读示例"}</h1>
      <p role="status" className="text-sm text-ink-2">
        {error || "正在读取示例…"}
      </p>
      {error && (
        <div className="mt-5 flex items-center justify-center gap-4">
          <button className={secondary} onClick={() => location.reload()}>
            重试
          </button>
          <a href="./" className={primary}>
            返回工作台
          </a>
        </div>
      )}
    </main>
  );
}

const root = createRoot(document.getElementById("root")!);
function openExample() {
  const id = location.hash.slice(1);
  root.render(<SharedPage key={id} id={id} />);
}
window.addEventListener("hashchange", openExample);
openExample();
