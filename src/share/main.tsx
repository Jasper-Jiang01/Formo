import { createRoot } from "react-dom/client";
import { useEffect, useState, useRef, type FormEvent } from "react";
import "../styles/tokens.css";
import { loadShare } from "../core/shareApi.ts";
import { directionLabel } from "../core/explorationSettings.ts";
import { Comparison } from "./Comparison.tsx";
import { TrajectoryReplay } from "./TrajectoryReplay.tsx";
import { renderExample, sampleCopy, type PosterCopy } from "./renderExample.ts";
import { guestQuote, planGuestPosters } from "./guestPlan.ts";

type Example = Awaited<ReturnType<typeof loadShare>>;
const fields = [
  ["title", "标题", 64], ["sub", "时间或说明", 120], ["badge", "角标", 16], ["cta", "按钮文字", 24],
] as const;
const primary = "rounded-xl bg-primary px-5 py-3 text-sm font-medium text-primary-foreground disabled:opacity-50";
const secondary = "rounded-xl border border-line-strong px-4 py-3 text-sm text-ink-2 hover:bg-fill-hover disabled:opacity-50";

function GuestView({ example }: { example: Example }) {
  const { recipe } = example;
  const [copy, setCopy] = useState<PosterCopy>({ title: "", sub: "", badge: "", cta: "" });
  const [editing, setEditing] = useState(false);
  const [changed, setChanged] = useState(false);
  const [result, setResult] = useState<{
    artworks: ReturnType<typeof renderExample>; model?: string; notes?: string[];
  }>();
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
    try { setResult({ artworks: renderExample(recipe, copy) }); setChanged(false); }
    catch (e) { setError((e as Error).message); }
  }
  async function prepare() {
    setBusy(true);
    setError("");
    try { setApproval(await guestQuote()); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  async function confirm() {
    if (!approval || request.current || !copy.title.trim()) return;
    const controller = new AbortController();
    request.current = controller;
    setApproval(undefined);
    setBusy(true);
    try {
      const next = await planGuestPosters(recipe, copy, approval.config, controller.signal);
      if (!controller.signal.aborted) { setResult(next); setChanged(false); }
    } catch (e) {
      if (!controller.signal.aborted) setError("平台排版失败，未自动重试。" + (e as Error).message);
    } finally { request.current = null; setBusy(false); }
  }

  return <main className="mx-auto max-w-6xl px-5 py-10 sm:px-10">
    <header className="mb-8 flex flex-wrap items-center justify-between gap-3 text-sm">
      <strong className="text-base">Formo　<span className="font-normal text-muted">只读示例</span></strong>
      <span className="text-muted">{new Date(example.expiresAt).toLocaleDateString()} 到期</span>
    </header>
    <h1 className="text-3xl font-semibold tracking-tight">{result ? "我的海报副本" : "设计思考轨迹与方向对比"}</h1>
    <p className="mb-6 mt-3 text-sm leading-6 text-ink-2">
      保留分享者的发散步骤、版式骨架与配色规律，原图与私密文案已自动脱敏。你可以回放思考过程，或一键 Fork 思路到自己的画布。
    </p>
    <TrajectoryReplay recipe={recipe} />
    {recipe.mode === "visual" ? (
      <div className="mb-7 flex flex-wrap items-center gap-3">
        <a
          href={`./#/fork/${example.id}`}
          className={primary + " inline-flex items-center"}
        >
          Fork 这个思路到我的画布
        </a>
        <span className="text-xs text-muted">
          纯视觉轨迹不包含原作者图片，Fork 后拖入你自己的参考图即可按相同思路发散
        </span>
      </div>
    ) : !editing ? <div className="mb-7 flex flex-wrap items-center gap-3">
      <a
        href={`./#/fork/${example.id}`}
        className={primary + " inline-flex items-center"}
      >
        Fork 这个思路到我的画布
      </a>
      <button className={secondary} onClick={() => setEditing(true)}>
        在当前页换字试一次
      </button>
    </div> : <form onSubmit={local} className="mb-6 rounded-2xl border border-line bg-surface p-5">
      <fieldset disabled={busy} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {fields.map(([key, label, max]) =>
          <label key={key} className="text-xs text-ink-2">{label}{key === "title" && "（必填）"}
            <input type="text" maxLength={max} autoFocus={key === "title"} required={key === "title"}
              className="mt-2 block w-full rounded-xl border border-line bg-well p-2.5 text-sm text-ink"
              value={copy[key]} placeholder={sampleCopy[key]} onChange={(e) => {
                setCopy({ ...copy, [key]: e.target.value });
                setChanged(true);
                setApproval(undefined); setError("");
              }} />
          </label>)}
      </fieldset>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button className={primary} disabled={busy || !copy.title.trim()}>本机换字重跑 · 免费</button>
        <button className={secondary} type="button" disabled={busy || !copy.title.trim()} onClick={() => void prepare()}>
          查看智能排版用量
        </button>
        <button type="button" className="text-sm text-muted" disabled={busy} onClick={() => {
          setResult(undefined); setEditing(false); setError(""); setApproval(undefined);
        }}>返回原示例</button>
      </div>
      {approval && <section className="mt-4 rounded-xl bg-well p-4 text-sm">
        <p>{approval.label} · 使用访客额度</p>
        <p className="my-2 text-ink-2">仅发送上方新文案和可用版式，由模型建议排列和理由。确认后可能消耗积分。</p>
        <button type="button" className={primary} onClick={() => void confirm()}>确认使用模型</button>
        <button type="button" className="ml-4" onClick={() => setApproval(undefined)}>取消</button>
      </section>}
      {busy && <p className="mt-3 text-sm" role="status">处理中…</p>}
      {error && <p className="mt-3 text-sm" role="alert">{error}</p>}
    </form>}
    {result && <p className="mb-3 text-sm text-jade">{result.model ? "智能排版 · " + result.model : "本机排版 · 未调用模型"}</p>}
    {result && changed && <p role="status" className="mb-3 text-sm text-ink-2">
      文案已修改，下方仍是上次结果。请重新排版后再下载新版。
    </p>}
    {recipe.mode !== "visual" && (
      <Comparison recipe={recipe} artworks={result?.artworks ?? renderExample(recipe, sampleCopy)} downloadable={!!result} />
    )}
    {result?.notes?.map((note, i) => <p className="mt-3 text-sm text-ink-2" key={i}>{directionLabel(i)}　{note}</p>)}
  </main>;
}

function SharedPage({ id }: { id: string }) {
  const [example, setExample] = useState<Example>();
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    loadShare(id, controller.signal).then(setExample).catch((e) => {
      if (!controller.signal.aborted) setError(e instanceof SyntaxError ? "分享服务不可用" : e.message);
    });
    return () => controller.abort();
  }, [id]);
  if (example) return <GuestView example={example} />;
  return <main className="grid min-h-dvh place-content-center gap-4 text-center">
    <h1 className="text-xl font-medium">Formo · 只读示例</h1>
    <p role="status" className="text-sm text-ink-2">{error || "正在读取示例…"}</p>
    {error && <button className={secondary} onClick={() => location.reload()}>重试</button>}
  </main>;
}

const root = createRoot(document.getElementById("root")!);
function openExample() {
  const id = location.hash.slice(1);
  root.render(<SharedPage key={id} id={id} />);
}
window.addEventListener("hashchange", openExample);
openExample();
