import {
  computeCanvasGroupBounds,
  expandGroupNodeIds,
  pruneGroupsForNodes,
} from "@core/canvasGroups.ts";
import type { CanvasEdge, CanvasGroup, CanvasNode } from "@core/types.ts";
import { safeRandomUUID } from "@core/uuid.ts";
import type { ActionContext, CanvasState } from "./canvasState.ts";

type Actions = Pick<
  CanvasState,
  | "selectGroup"
  | "createCanvasGroup"
  | "ungroupCanvasGroup"
  | "renameCanvasGroup"
  | "toggleCanvasGroupCollapse"
  | "moveCanvasGroup"
  | "duplicateCanvasGroup"
>;

export function createGroupActions(context: ActionContext): Actions {
  const { get, set, pushHistory, notify } = context;

  return {
    selectGroup: (groupId) => {
      if (get().selectedGroupId === groupId) return;
      set({
        selectedGroupId: groupId,
        ...(groupId ? { selectedIds: [], selectedDirections: [], selectedLayer: null } : {}),
      });
    },

    createCanvasGroup: (nodeIds, defaultName) => {
      const { nodes, groups } = get();
      const existing = new Set(nodes.map((n) => n.id));
      const uniqueIds = [...new Set(nodeIds)].filter((id) => existing.has(id));
      if (uniqueIds.length < 2) {
        notify("请先选中至少 2 个节点再打组");
        return null;
      }

      const idSet = new Set(uniqueIds);
      const cleanedGroups = pruneGroupsForNodes(
        groups.map((g) => ({
          ...g,
          nodeIds: g.nodeIds.filter((nid) => !idSet.has(nid)),
        })),
        nodes,
      );

      const id = `grp-${safeRandomUUID().slice(0, 8)}`;
      const name = defaultName?.trim().slice(0, 48) || `分组 ${cleanedGroups.length + 1}`;
      const nextGroup: CanvasGroup = {
        id,
        name,
        nodeIds: uniqueIds,
        collapsed: false,
      };

      set({
        ...pushHistory(),
        groups: [...cleanedGroups, nextGroup],
        selectedGroupId: id,
        selectedIds: [],
        selectedDirections: [],
        selectedLayer: null,
      });
      notify(`已将 ${uniqueIds.length} 个节点打组为「${name}」（⌘Z 可撤销）`);
      return id;
    },

    ungroupCanvasGroup: (groupId) => {
      const { groups } = get();
      const target = groups.find((g) => g.id === groupId);
      if (!target) return;

      set({
        ...pushHistory(),
        groups: groups.filter((g) => g.id !== groupId),
        selectedGroupId: null,
        selectedIds: target.nodeIds,
      });
      notify(`已解散分组「${target.name}」，节点与连线已保留`, {
        label: "撤销解散",
        onClick: () => {
          get().undo();
          set({ toast: null, toastAction: null });
        },
      });
    },

    renameCanvasGroup: (groupId, name) => {
      const clean = name.trim().slice(0, 48);
      if (!clean) return;
      const target = get().groups.find((g) => g.id === groupId);
      if (!target || target.name === clean) return;
      set((s) => ({
        ...pushHistory(),
        groups: s.groups.map((g) => (g.id === groupId ? { ...g, name: clean } : g)),
      }));
    },

    toggleCanvasGroupCollapse: (groupId) => {
      const { groups, nodes, selectedIds } = get();
      const target = groups.find((g) => g.id === groupId);
      if (!target) return;

      const nextCollapsed = !target.collapsed;
      if (nextCollapsed) {
        const bounds = computeCanvasGroupBounds(nodes, { ...target, collapsed: false });
        const hiddenIds = new Set(expandGroupNodeIds(nodes, target.nodeIds));
        set({
          ...pushHistory(),
          groups: groups.map((g) =>
            g.id === groupId ? { ...g, collapsed: true, x: bounds.x, y: bounds.y } : g,
          ),
          selectedGroupId: groupId,
          selectedIds: selectedIds.filter((id) => !hiddenIds.has(id)),
        });
      } else {
        set({
          ...pushHistory(),
          groups: groups.map((g) =>
            g.id === groupId ? { ...g, collapsed: false, x: undefined, y: undefined } : g,
          ),
          selectedGroupId: groupId,
        });
      }
    },

    moveCanvasGroup: (groupId, nextX, nextY) => {
      const { groups, nodes } = get();
      const target = groups.find((g) => g.id === groupId);
      if (!target) return;

      const curBounds = computeCanvasGroupBounds(nodes, target);
      const dx = Math.round(nextX - curBounds.x);
      const dy = Math.round(nextY - curBounds.y);
      if (dx === 0 && dy === 0) return;

      const memberSet = new Set(expandGroupNodeIds(nodes, target.nodeIds));
      set({
        nodes: nodes.map((n) => (memberSet.has(n.id) ? { ...n, x: n.x + dx, y: n.y + dy } : n)),
        groups: target.collapsed
          ? groups.map((g) =>
              g.id === groupId ? { ...g, x: curBounds.x + dx, y: curBounds.y + dy } : g,
            )
          : groups,
      });
    },

    duplicateCanvasGroup: (groupId) => {
      const { groups, nodes, edges } = get();
      const target = groups.find((g) => g.id === groupId);
      if (!target) return null;

      const expandedIds = expandGroupNodeIds(nodes, target.nodeIds);
      const memberSet = new Set(expandedIds);
      const members = nodes.filter((n) => memberSet.has(n.id));
      if (!members.length) return null;

      const bounds = computeCanvasGroupBounds(nodes, { ...target, collapsed: false });
      const offsetX = bounds.width + 64;
      const offsetY = 0;

      let nextId = Math.max(0, ...nodes.map((n) => n.id)) + 1;
      const idMap = new Map<number, number>();
      for (const m of members) {
        idMap.set(m.id, nextId++);
      }

      const clonedNodes: CanvasNode[] = members.map((m) => {
        const copy = structuredClone(m);
        copy.id = idMap.get(m.id)!;
        copy.x = m.x + offsetX;
        copy.y = m.y + offsetY;
        if (copy.groupId && idMap.has(copy.groupId)) {
          copy.groupId = idMap.get(copy.groupId);
        }
        if (copy.sourceRef && idMap.has(copy.sourceRef.nodeId)) {
          copy.sourceRef = { ...copy.sourceRef, nodeId: idMap.get(copy.sourceRef.nodeId)! };
        }
        if (copy.editLink && copy.editLink.sourceId !== undefined && idMap.has(copy.editLink.sourceId)) {
          copy.editLink = { ...copy.editLink, sourceId: idMap.get(copy.editLink.sourceId)! };
        }
        return copy;
      });

      const clonedEdges: CanvasEdge[] = edges
        .filter((e) => idMap.has(e.from) && idMap.has(e.to))
        .map((e) => ({
          from: idMap.get(e.from)!,
          to: idMap.get(e.to)!,
          ...(e.dimension ? { dimension: e.dimension } : {}),
          ...(e.imageRole ? { imageRole: e.imageRole } : {}),
        }));

      const newGroupId = `grp-${safeRandomUUID().slice(0, 8)}`;
      const clonedGroup: CanvasGroup = {
        id: newGroupId,
        name: `${target.name} 副本`.slice(0, 48),
        nodeIds: target.nodeIds.map((id) => idMap.get(id)).filter((id): id is number => id !== undefined),
        collapsed: false,
      };

      set({
        ...pushHistory(),
        nodes: [...nodes, ...clonedNodes],
        edges: [...edges, ...clonedEdges],
        groups: [...groups, clonedGroup],
        selectedGroupId: newGroupId,
        selectedIds: [],
        selectedDirections: [],
        selectedLayer: null,
      });
      notify(`已复制分组「${target.name}」（含 ${clonedNodes.length} 个节点与内部连线）`);
      return newGroupId;
    },
  };
}
