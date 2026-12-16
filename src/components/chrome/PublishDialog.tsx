import { useEffect, useState } from "react";
import { Check, Copy, ExternalLink, Link2, Share2, Trash2 } from "lucide-react";
import { useCanvasStore } from "@/store/canvasStore.ts";
import { buildShareSnapshot } from "@/store/shareSnapshot.ts";
import { listShares, publishShare, revokeShare, shareUrl } from "@core/shareApi.ts";
import type { ShareRecord } from "@core/shareContract.ts";
import { Comparison } from "@/share/Comparison.tsx";
import { TrajectoryReplay } from "@/share/TrajectoryReplay.tsx";
import { renderExample, sampleCopy } from "@/share/renderExample.ts";
import { confirmAction } from "@/components/ui/ConfirmDialog.tsx";
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Input,
} from "@/components/ui/index.ts";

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
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [message, setMessage] = useState("");

  useEffect(() => {
    let active = true;
    listShares()
      .then((items) => {
        if (active) setLinks(items);
      })
      .catch(() => {
        if (active) setMessage("无法读取已有链接，请检查分享服务");
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function publish() {
    if (!snapshot.recipe || busy) return;
    setBusy(true);
    try {
      const item = await publishShare(snapshot.recipe);
      setLinks((prev) => [item, ...prev]);
      setPublished(item.id);
      setMessage("链接已生成，请复制后自行发送");
    } catch (error) {
      setMessage((error as Error).message || "分享失败");
    } finally {
      setBusy(false);
    }
  }

  async function revoke(id: string) {
    const ok = await confirmAction({
      title: "撤销此分享链接？",
      description: "撤销后，持有此链接的人将无法再次打开。",
      confirmLabel: "确认撤销",
      destructive: true,
    });
    if (!ok) return;
    setBusy(true);
    try {
      await revokeShare(id);
      setLinks((prev) => prev.filter((item) => item.id !== id));
      if (published === id) setPublished("");
      setMessage("已撤销链接，已下载的副本不受影响");
    } catch {
      setMessage("撤销失败，请刷新后检查链接状态");
    } finally {
      setBusy(false);
    }
  }

  async function copyLink(id: string) {
    try {
      await navigator.clipboard.writeText(shareUrl(id));
      setCopiedId(id);
      setMessage("已复制链接");
      window.setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 1800);
    } catch {
      setMessage("请选中链接手动复制");
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent size="xl" className="max-h-[90dvh]">
        <DialogHeader>
          <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-xl border border-line bg-surface-2 text-ink shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]">
            <Share2 className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <DialogTitle className="text-base">分享只读示例</DialogTitle>
            <DialogDescription className="leading-5 text-ink-2">
              访客将看到下方示例，可替换文案并下载副本。原图和文案已替换，项目名、备注和模型配置不会公开。
              任何持有链接的人均可查看，7 天后失效。请在此浏览器撤销链接，清除 Cookie 后将失去管理权限。
            </DialogDescription>
          </div>
        </DialogHeader>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pr-1">
          {["127.0.0.1", "localhost", "[::1]"].includes(location.hostname) && (
            <div className="mb-4 flex items-center gap-2 rounded-xl border border-amber-500/25 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200">
              <Badge variant="warning">本机环境</Badge>
              <span>当前地址仅本机可访问。跨设备分享需要部署同一站点和 API。</span>
            </div>
          )}

          {snapshot.recipe ? (
            <>
              <div className="mb-3 flex items-start gap-2 rounded-xl border border-sky-400/25 bg-sky-500/10 px-3.5 py-2.5 text-xs leading-5 text-sky-200">
                <Badge variant="default" className="mt-0.5 shrink-0 bg-sky-500/20 text-sky-200">
                  脱敏预览
                </Badge>
                <span>
                  为保护隐私，下方预览中的文案与原图已自动替换为<b>通用示例占位</b>（你的真实文案与图片未被公开，也未丢失）。访客打开链接后看到的就是这份脱敏骨架，并可替换成自己的文案试跑。
                </span>
              </div>
              <TrajectoryReplay recipe={snapshot.recipe} />
              {snapshot.artworks ? (
                <Comparison recipe={snapshot.recipe} artworks={snapshot.artworks} />
              ) : (
                <p className="mt-3 rounded-2xl border border-line bg-well/60 px-4 py-3 text-xs leading-5 text-ink-2">
                  纯视觉探索仅公开脱敏后的「思考轨迹、配色骨架与发散参数」，你的原图和生成位图不会被上传或公开。访客打开链接后可回放思路并一键 Fork 到自己的画布。
                </p>
              )}
              {!published && (
                <div className="mt-5">
                  <Button
                    variant="primary"
                    size="lg"
                    disabled={busy}
                    onClick={() => void publish()}
                  >
                    <Link2 className="h-4 w-4" />
                    确认生成思维轨迹链接
                  </Button>
                </div>
              )}
            </>
          ) : (
            <p className="rounded-2xl border border-line bg-well p-4 text-sm text-ink-2">
              {snapshot.error}
            </p>
          )}

          {message && (
            <p role="status" className="mt-3 text-xs font-medium text-jade">
              {message}
            </p>
          )}

          {!!links.length && (
            <section className="mt-5 border-t border-line pt-4">
              <div className="mb-2.5 flex items-center justify-between">
                <h3 className="text-xs font-semibold text-ink">此浏览器创建的链接</h3>
                <Badge variant="secondary">{links.length} 条</Badge>
              </div>
              <div className="space-y-2">
                {links.map(({ id, expiresAt }) => (
                  <div
                    key={id}
                    className="flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-well/50 p-2 text-xs"
                  >
                    <Input
                      className="h-8 min-w-44 flex-1 border-transparent bg-transparent px-2 shadow-none focus:bg-surface"
                      aria-label="只读链接"
                      readOnly
                      value={shareUrl(id)}
                      onFocus={(e) => e.target.select()}
                    />
                    <Badge variant="default" className="tabular-nums">
                      {new Date(expiresAt).toLocaleDateString()} 到期
                    </Badge>
                    <Button variant="ghost" size="xs" asChild>
                      <a href={shareUrl(id)} target="_blank" rel="noreferrer">
                        <ExternalLink className="h-3.5 w-3.5" />
                        查看
                      </a>
                    </Button>
                    <Button
                      variant="secondary"
                      size="xs"
                      onClick={() => void copyLink(id)}
                    >
                      {copiedId === id ? (
                        <Check className="h-3.5 w-3.5 text-jade" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      {copiedId === id ? "已复制" : "复制链接"}
                    </Button>
                    <Button
                      variant="destructive-ghost"
                      size="xs"
                      disabled={busy}
                      onClick={() => void revoke(id)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      撤销
                    </Button>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
