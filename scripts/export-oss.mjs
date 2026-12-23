#!/usr/bin/env node
/**
 * Formo Open-Source Package Exporter & Leak Auditor
 *
 * Builds a clean, publishable Community Edition directory (default: dist-oss/)
 * with internal ops, private beta docs, and runtime artifacts stripped,
 * and audits all exported text files for accidental secret leakage.
 *
 * Usage:
 *   node scripts/export-oss.mjs
 *   node scripts/export-oss.mjs --out /path/to/formo-oss
 */

import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const args = process.argv.slice(2);
const outFlagIdx = args.indexOf("--out");
const OUT_DIR = path.resolve(
  ROOT,
  outFlagIdx >= 0 && args[outFlagIdx + 1] ? args[outFlagIdx + 1] : "dist-oss",
);

const EXCLUDED_DIRS = new Set([
  ".git",
  "node_modules",
  "dist",
  "dist-oss",
  "runtime",
  "eval-out",
  "test-results",
  "playwright-report",
  "coverage",
  "legacy",
  "archive",
  "design",
  "models",
]);

const EXCLUDED_PREFIXES = [
  "deploy/ops",
  "server/ops",
  "docs/audit",
  "scripts/pack-ops.mjs",
];

const EXCLUDED_FILE_PATTERNS = [
  /^\.env($|\.(?!example$).*)/,
  /^\.DS_Store$/,
  /\.log$/,
  /\.sqlite($|-wal$|-shm$)/,
  /\.pem$|\.key$|\.p12$|\.gguf$|\.safetensors$|\.onnx$/,
  /^Formo-自动规划.*\.md$/,
  /^docs\/(01|02|03|11|12|13|14|17)-.*\.md$/,
  /^tests\/formo-(ops|sentinel).*\.test\.mjs$/,
];

const SECRET_PATTERNS = [
  { name: "OpenAI / OpenRouter key", regex: /\bsk-(?:proj-|or-v1-)?[A-Za-z0-9_-]{24,}\b/ },
  { name: "AWS access key", regex: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: "Private key header", regex: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
  { name: "Hardcoded ARK key", regex: /ARK_API_KEY=[A-Za-z0-9-]{20,}/ },
  { name: "Hardcoded Zpay key", regex: /ZPAY_PKEY=[A-Za-z0-9]{16,}/ },
];

const TEXT_EXTENSIONS = new Set([
  ".ts",
  ".tsx",
  ".js",
  ".mjs",
  ".cjs",
  ".json",
  ".md",
  ".yml",
  ".yaml",
  ".html",
  ".css",
  ".sh",
  ".example",
  ".txt",
]);

function shouldExclude(relPath, isDir) {
  const normalized = relPath.split(path.sep).join("/");
  const base = path.basename(normalized);
  if (isDir && EXCLUDED_DIRS.has(base)) return true;
  if (EXCLUDED_PREFIXES.some((p) => normalized === p || normalized.startsWith(`${p}/`))) {
    return true;
  }
  if (!isDir && EXCLUDED_FILE_PATTERNS.some((re) => re.test(normalized) || re.test(base))) {
    return true;
  }
  return false;
}

let copiedFiles = 0;
const findings = [];

function copyTree(srcDir, dstDir, relBase = "") {
  fs.mkdirSync(dstDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const rel = relBase ? path.join(relBase, entry.name) : entry.name;
    const srcPath = path.join(srcDir, entry.name);
    const dstPath = path.join(dstDir, entry.name);

    if (shouldExclude(rel, entry.isDirectory())) continue;

    if (entry.isDirectory()) {
      copyTree(srcPath, dstPath, rel);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, dstPath);
      copiedFiles += 1;

      const ext = path.extname(entry.name).toLowerCase();
      if (TEXT_EXTENSIONS.has(ext) || entry.name === "Dockerfile" || entry.name === "LICENSE") {
        const content = fs.readFileSync(dstPath, "utf8");
        for (const rule of SECRET_PATTERNS) {
          if (rule.regex.test(content)) {
            findings.push({ file: rel, rule: rule.name });
          }
        }
      }
    }
  }
}

fs.rmSync(OUT_DIR, { recursive: true, force: true });
copyTree(ROOT, OUT_DIR);

// Clean internal ops scripts from exported package.json
const pkgPath = path.join(OUT_DIR, "package.json");
if (fs.existsSync(pkgPath)) {
  const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
  if (pkg.scripts) {
    delete pkg.scripts.ops;
    delete pkg.scripts["ops:pack"];
  }
  fs.writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`, "utf8");
}

console.log(`✔ Exported ${copiedFiles} open-source files to ${path.relative(ROOT, OUT_DIR) || OUT_DIR}`);

if (findings.length > 0) {
  console.error("✖ Potential secret leaks detected in exported package:");
  for (const f of findings) {
    console.error(`  - ${f.file}: ${f.rule}`);
  }
  process.exit(1);
}

console.log("✔ Secret & privacy audit passed (0 leaks detected)");
console.log("");
console.log("Next steps to publish a clean GitHub repository:");
console.log(`  cd ${path.relative(ROOT, OUT_DIR) || OUT_DIR}`);
console.log("  git init -b main && git add . && git commit -m \"feat: initial open-source release of Formo\"");
console.log("  git remote add origin https://github.com/<your-org>/Formo.git && git push -u origin main");
