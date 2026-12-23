import type { ActionContext, CanvasState } from "./canvasState.ts";
import { snapshotOrigin } from "@core/editInputs.ts";
import { type ArtworkSpec } from "@core/posterSvg.ts";
import type { CanvasNode } from "@core/types.ts";
import { editScope, editSource } from "@core/imageTask.ts";
import { recordVersion, restoreVersion } from "@core/versions.ts";
import { focusNodePatch } from "./graphHelpers.ts";

type Actions = Pick<CanvasState,
  | "openImageEdit"
  | "closeImageEdit"
  | "viewVersion"
  | "saveImageEdit"
  | "openEditor"
  | "closeEditor"
  | "selectEditDirection"
>;

export function createEditorActions(context: ActionContext): Actions {
  const {
    get, set, pushHistory, notify, cancel, scheduleDownstreamExplore,
  } = context;
  return {
    openImageEdit: (sourceId, instruction = "", directionId, scope, targetNodeId) => {
      const node = get().nodes.find((n) => n.id === sourceId);
      const image = node && editSource(node, directionId);
      if (!image || !node) return notify("请选择可用的原图或已有图片方向");
      set({
        imageEdit: {
          sourceId,
          directionId,
          targetNodeId,
          image,
          name: node.name || "画布图片 #" + sourceId,
          instruction,
          scope: scope ?? editScope(instruction),
        },
        pendingEdit: null,
        editingNodeId: null,
      });
    },
    closeImageEdit: () => set({ imageEdit: null }),
    viewVersion: (id, version) => {
      const { nodes } = get();
      const target = nodes.find((n) => n.id === id);
      if (
        !target ||
        !target.versions?.[version - 1] ||
        target.currentVersion === version ||
        target.status === "running"
      )
        return;
      cancel(id);
      set({
        ...pushHistory(),
        nodes: nodes.map((n) => (n === target ? restoreVersion(n, version) : n)),
        selectedIds: [id],
      });
      notify("已回到版本 " + version + "，继续修改将创建分支");
    },
    saveImageEdit: (session, image, size, remote, quality) => {
      const { nodes, edges, imageEdit } = get();
      const parent = nodes.find((n) => n.id === session.sourceId);
      if (session !== imageEdit) return;
      if (!parent || editSource(parent, session.directionId) !== session.image)
        return notify("原图已变化，请重新开始修图");
      if (
        !image.startsWith("data:image/png;base64,") ||
        !size.every((v) => v > 0 && Number.isSafeInteger(v))
      )
        return notify("图片无效，已保留原稿");
      const artwork: ArtworkSpec = {
        mode: "visual",
        nativeSize: size,
        quality,
        isAiGeneratedImage: remote,
        image,
        ratio: size.join(":"),
        layout: "hero",
        bg: "#161615",
        fg: "#FFFFFF",
        accent: "#8B74FF",
        colors: [],
        title: "",
        sub: "",
        badge: "",
        cta: "",
        idea: "",
      };
      const plannedTarget =
        session.targetNodeId != null
          ? nodes.find((n) => n.id === session.targetNodeId && n.kind === "edit")
          : undefined;
      if (plannedTarget) {
        const dir =
          parent.kind === "generate" && session.directionId
            ? parent.directions?.find((d) => d.id === session.directionId)
            : undefined;
        const updatedTarget: CanvasNode = {
          ...plannedTarget,
          artwork,
          status: "ready",
          stale: false,
          reason: (remote ? "模型编辑" : "本机调整") + " · 来自 #" + parent.id,
          editLink: {
            sourceId: parent.id,
            ...(dir ? { directionId: dir.id, label: dir.label } : {}),
          },
          origins: snapshotOrigin(parent, nodes, session.directionId),
        };
        set({
          ...pushHistory(),
          nodes: nodes.map((n) => (n.id === plannedTarget.id ? updatedTarget : n)),
          ...focusNodePatch(get().lastAddedNode, plannedTarget.id),
          imageEdit: null,
        });
        notify("已将精修结果写回工作流节点，正在继续下游预览");
        const activeRun = get().workflowRun;
        if (activeRun && activeRun.steps.some((s) => s.nodeId === plannedTarget.id)) {
          void get().resumeWorkflowRun();
        }
        return;
      }
      const id = Math.max(0, ...nodes.map((n) => n.id)) + 1;
      const x = parent.x + parent.width + 72;
      const y = Math.max(
        parent.y,
        ...nodes.filter((n) => Math.abs(n.x - x) < 280).map((n) => n.y + 490),
      );
      const task = get().creativeTask;
      const copy: CanvasNode = {
        id,
        kind: "edit",
        x,
        y,
        width: 280,
        artwork,
        status: "ready",
        reason: (remote ? "模型编辑" : "本机调整") + " · 来自 #" + parent.id,
        origins: snapshotOrigin(parent, nodes, session.directionId),
      };
      set({
        ...pushHistory(),
        nodes: [
          ...nodes,
          recordVersion(
            parent.kind === "edit" && parent.artwork?.mode === "visual"
              ? parent
              : {
                  ...copy,
                  reason: "原图",
                  artwork: {
                    ...artwork,
                    image: session.image,
                    quality: undefined,
                    isAiGeneratedImage: false,
                  },
                },
            copy,
            remote ? "模型修图" : "本机调整",
          ),
        ],
        ...(task?.editing && task.sourceId === parent.id && task.directionId === session.directionId
          ? { creativeTask: { ...task, editing: false, editId: id, outputId: id } }
          : {}),
        edges: parent.kind === "edit" ? edges : [...edges, { from: parent.id, to: id }],
        ...focusNodePatch(get().lastAddedNode, id),
        imageEdit: null,
      });
      notify("已保存独立图片副本，原图保留");
    },
    openEditor: (id) => {
      const item = get().nodes.find((n) => n.id === id);
      if (!item) return;
      if (item.kind === "mix") {
        set({ selectedIds: [id] });
        return notify("混搭节点可直接点击卡片内的维度下拉框与指令输入框调整");
      }
      if (item.kind === "edit" && !item.artwork) return notify("请先连接有结果的探索卡或参考图");
      if (item.artwork?.mode === "visual" && item.artwork.image) return get().openImageEdit(id);
      set({ editingNodeId: id, pendingEdit: null, selectedIds: [id] });
    },

    closeEditor: () => set({ editingNodeId: null, pendingEdit: null }),
    selectEditDirection: (id, label) => {
      const { nodes } = get();
      const edit = nodes.find((n) => n.id === id && n.kind === "edit");
      const parent = nodes.find((n) => n.id === edit?.editLink?.sourceId);
      const targetDir =
        parent?.kind === "generate"
          ? parent.directions?.find((d) => d.label === label)
          : undefined;
      if (
        !edit ||
        !parent ||
        parent.disabled ||
        parent.kind !== "generate" ||
        !targetDir ||
        label === edit.editLink?.label
      )
        return;
      const nextArtwork = targetDir.artwork;
      set({
        ...pushHistory(),
        nodes: nodes.map((n) =>
          n.id === edit.id
            ? {
                ...n,
                artwork: nextArtwork ?? n.artwork,
                image: undefined,
                editLink: {
                  sourceId: parent.id,
                  label: targetDir.label,
                  version: targetDir.version ?? 1,
                  directionId: targetDir.id,
                },
                status: nextArtwork ? ("ready" as const) : ("idle" as const),
                stale: false,
              }
            : n,
        ),
        selectedIds: [id],
      });
      scheduleDownstreamExplore([id]);
    },
  };
}
