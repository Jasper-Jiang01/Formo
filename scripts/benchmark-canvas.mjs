// Offline, synthetic workload. Compare runs on the same machine after npm run build.
import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { source } from "../tests/source.mjs";
import { makeBlob, packWorkspace } from "../src/core/assetStorage.ts";
const { useCanvasStore: store } = await import(source("store/canvasStore.ts"));
const html = readFileSync("dist/index.html", "utf8");
const scripts = [...html.matchAll(/(?:href|src)="(\/assets\/[^"]+\.js)"/g)].map(m => m[1]);
const sizes = scripts.map(path => readFileSync("dist" + path));
console.log("Entry JS (HTML + modulepreload), raw / gzip bytes:",
  sizes.reduce((n,b) => n+b.length,0), sizes.reduce((n,b) => n+gzipSync(b).length,0));
async function measure(label, run) {
  const times = [];
  await run();
  for (let i = 0; i < 9; i++) {
    const start = performance.now();
    await run();
    times.push(performance.now() - start);
  }
  console.log(label, times.sort((a,b) => a-b)[4].toFixed(2), "ms median");
}
const art = store.getState().nodes.find(n => n.kind === "generate").directions[0].artwork;
const image = "data:image/png;base64," + Buffer.alloc(2 * 1024 * 1024, 127).toString("base64");
const nodes = Array.from({ length: 1000 }, (_, i) => ({
  id: i + 1, kind: "asset", x: i * 320, y: 50, width: 280, image,
}));
store.setState({ nodes, edges: [], hydrated: false });
await measure("1000 nodes, 500 position batches (store only)", () => {
  for (let i = 0; i < 500; i++) store.getState().moveNodesBatch([{ id: 1, x: i, y: 12 }]);
});
await measure("1000 nodes, 1000 viewport updates (store only)", () => {
  for (let i = 0; i < 1000; i++) store.getState().setViewportState([i, i], 0.7);
});
const versions = Array.from({ length: 1200 }, (_, i) => ({
  label: String(i), data: { artwork: { ...art, title: "v" + i, image } },
}));
const doc = { nodes: [{ id: 1, kind: "edit", versions }], edges: [], collections: [] };
await measure("Pack 1200 revisions sharing one image (warm)", () => packWorkspace(doc));
await measure("Decode 2 MiB image into Blob", () => makeBlob(image));
