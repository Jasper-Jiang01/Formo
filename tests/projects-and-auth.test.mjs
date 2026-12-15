import { test } from "node:test";
import assert from "node:assert/strict";
import { source } from "./source.mjs";

const { buildTemplateWorkspace } = await import(source("core/projects.ts"));
const { isSupabaseConfigured, sendEmailOtp } = await import(source("core/auth.ts"));

test("project templates build valid blank, icon-color, and poster-demo workspaces", () => {
  const blank = buildTemplateWorkspace("空白测试", "blank");
  assert.equal(blank.projectName, "空白测试");
  assert.equal(blank.nodes.length, 1);
  assert.equal(blank.nodes[0]?.kind, "brief");

  const icon = buildTemplateWorkspace("图标配色", "icon-color");
  assert.equal(icon.nodes.length, 3);
  assert.equal(icon.edges.length, 2);
  const gen = icon.nodes.find((n) => n.kind === "generate");
  assert.equal(gen?.mode, "visual");
  assert.equal(gen?.visualTarget, "subject");

  const demo = buildTemplateWorkspace("海报示例", "poster-demo");
  assert.ok(demo.nodes.length >= 5);
  assert.ok(demo.edges.length >= 5);
});

test("Supabase auth gracefully reports unconfigured env without throwing", async () => {
  assert.equal(isSupabaseConfigured(), false);
  const res = await sendEmailOtp("test@example.com");
  assert.ok(res.error);
  assert.match(res.error, /Supabase/);
});
