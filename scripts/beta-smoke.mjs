// Run after npm run build. No .env, external requests, provider credentials or customer databases.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";

const probe = createServer();
probe.listen(0, "127.0.0.1");
await once(probe, "listening");
const port = probe.address().port;
await new Promise(resolve => probe.close(resolve));
const origin = "http://127.0.0.1:" + port;
const dir = await mkdtemp(path.join(tmpdir(), "formo-beta-"));
const token = randomBytes(32).toString("hex");
const env = {
  ALTERA_PLATFORM_ENABLED:"1", ALTERA_API_PORT:String(port), ALTERA_SERVE_DIST:"1",
  ALTERA_USAGE_DB:path.join(dir,"usage.sqlite"), ALTERA_METRICS_TOKEN:token,
  ALTERA_INVITE_ONLY:"1", ALTERA_DEFAULT_TIER:"free", ARK_API_KEY:"test-only",
};
async function boot(check) {
  const child = spawn(process.execPath, ["server/start.ts"], { env, stdio:["ignore","pipe","inherit"] });
  const exited = once(child,"exit");
  try {
    const started = await Promise.race([once(child.stdout,"data"), exited.then(() => null)]);
    assert.ok(started, "服务未启动");
    await check();
  } finally {
    if (child.exitCode === null) child.kill("SIGTERM");
    await exited;
  }
}
const api = (p, data) => fetch(origin+"/api/v1/"+p, {
  method: data ? "POST":"GET", headers:{origin,"content-type":"application/json"},
  body:data ? JSON.stringify(data) : undefined, signal:AbortSignal.timeout(8000),
});
try {
  const files = await readdir("dist/assets");
  assert.ok(!files.some(f=>f.endsWith(".map")), "生产站点不应暴露源码映射");
  for (const file of files.filter(f=>f.endsWith(".js"))) {
    const js = await readFile(path.join("dist/assets",file),"utf8");
    for (const [key, secret] of Object.entries(process.env)) {
      if (!key.startsWith("VITE_") && /(?:API_KEY|GATEWAY_KEY|METRICS_TOKEN)$/.test(key) && secret?.length >= 12)
        assert.ok(!js.includes(secret), "前端包含服务端凭据 " + key);
    }
  }
  await boot(async () => {
    assert.equal((await (await fetch(origin+"/healthz")).json()).ok,true);
    for (const entry of ["/","/website.html","/share.html"]) {
      const response = await fetch(origin+entry);
      assert.equal(response.status,200);
      const html = await response.text();
      const script = html.match(/src="(\/assets\/[^"]+\.js)"/)?.[1];
      assert.ok(script);
      assert.equal((await fetch(origin+script)).status,200);
    }
    const cap = await (await api("capabilities")).json();
    assert.equal(cap.authRequired,true);
    assert.equal(cap.usage.limit,0);
    assert.equal((await fetch(origin+"/readyz")).status,200);
    assert.equal(cap.tier.id,"free");
    assert.equal((await api("explorations",{})).status,401);
    assert.equal((await api("shares",{})).status,401);
    assert.equal((await api("metrics/daily")).status,403);
    assert.equal((await api("events",{event:"landing_view",sessionId:"smoke-test"})).status,202);
  });
  await boot(async () => {
    const res=await fetch(origin+"/api/v1/metrics/daily",{headers:{authorization:"Bearer "+token}});
    assert.equal(res.status,200);
    assert.equal((await res.json()).days.reduce((n,d)=>n+d.counts.landing_view,0),1);
  });
  console.log("✓ 生产静态资源、健康检查、邀请限制、统计权限、SQLite 重启恢复");
} finally {
  await rm(dir,{recursive:true,force:true});
}
