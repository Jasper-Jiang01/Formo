// Private, standalone Google Apps Script. Replace only the public origin.
const ORIGIN = "https://formo.example.invalid";

function installFormo() {
  const result = probe_();
  console.log(JSON.stringify(result));
  if (result.some(Boolean)) throw Error("健康基线未通过，未安装");
  if (!Session.getEffectiveUser().getEmail()) throw Error("无法确认本人邮箱");
  if (!ScriptApp.getProjectTriggers().some(t => t.getHandlerFunction() === "checkFormo")) {
    ScriptApp.newTrigger("checkFormo").timeBased().everyMinutes(1).create();
  }
  console.log("Formo 监控已启用");
}

function probe_() {
  return ["/healthz", "/"].map((path, i) => {
    let response;
    try {
      response = UrlFetchApp.fetch(ORIGIN + path, {
        followRedirects: false, muteHttpExceptions: true, timeoutSeconds: 5,
        headers: {"Cache-Control": "no-cache"}
      });
    } catch {
      return "探测请求失败，需异地复核";
    }
    const code = response.getResponseCode();
    if (code !== 200) return "HTTP " + code;
    const text = response.getContentText();
    if (i === 1) return /<title\b[^>]*>[^<]*\bFormo\b[^<]*<\/title>/i.test(text) ? "" : "首页标题不符";
    try {
      return JSON.parse(text)?.ok === true ? "" : "健康状态不符";
    } catch {
      return "健康响应非 JSON";
    }
  });
}

function sendEvent_(kind, summary, stamp) {
  const subject = "[Formo Sentinel] " + kind + " " + stamp;
  MailApp.sendEmail(Session.getEffectiveUser().getEmail(), subject,
    "北京时间 " + stamp + "\n" + summary + "\n单点探测，仅作可用性提示。");
}

function checkFormo() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;
  try {
    const store = PropertiesService.getScriptProperties();
    const state = JSON.parse(store.getProperty("formo") || '{"bad":[false,false],"queue":[]}');
    const first = probe_();
    let current = first;
    if (first.some((err, i) => err && !state.bad[i])) {
      Utilities.sleep(15000);
      current = probe_();
    }
    const changes = [];
    current.forEach((err, i) => {
      const name = i ? "首页" : "健康接口";
      if (err && first[i] && !state.bad[i]) {
        state.bad[i] = true;
        changes.push(name + " 连续两次异常，复查结果 " + err);
      } else if (!err && state.bad[i]) {
        state.bad[i] = false;
        changes.push(name + " 已恢复");
      }
    });
    if (changes.length) {
      state.queue.push([state.bad.some(Boolean) ? "ALERT" : "RECOVERED",
        changes.join("\n") + "\n当前异常项 " + (["健康接口", "首页"].filter((_, i) => state.bad[i]).join(" ") || "无"),
        stamp_()]);
      state.queue = state.queue.slice(-12);
      store.setProperty("formo", JSON.stringify(state));
    }
    while (state.queue.length) {
      sendEvent_(...state.queue[0]);
      state.queue.shift();
      store.setProperty("formo", JSON.stringify(state));
    }
  } finally {
    lock.releaseLock();
  }
}

function stamp_() {
  return Utilities.formatDate(new Date(), "Asia/Shanghai", "yyyy-MM-dd HH:mm:ss");
}

function drillFormo() {
  sendEvent_("DRILL", "【演练】模拟健康接口连续两次异常，随后恢复。线上未受影响。", stamp_());
}
