import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("../deploy/ops/formo-sentinel.gs", import.meta.url), "utf8");
const healthy = '{"ok":true}';
const home = "<title>Formo · Studio</title>";

function harness(...responses) {
  const sent = [], triggers = [];
  let saved, locked = false;
  const ctx = vm.createContext({
    console: { log() {} },
    Session: { getEffectiveUser: () => ({ getEmail: () => "me@example.invalid" }) },
    UrlFetchApp: {
      fetch(url, options) {
        if (options.followRedirects !== false || options.timeoutSeconds !== 5) throw Error("options");
        const result = responses.shift();
        if (result == null) throw Error("timeout");
        return {
          getResponseCode: () => typeof result === "number" ? result : 200,
          getContentText: () => result,
        };
      },
    },
    ScriptApp: {
      getProjectTriggers: () => triggers,
      newTrigger: (fn) => ({ timeBased: () => ({ everyMinutes: (n) => ({
        create: () => triggers.push({ getHandlerFunction: () => fn, n }),
      }) }) }),
    },
    MailApp: { sendEmail: (...args) => sent.push(args) },
    Utilities: { sleep: ms => assert.equal(ms, 15000), formatDate: () => "12:00:00" },
    LockService: { getScriptLock: () => ({
      tryLock: () => !locked && (locked = true),
      releaseLock: () => { locked = false; },
    }) },
    PropertiesService: { getScriptProperties: () => ({
      getProperty: () => saved, setProperty: (_, value) => { saved = value; },
    }) },
  });
  vm.runInContext(source, ctx);
  return { ctx, sent, triggers };
}

test("Sentinel refuses invalid baseline and installs a single minute trigger", () => {
  const { ctx, triggers } = harness('{"ok":"true"}', home, healthy, "<title>Caddy works!</title>",
    healthy, home, healthy, home);
  assert.throws(ctx.installFormo, /基线/);
  assert.throws(ctx.installFormo, /基线/);
  assert.equal(triggers.length, 0);
  ctx.installFormo();
  ctx.installFormo();
  assert.equal(triggers.length, 1);
  assert.equal(triggers[0].n, 1);
  assert.equal(triggers[0].getHandlerFunction(), "checkFormo");
});

test("Sentinel confirms the same endpoint, deduplicates, and reports recovery once", () => {
  const { ctx, sent } = harness(null, home, healthy, 502,
    503, home, 503, home, null, home, healthy, home, healthy, home);
  ctx.checkFormo();
  assert.equal(sent.length, 0);
  for (let i = 0; i < 4; i++) ctx.checkFormo();
  assert.deepEqual(sent.map(m => m[1]), [
    "[Formo Sentinel] ALERT 12:00:00",
    "[Formo Sentinel] RECOVERED 12:00:00",
  ]);
  assert.match(sent[0][2], /健康接口.*503/);
});

test("Sentinel retries failed delivery, strips remote text and keeps drill isolated", () => {
  const { ctx, sent } = harness("secret", 302, "secret", 302, healthy, 302, healthy, home);
  const deliver = ctx.MailApp.sendEmail;
  ctx.MailApp.sendEmail = () => { throw Error("quota"); };
  assert.throws(ctx.checkFormo, /quota/);
  ctx.MailApp.sendEmail = deliver;
  ctx.checkFormo();
  ctx.drillFormo();
  ctx.checkFormo();
  assert.deepEqual(sent.map(m => m[1].split(" ")[2]), ["ALERT", "ALERT", "DRILL", "RECOVERED"]);
  assert.match(sent[1][2], /当前异常项 首页/);
  assert.ok(sent.every(([to,,body]) => to === "me@example.invalid" && !body.includes("secret")));
});
