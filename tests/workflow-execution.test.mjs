import "./source.mjs";
import assert from "node:assert/strict";
import test from "node:test";
const { runWorkflowPreflight } = await import("../src/core/workflowPreflight.ts");
const {
  applyDirectionPick,
  createWorkflowRun,
  getRunnableSteps,
  markStepCompleted,
  markStepFailed,
  markStepRunning,
  markStepWaiting,
  pauseRun,
  prepareStepRetry,
  resumeRun,
  stepNeedsDecision,
  stopRun,
} = await import("../src/core/workflowExecution.ts");

const localConfig = { enabled: false, model: "" };

function owlGraph(withDirections = false, withRefinedEdit = false) {
  const nodes = [
    {
      id: 1,
      kind: "brief",
      x: 0,
      y: 0,
      width: 320,
      text: "给山野咖啡设计一个猫头鹰标志，先出三个方向，选定一个精修，再分别放到咖啡杯和帆布袋上展示",
    },
    {
      id: 2,
      kind: "generate",
      x: 500,
      y: 0,
      width: 600,
      mode: "visual",
      imageTask: "visual",
      directionCount: 3,
      aiWorkflow: true,
      directions: withDirections
        ? [
            { id: "dir-a", label: "A", artwork: { mode: "visual", image: "data:image/png;base64,AAA" } },
            { id: "dir-b", label: "B", artwork: { mode: "visual", image: "data:image/png;base64,BBB" } },
            { id: "dir-c", label: "C", artwork: { mode: "visual", image: "data:image/png;base64,CCC" } },
          ]
        : [],
    },
    {
      id: 3,
      kind: "edit",
      x: 1200,
      y: 0,
      width: 380,
      name: "局部精修",
      ...(withRefinedEdit
        ? {
            status: "ready",
            editLink: { sourceId: 2, directionId: "dir-b", directionLabel: "B" },
            artwork: { mode: "visual", image: "data:image/png;base64,BBB_REFINED" },
          }
        : {}),
    },
    { id: 4, kind: "mockup", x: 1700, y: -200, width: 380, name: "咖啡杯样机", mockup: { sceneId: "coffee_cup" } },
    { id: 5, kind: "mockup", x: 1700, y: 200, width: 380, name: "帆布袋样机", mockup: { sceneId: "tote_bag" } },
  ];
  const edges = [
    { from: 1, to: 2 },
    { from: 2, to: 3 },
    { from: 3, to: 4 },
    { from: 3, to: 5 },
  ];
  return { nodes, edges };
}

test("R01: Owl workflow executes explore -> pauses for direction pick (never auto-picks A) -> user picks B -> pauses for edit -> dual mockups run in parallel", () => {
  const { nodes, edges } = owlGraph(false, false);
  const preflight = runWorkflowPreflight({ nodes, edges, entryNodeId: 2, aiConfig: localConfig });
  assert.equal(preflight.canStart, true);

  let run = createWorkflowRun(preflight, "proj-1", "run-owl-1", 1000);
  // Step 1: only generate (node 2) is runnable
  const batch1 = getRunnableSteps(run, 2);
  assert.deepEqual(batch1.map((s) => s.nodeId), [2]);

  run = markStepRunning(run, 2, 1010);
  run = markStepCompleted(run, 2, { outputFingerprint: "dir-a,dir-b,dir-c" }, 1020);

  // Step 2: edit (node 3) is runnable, but must pause for explicit direction pick (NOT auto-pick A!)
  const { nodes: nodesAfterExplore } = owlGraph(true, false);
  const batch2 = getRunnableSteps(run, 2);
  assert.deepEqual(batch2.map((s) => s.nodeId), [3]);
  const d1 = stepNeedsDecision(run, batch2[0], nodesAfterExplore);
  assert.equal(d1.needed, true);
  assert.equal(d1.phase, "waiting_direction");

  run = markStepWaiting(run, 3, d1.phase, d1.hint, 1030);
  assert.equal(run.phase, "waiting_direction");
  assert.deepEqual(getRunnableSteps(run, 2), []);

  // User picks direction B
  run = applyDirectionPick(run, "dir-b", "B", 1040);
  assert.equal(run.pickedDirectionId, "dir-b");
  assert.equal(run.pickedDirectionLabel, "B");
  assert.equal(run.phase, "running");

  // Edit step now pauses for user refinement confirmation
  const d2 = stepNeedsDecision(run, getRunnableSteps(run, 2)[0], nodesAfterExplore);
  assert.equal(d2.needed, true);
  assert.equal(d2.phase, "waiting_edit");
  run = markStepWaiting(run, 3, d2.phase, d2.hint, 1050);

  // User saves refined edit back into node 3 -> resume
  const { nodes: nodesAfterEdit } = owlGraph(true, true);
  run = resumeRun(run, 1060);
  const d3 = stepNeedsDecision(run, getRunnableSteps(run, 2)[0], nodesAfterEdit);
  assert.equal(d3.needed, false);
  run = markStepRunning(run, 3, 1070);
  run = markStepCompleted(run, 3, { outputFingerprint: "BBB_REFINED", boundDirectionLabel: "B" }, 1080);

  // Step 3: Both coffee_cup (4) and tote_bag (5) mockups become runnable in parallel!
  const batch3 = getRunnableSteps(run, 2);
  assert.deepEqual(batch3.map((s) => s.nodeId), [4, 5]);
  for (const step of batch3) {
    assert.equal(stepNeedsDecision(run, step, nodesAfterEdit).needed, false);
    run = markStepRunning(run, step.nodeId, 1090);
  }
  run = markStepCompleted(run, 4, { outputFingerprint: "cup-B", boundDirectionLabel: "B" }, 1100);
  run = markStepCompleted(run, 5, { outputFingerprint: "tote-B", boundDirectionLabel: "B" }, 1110);

  assert.equal(run.phase, "completed");
  assert.deepEqual(run.steps.map((s) => s.attempts), [1, 1, 1, 1]);
});

test("R06: Partial failure on coffee_cup preserves edit & tote_bag; retry runs ONLY coffee_cup without incrementing other attempts", () => {
  const { nodes, edges } = owlGraph(true, true);
  const preflight = runWorkflowPreflight({ nodes, edges, entryNodeId: 2, aiConfig: localConfig });
  let run = createWorkflowRun(preflight, "proj-1", "run-r06", 2000);
  run = applyDirectionPick(run, "dir-b", "B", 2010);
  run = markStepRunning(run, 3, 2020);
  run = markStepCompleted(run, 3, { outputFingerprint: "BBB_REFINED" }, 2030);

  // Dispatch both mockups: cup (4) fails, tote (5) succeeds
  run = markStepRunning(run, 4, 2040);
  run = markStepRunning(run, 5, 2040);
  run = markStepFailed(run, 4, "杯子贴图渲染失败", 2050);
  run = markStepCompleted(run, 5, { outputFingerprint: "tote-B" }, 2060);

  assert.equal(run.phase, "partial_failed");
  assert.equal(run.steps.find((s) => s.nodeId === 4)?.status, "failed");
  assert.equal(run.steps.find((s) => s.nodeId === 5)?.status, "completed");

  // Retry ONLY coffee_cup (4)
  run = prepareStepRetry(run, 4, 2070);
  assert.equal(run.phase, "running");
  const next = getRunnableSteps(run, 2);
  assert.deepEqual(next.map((s) => s.nodeId), [4]);

  run = markStepRunning(run, 4, 2080);
  run = markStepCompleted(run, 4, { outputFingerprint: "cup-B-v2" }, 2090);
  assert.equal(run.phase, "completed");

  // Verify attempt counts: generate reused (0), edit (1), tote_bag (1), coffee_cup retried (2)
  assert.equal(run.steps.find((s) => s.nodeId === 2)?.attempts, 0);
  assert.equal(run.steps.find((s) => s.nodeId === 3)?.attempts, 1);
  assert.equal(run.steps.find((s) => s.nodeId === 5)?.attempts, 1);
  assert.equal(run.steps.find((s) => s.nodeId === 4)?.attempts, 2);
});

test("R02 & R09: Fixed @A/@B mockups do not require manual direction pick; pause & stop halt further dispatch", () => {
  const nodes = [
    { id: 1, kind: "brief", x: 0, y: 0, width: 320, text: "两版 4:5 爵士海报分别上墙" },
    {
      id: 2,
      kind: "generate",
      x: 500,
      y: 0,
      width: 600,
      mode: "poster",
      directionCount: 2,
      directions: [
        { id: "dA", label: "A", artwork: { mode: "poster", image: "data:image/png;base64,A" } },
        { id: "dB", label: "B", artwork: { mode: "poster", image: "data:image/png;base64,B" } },
      ],
    },
    { id: 3, kind: "mockup", x: 1200, y: -150, width: 380, upstreamDirectionLabel: "A", mockup: { sceneId: "street_wall" } },
    { id: 4, kind: "mockup", x: 1200, y: 150, width: 380, upstreamDirectionLabel: "B", mockup: { sceneId: "street_wall" } },
  ];
  const edges = [
    { from: 1, to: 2 },
    { from: 2, to: 3 },
    { from: 2, to: 4 },
  ];

  const preflight = runWorkflowPreflight({ nodes, edges, entryNodeId: 2, aiConfig: localConfig });
  let run = createWorkflowRun(preflight, "proj-2", "run-r02", 3000);
  const runnable = getRunnableSteps(run, 2);
  assert.deepEqual(runnable.map((s) => s.nodeId), [3, 4]);
  for (const step of runnable) {
    assert.equal(stepNeedsDecision(run, step, nodes).needed, false);
  }

  // Pause halts dispatch; stop cancels remaining steps permanently
  run = pauseRun(run, 3010);
  assert.deepEqual(getRunnableSteps(run, 2), []);
  run = stopRun(run, 3020);
  assert.equal(run.phase, "stopped");
  assert.deepEqual(getRunnableSteps(run, 2), []);
  assert.ok(run.steps.filter((s) => s.nodeId !== 2).every((s) => s.status === "cancelled"));
});
