// Offline contract probe. Synthetic account and in-memory ledger. Only the bundled demo photo is read.
import { createPlatform } from "../../server/platform.ts";
import { Budget } from "../../server/budget.ts";
import { Readable } from "node:stream";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const env = {
  ALTERA_PLATFORM_ENABLED: "1",
  ARK_API_KEY: "fixture",
  ALTERA_ARK_EDIT: "doubao-seedream-4-0-20260415",
  ALTERA_ARK_EDIT_HIGH: "doubao-seedream-4-0-20260415",
};
const budget = new Budget(":memory:", env);
const payloads = [];
let b64;
const api = createPlatform(env, {
  file: ":memory:",
  budget,
  transport: async (_url, options) => {
    payloads.push(JSON.parse(options.body));
    return Response.json({ data: [{ b64_json: b64 }] });
  },
});
let cookie = "";
const request = (url, body) =>
  new Promise((resolve, reject) => {
    const req = Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []);
    const res = {
      destroyed: false,
      once() {},
      on() {},
      removeListener() {},
      setHeader(k, v) {
        if (k.toLowerCase() === "set-cookie") cookie = v.split(";")[0];
      },
      end(s) {
        resolve({ status: this.statusCode, data: JSON.parse(s) });
      },
    };
    Object.assign(req, {
      url,
      method: body ? "POST" : "GET",
      headers: {
        cookie,
        host: "127.0.0.1:5179",
        origin: "http://127.0.0.1:5179",
        "content-type": "application/json",
      },
    });
    Promise.resolve(api(req, res)).catch(reject);
  });
try {
  const { catalog } = (await request("/capabilities")).data;
  for (const [type, quality] of [
    ["png", "balanced"],
    ["jpeg", "balanced"],
    ["jpeg", "high"],
  ]) {
    b64 =
      type === "jpeg"
        ? readFileSync("public-assets/website/previews/poppy.jpg").toString("base64")
        : "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRz0AAAAASUVORK5CYII=";
    const job = {
      task: "edit",
      quality,
      requestId: randomUUID(),
      version: catalog[quality].edit.version,
      body: { image: "data:image/" + type + ";base64," + b64, prompts: ["将背景换成蓝色"] },
    };
    const before = (await request("/usage")).data.available;
    const answer = await request("/explorations", job);
    const after = (await request("/usage")).data.available;
    const state = (await request("/explorations/" + job.requestId)).data.status;
    console.log(type, quality, answer.status, state, "charged", before - after);
    assert.ok(state);
  }
  assert.equal(payloads.length, 3);
  console.log(
    "identical JPEG provider request bodies across balanced/high",
    JSON.stringify(payloads[1]) === JSON.stringify(payloads[2]),
  );
} finally {
  budget.close();
}
