import { execFile } from "node:child_process";
import { copyFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import type { Connect } from "vite";

import { createRequire } from "node:module";
import type { Worker } from "tesseract.js";
const resolve = createRequire(import.meta.url).resolve;
let scanner: Worker | undefined;
let timer: NodeJS.Timeout | undefined;
let queue = Promise.resolve();
// Single, lazily loaded CPU worker. Read only packaged dictionaries, never a CDN.
async function scan(data: Buffer) {
  const { default: t } = await import("tesseract.js");
  clearTimeout(timer);
  if (!scanner) {
    const dir = await mkdtemp(path.join(tmpdir(), "altera-ocr-"));
    try {
      for (const lang of ["eng", "chi_sim"]) {
        const name = lang + ".traineddata.gz";
        await copyFile(
          resolve("@tesseract.js-data/" + lang + "/4.0.0_best_int/" + name),
          path.join(dir, name),
        );
      }
      scanner = await t.createWorker("eng+chi_sim", t.OEM.LSTM_ONLY, {
        langPath: dir,
        cacheMethod: "none",
        errorHandler: () => {
          /* rejected worker jobs are handled below */
        },
      });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
  const worker = scanner;
  try {
    await worker.setParameters({ tessedit_pageseg_mode: t.PSM.SPARSE_TEXT });
    const { data: page } = await worker.recognize(data, {}, { blocks: true });
    const lines = (page.blocks ?? [])
      .flatMap((b) => b.paragraphs.flatMap((p) => p.lines))
      .filter((l) => l.confidence >= 45)
      .map((l) => l.text.trim().slice(0, 128))
      .filter(Boolean)
      .slice(0, 100);
    return { lines };
  } finally {
    timer = setTimeout(() => {
      if (scanner === worker) {
        scanner = undefined;
        void worker.terminate();
      }
    }, 60_000);
    timer.unref();
  }
}

let compiled: Promise<string> | undefined;
async function compile() {
  const folder = await mkdtemp(path.join(tmpdir(), "altera-vision-"));
  const out = path.join(folder, "vision");
  try {
    await promisify(execFile)(
      "/usr/bin/swiftc",
      [
        "-module-cache-path",
        path.join(folder, "modules"),
        path.join(import.meta.dirname, "LocalVision.swift"),
        "-o",
        out,
      ],
      { timeout: 120_000 },
    );
    await rm(path.join(folder, "modules"), { recursive: true, force: true });
    return out;
  } catch (error) {
    await rm(folder, { recursive: true, force: true });
    throw error;
  }
}
let running = 0;
export const localVision: Connect.NextHandleFunction = async (req, res) => {
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "no-store");
  const fail = (code: number) => {
    res.statusCode = code;
    res.end('{"error":"本机视觉服务不可用"}');
  };
  const command = req.url === "/mask" ? "mask" : req.url === "/ocr" ? "ocr" : null;
  const host = req.headers.host;
  if (
    !command ||
    req.method !== "POST" ||
    !host ||
    !/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(host) ||
    !["http://" + host, "https://" + host].includes(req.headers.origin || "") ||
    !/^image\/(png|jpeg)$/.test(req.headers["content-type"] || "")
  )
    return fail(403);
  if (command === "mask" && process.platform !== "darwin") return fail(501);
  if (running >= 8) return fail(429);
  running++;
  try {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 5 * 1024 * 1024) return fail(413);
      chunks.push(chunk);
    }
    const data = Buffer.concat(chunks);
    if (command === "ocr") {
      if (
        req.headers["content-type"] !== "image/png" ||
        data.length < 24 ||
        !data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) ||
        data.readUInt32BE(16) > 2048 ||
        data.readUInt32BE(20) > 2048
      )
        return fail(400);
      const job = queue.then(() => (res.destroyed ? undefined : scan(data)));
      queue = job.then(
        () => {},
        () => {},
      );
      const report = await job;
      if (!res.destroyed) res.end(JSON.stringify(report));
      return;
    }
    compiled ??= compile();
    const binary = await compiled;
    if (res.destroyed) return;
    await new Promise<void>((done) => {
      const proc = execFile(
        binary,
        [command],
        { timeout: 25_000, maxBuffer: 6 * 1024 * 1024 },
        (err, data) => {
          if (!res.destroyed) {
            if (err) fail(422);
            else res.end(data);
          }
          done();
        },
      );
      res.once("close", () => {
        if (proc.exitCode === null) proc.kill();
      });
      proc.stdin?.on("error", () => {});
      proc.stdin?.end(data);
    });
  } catch {
    fail(503);
  } finally {
    running--;
  }
};
