import { useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { useCanvasStore } from "@/store/canvasStore.ts";
import type { Collection } from "@core/assetStorage.ts";

function AssetFields({ item, close }: { item: Collection; close: () => void }) {
  const repository = useCanvasStore((s) => s.assets);
  return <form className="space-y-2 py-2" onSubmit={(event) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const name = String(data.get("name")).trim();
    if (!name) return;
    repository.updateAssetMeta(item.id, {
      name, tags: String(data.get("tags")).split(/[,，、]/), borrowNote: String(data.get("note")),
    });
    close();
  }}>
    <input className="w-full rounded-md bg-surface p-2" aria-label="收藏名称" name="name"
      required pattern=".*\S.*" maxLength={80} defaultValue={item.name} />
    <input className="w-full rounded-md bg-surface p-2" aria-label="标签" name="tags"
      maxLength={160} placeholder="标签，用逗号分隔" defaultValue={item.tags?.join("，")} />
    <input className="w-full rounded-md bg-surface p-2" aria-label="借用备注" name="note"
      maxLength={256} placeholder="借用备注，仅自己可见" defaultValue={item.borrowNote} />
    <button className="mr-4 text-accent-bright" type="submit">保存标注</button>
    <button className="text-ink-2" type="button" onClick={close}>取消</button>
  </form>;
}

export function CollectionList({ center }: { center: () => { x: number; y: number } }) {
  const [keyword, setKeyword] = useState("");
  const [editing, setEditing] = useState("");
  const repository = useCanvasStore((s) => s.assets);
  const restore = useCanvasStore((s) => s.restoreCollection);
  const count = useCanvasStore((s) => s.collections.length);
  const items = useCanvasStore(useShallow((s) => s.assets.listAssets({ keyword })));
  if (!count) return null;
  return <section className="mt-3 rounded-lg bg-well p-2 text-xs">
    <h3 className="mb-2 font-medium text-ink-2">本机收藏 · {count}</h3>
    <input value={keyword} onChange={(e) => setKeyword(e.target.value)}
      placeholder="搜索名称、标签或备注" className="mb-2 w-full rounded-md bg-surface p-2 text-ink" />
    <div className="max-h-60 overflow-auto">
      {!items.length && <p className="py-2 text-muted">没有匹配的收藏</p>}
      {items.map((item) => <div key={item.id}>
        {editing === item.id ? <AssetFields item={item} close={() => setEditing("")} /> :
          <div className="flex items-center gap-2 py-1">
            <button type="button" title={item.borrowNote || "添加副本到画布"}
              className="flex min-w-0 flex-1 items-center gap-2 text-left" onClick={() => {
                const { x, y } = center();
                restore(item.id, x, y);
              }}>
              <img loading="lazy" className="h-10 w-10 rounded-md object-cover"
                src={repository.resolveImageUrl(item.id, 0, true)} alt="" />
              <span className="truncate">{item.name}<br />
                <span className="text-muted">
                  {item.board ? "情绪板 · " + item.items.length + " 张" : "参考图"} · 加入画布
                </span>
              </span>
            </button>
            <button type="button" className="text-ink-2 hover:text-ink" onClick={() => setEditing(item.id)}>标注</button>
            <button type="button" className="text-muted hover:text-ink" onClick={() => {
              if (window.confirm("移除本机收藏？画布上的副本仍保留。")) repository.deleteAsset(item.id);
            }}>移除</button>
          </div>}
      </div>)}
    </div>
  </section>;
}
