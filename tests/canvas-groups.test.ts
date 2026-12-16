import "./source.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import {
  collapsedSectionMemberIds,
  computeCanvasGroupBounds,
  pruneGroupsForNodes,
} from "../src/core/canvasGroups.ts";
import type { CanvasNode } from "../src/core/types.ts";

test("canvasGroups geometry, collapse visibility, and pruning work on mixed node kinds", () => {
  const nodes: CanvasNode[] = [
    { id: 1, kind: "brief", x: 100, y: 100, width: 340, title: "需求" },
    { id: 2, kind: "palette", x: 500, y: 120, width: 396, colors: ["#111111", "#EEEEEE"] },
    { id: 3, kind: "generate", x: 1000, y: 80, width: 668, mode: "visual" },
  ];
  const group = { id: "grp-1", name: "方向一", nodeIds: [1, 2] };
  const bounds = computeCanvasGroupBounds(nodes, group);
  assert.ok(bounds.x < 100);
  assert.ok(bounds.y < 100);
  assert.ok(bounds.x + bounds.width > 500 + 396);

  assert.equal(collapsedSectionMemberIds([group], nodes).size, 0);
  const hidden = collapsedSectionMemberIds([{ ...group, collapsed: true }], nodes);
  assert.deepEqual([...hidden].sort((a, b) => a - b), [1, 2]);

  const pruned = pruneGroupsForNodes([group], [nodes[0]!, nodes[2]!]);
  assert.deepEqual(pruned[0]?.nodeIds, [1]);
  assert.equal(pruneGroupsForNodes([group], [nodes[2]!]).length, 0);
});

test("canvasStore group actions: create, rename, move, collapse, duplicate (with internal edges), ungroup", async () => {
  const { useCanvasStore } = await import("../src/store/canvasStore.ts");
  const prev = useCanvasStore.getState();

  const seedNodes: CanvasNode[] = [
    { id: 1, kind: "brief", x: 100, y: 100, width: 340, title: "主题 A" },
    { id: 2, kind: "palette", x: 500, y: 120, width: 396, colors: ["#111111", "#EEEEEE"] },
    { id: 3, kind: "generate", x: 1000, y: 100, width: 668, mode: "visual" },
  ];
  const seedEdges = [
    { from: 1, to: 2 },
    { from: 2, to: 3 },
  ];

  useCanvasStore.setState({
    nodes: seedNodes,
    edges: seedEdges,
    groups: [],
    selectedGroupId: null,
    selectedIds: [1, 2],
  });

  try {
    // 1. Create group from 2 nodes
    const gid = useCanvasStore.getState().createCanvasGroup([1, 2], "第一轮探索");
    assert.ok(gid);
    assert.equal(useCanvasStore.getState().groups.length, 1);
    assert.equal(useCanvasStore.getState().selectedGroupId, gid);

    // 2. Rename group
    useCanvasStore.getState().renameCanvasGroup(gid, "极简方案");
    assert.equal(useCanvasStore.getState().groups[0]?.name, "极简方案");

    // 3. Move group shifts all member nodes by exact delta, leaves non-members untouched
    const beforeBounds = computeCanvasGroupBounds(
      useCanvasStore.getState().nodes,
      useCanvasStore.getState().groups[0]!,
    );
    useCanvasStore.getState().moveCanvasGroup(gid, beforeBounds.x + 80, beforeBounds.y + 40);
    const afterMove = useCanvasStore.getState().nodes;
    assert.equal(afterMove.find((n) => n.id === 1)?.x, 180);
    assert.equal(afterMove.find((n) => n.id === 1)?.y, 140);
    assert.equal(afterMove.find((n) => n.id === 2)?.x, 580);
    assert.equal(afterMove.find((n) => n.id === 2)?.y, 160);
    assert.equal(afterMove.find((n) => n.id === 3)?.x, 1000);

    // 4. Collapse & move while collapsed shifts members too
    useCanvasStore.getState().toggleCanvasGroupCollapse(gid);
    const collapsed = useCanvasStore.getState().groups[0]!;
    assert.equal(collapsed.collapsed, true);
    useCanvasStore.getState().moveCanvasGroup(gid, (collapsed.x ?? 0) + 20, (collapsed.y ?? 0) + 10);
    assert.equal(useCanvasStore.getState().nodes.find((n) => n.id === 1)?.x, 200);
    assert.equal(useCanvasStore.getState().nodes.find((n) => n.id === 1)?.y, 150);
    useCanvasStore.getState().toggleCanvasGroupCollapse(gid);
    assert.equal(useCanvasStore.getState().groups[0]?.collapsed, false);

    // 5. Duplicate group clones member nodes and internal edge (1->2), not external edge (2->3)
    const copyId = useCanvasStore.getState().duplicateCanvasGroup(gid);
    assert.ok(copyId);
    assert.equal(useCanvasStore.getState().groups.length, 2);
    assert.equal(useCanvasStore.getState().nodes.length, 5);
    assert.equal(useCanvasStore.getState().edges.length, 3);
    const copyGroup = useCanvasStore.getState().groups.find((g) => g.id === copyId)!;
    assert.equal(copyGroup.name, "极简方案 副本");
    assert.equal(copyGroup.nodeIds.length, 2);

    // 6. Ungroup preserves all nodes and edges
    useCanvasStore.getState().ungroupCanvasGroup(copyId);
    assert.equal(useCanvasStore.getState().groups.length, 1);
    assert.equal(useCanvasStore.getState().nodes.length, 5);
    assert.equal(useCanvasStore.getState().edges.length, 3);
  } finally {
    useCanvasStore.setState({
      nodes: prev.nodes,
      edges: prev.edges,
      groups: prev.groups,
      selectedGroupId: prev.selectedGroupId,
      selectedIds: prev.selectedIds,
    });
  }
});

test("findVisibleViewportSlot always spawns new nodes inside the visible screen after pan/zoom", async () => {
  const { findVisibleViewportSlot } = await import("../src/store/graphHelpers.ts");
  // User panned far away to flow x ~ 3000, y ~ 2000 at zoom 0.8
  const pan: [number, number] = [-2400, -1600];
  const scale = 0.8;
  const vw = 1440;
  const vh = 900;
  const width = 320;
  const height = 280;

  const slot = findVisibleViewportSlot([], pan, scale, vw, vh, width, height);
  const screenLeft = slot.x * scale + pan[0];
  const screenTop = slot.y * scale + pan[1];
  const screenRight = (slot.x + width) * scale + pan[0];
  const screenBottom = (slot.y + height) * scale + pan[1];

  assert.ok(screenLeft >= 80, `expected left >= 80, got ${screenLeft}`);
  assert.ok(screenTop >= 68, `expected top >= 68, got ${screenTop}`);
  assert.ok(screenRight <= vw - 30, `expected right <= ${vw - 30}, got ${screenRight}`);
  assert.ok(screenBottom <= vh - 100, `expected bottom <= ${vh - 100}, got ${screenBottom}`);
});

test("findVisibleViewportSlot never overlaps existing cards when viewport is packed after auto-layout", async () => {
  const { estimatedHeight, findVisibleViewportSlot } = await import("../src/store/graphHelpers.ts");
  const { computeAutoLayout } = await import("../src/core/canvasAlignment.ts");
  const nodes: CanvasNode[] = [
    { id: 1, kind: "asset", x: 0, y: 0, width: 320, name: "ref-1", analyzedRatio: "3:4" },
    { id: 2, kind: "asset", x: 0, y: 0, width: 320, name: "ref-2", analyzedRatio: "3:4" },
    { id: 3, kind: "asset", x: 0, y: 0, width: 320, name: "ref-3", analyzedRatio: "3:4" },
    { id: 4, kind: "generate", x: 0, y: 0, width: 668, status: "ready" },
  ];
  const edges = [
    { from: 1, to: 4 },
    { from: 2, to: 4 },
    { from: 3, to: 4 },
  ];
  const laid = computeAutoLayout(nodes, edges);
  const laidNodes = nodes.map((n) => {
    const pos = laid.find((u) => u.id === n.id)!;
    return { ...n, x: pos.x, y: pos.y };
  });

  // Simulate tight viewport fitted around the auto-laid-out nodes
  const width = 360;
  const height = estimatedHeight({ kind: "mix", width });
  const slot = findVisibleViewportSlot(laidNodes, [0, 0], 1, 1280, 760, width, height);

  for (const existing of laidNodes) {
    const eh = estimatedHeight(existing);
    const overlaps =
      slot.x < existing.x + existing.width &&
      existing.x < slot.x + width &&
      slot.y < existing.y + eh &&
      existing.y < slot.y + height;
    assert.equal(
      overlaps,
      false,
      `new node at (${slot.x}, ${slot.y}, ${width}x${height}) overlapped node ${existing.id} at (${existing.x}, ${existing.y}, ${existing.width}x${eh})`,
    );
  }
});
