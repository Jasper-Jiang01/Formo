import * as Dialog from "@radix-ui/react-dialog";
import { useEffect, useState } from "react";
import { useCanvasStore } from "@/store/canvasStore.ts";
import { buildShareSnapshot } from "@/store/shareSnapshot.ts";
import { listShares, publishShare, revokeShare, shareUrl } from "@core/shareApi.ts";
import type { ShareRecord } from "@core/shareContract.ts";
import { Comparison } from "@/share/Comparison.tsx";
import { TrajectoryReplay } from "@/share/TrajectoryReplay.tsx";
import { renderExample, sampleCopy } from "@/share/renderExample.ts";

function preview() {
  const { nodes, edges, selectedIds } = useCanvasStore.getState();
  let targetIds = selectedIds;
  if (targetIds.length !== 1) {
    const fallback = [...nodes]
      .reverse()
      .find(
        (n) =>
          (n.kind === "generate" && n.directions?.length && !n.stale && n.status !== "running") ||
          (n.kind === "edit" && n.artwork),
      );
    if (fallback) targetIds = [fallback.id];
  }
  try {
    const recipe = buildShareSnapshot(nodes, edges, targetIds);
    return {
      recipe,
      artworks: recipe.mode === "visual" ? undefined : renderExample(recipe, sampleCopy),
    };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export default function PublishDialog({ onClose }: { onClose: () => void }) {
  const [snapshot] = useState(preview);
  const [links, setLinks] = useState<ShareRecord[]>([]);
  const [busy, setBusy] = useState(true);
  const [published, setPublished] = useState("");
  const [message, setMessage] = useState("");
  useEffect(() => {
    let active = true;
    listShares().then((items) => { if (active) setLinks(items); })
      .catch(() => { if (active) setMessage("无法读取已有链接，请检查分享服务"); })
      .finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, []);
  async function publish() {
    if (!snapshot.recipe || busy) return;
    setBusy(true);
    try {
      const item = await publishShare(snapshot.recipe);
      setLinks((prev) => [item, ...prev]);
      setPublished(item.id);
      setMessage("链接已生成，请复制后自行发送");
    } catch (error) { setMessage((error as Error).message || "分享失败"); }
    finally { setBusy(false); }
  }
  async function revoke(id: string) {
    if (!window.confirm("撤销后，持有此链接的人将无法再次打开。确认撤销？")) return;
    setBusy(true);
    try {
      await revokeShare(id);
      setLinks((prev) => prev.filter((item) => item.id !== id));
      if (published === id) setPublished("");
      setMessage("已撤销链接，已下载的副本不受影响");
    } catch { setMessage("撤销失败，请刷新后检查链接状态"); }
    finally { setBusy(false); }
  }
  return <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
    <Dialog.Portal>
      <Dialog.Overlay className="fixed inset-0 z-40 bg-black/60" />
      <Dialog.Content className="altera-glass fixed left-1/2 top-1/2 z-50 max-h-[90dvh] w-[min(94vw,960px)] -translate-x-1/2 -translate-y-1/2 overflow-auto rounded-3xl border border-line-strong p-6 text-ink">
        <div className="flex items-center justify-between">
          <Dialog.Title className="text-lg font-semibold">分享只读示例</Dialog.Title>
          <Dialog.Close className="rounded-lg px-3 py-2 text-sm text-ink-2 hover:bg-fill-hover">关闭</Dialog.Close>
        </div>
        <Dialog.Description className="my-3 text-sm leading-6 text-ink-2">
          访客将看到下方示例，可替换文案并下载副本。原图和文案已替换，项目名、备注和模型配置不会公开。
          任何持有链接的人均可查看，7 天后失效。请在此浏览器撤销链接，清除 Cookie 后将失去管理权限。
        </Dialog.Description>
        {["127.0.0.1", "localhost", "[::1]"].includes(location.hostname) &&
          <p className="mb-4 text-xs text-accent-bright">当前地址仅本机可访问。跨设备分享需要部署同一站点和 API。</p>}
        {snapshot.recipe ? <>
          <TrajectoryReplay recipe={snapshot.recipe} />
          {snapshot.artworks ? (
            <Comparison recipe={snapshot.recipe} artworks={snapshot.artworks} />
          ) : (
            <p className="rounded-xl border border-line bg-well/60 px-4 py-3 text-xs text-ink-2">
              纯视觉探索仅公开脱敏后的「思考轨迹、配色骨架与发散参数」，你的原图和生成位图不会被上传或公开。访客打开链接后可回放思路并一键 Fork 到自己的画布。
            </p>
          )}
          {!published && <button type="button" disabled={busy} onClick={() => void publish()}
            className="mt-5 rounded-xl bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground disabled:opacity-50">
            确认生成思维轨迹链接
          </button>}
        </> : <p className="rounded-xl bg-well p-4 text-sm">{snapshot.error}</p>}
        <p role="status" className="mt-3 text-xs text-jade">{message}</p>
        {!!links.length && <section className="mt-5 border-t border-line pt-4">
          <h3 className="mb-2 text-sm font-medium">此浏览器创建的链接</h3>
          {links.map(({ id, expiresAt }) => <div key={id} className="flex flex-wrap items-center gap-3 py-2 text-xs">
            <input className="min-w-40 flex-1 rounded-lg bg-well p-2" aria-label="只读链接"
              readOnly value={shareUrl(id)} onFocus={(e) => e.target.select()} />
            <span className="text-muted">{new Date(expiresAt).toLocaleDateString()} 到期</span>
            <a href={shareUrl(id)} target="_blank" rel="noreferrer">查看</a>
            <button type="button" className="text-accent-bright" onClick={async () => {
              try { await navigator.clipboard.writeText(shareUrl(id)); setMessage("已复制链接"); }
              catch { setMessage("请选中链接手动复制"); }
            }}>复制链接</button>
            <button type="button" disabled={busy} onClick={() => void revoke(id)}>撤销链接</button>
          </div>)}
        </section>}
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}
