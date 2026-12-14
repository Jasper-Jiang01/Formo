import assert from "node:assert/strict";
import test from "node:test";
import {
  formatBriefSourceLabel,
  organizeBriefLocally,
  parseBriefFile,
  parseBriefTextDocument,
  polishBriefLocally,
} from "../src/core/briefDocument.ts";

test("parseBriefTextDocument reads markdown/txt and flags empty docs as error", () => {
  const md = parseBriefTextDocument("回声唱片店 · 品牌简报.md", "# 回声唱片店\n黑胶与独立音乐空间", "md");
  assert.equal(md.status, "ready");
  assert.equal(md.ext, "md");
  assert.ok((md.charCount ?? 0) > 10);

  const empty = parseBriefTextDocument("空白.txt", "   \n  ", "txt");
  assert.equal(empty.status, "error");
  assert.equal(empty.error, "未识别到文字");
});

test("parseBriefFile handles readable md and unreadable scanned pdf", async () => {
  const mdFile = new File(["为「风屿」设计 330mL 无糖柚子气泡水包装"], "风屿需求.md", {
    type: "text/markdown",
  });
  const parsedMd = await parseBriefFile(mdFile);
  assert.equal(parsedMd.status, "ready");
  assert.equal(parsedMd.ext, "md");
  assert.match(parsedMd.content, /风屿/);

  const scannedPdf = new File([new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34])], "品牌资料扫描件.pdf", {
    type: "application/pdf",
  });
  const parsedPdf = await parseBriefFile(scannedPdf);
  assert.equal(parsedPdf.status, "error");
  assert.equal(parsedPdf.error, "未识别到文字");

  const objects = [
    "%PDF-1.4\n",
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
    "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n",
    "4 0 obj\n<< /Length 49 >>\nstream\nBT /F1 12 Tf 20 100 Td (Altera Brief Spec) Tj ET\nendstream\nendobj\n",
    "5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
  ];
  let pdf = objects[0]!;
  const offsets = [0];
  for (let i = 1; i < objects.length; i++) {
    offsets.push(Buffer.byteLength(pdf, "latin1"));
    pdf += objects[i]!;
  }
  const xrefPos = Buffer.byteLength(pdf, "latin1");
  pdf += "xref\n0 6\n0000000000 65535 f \n";
  for (let i = 1; i < offsets.length; i++) {
    pdf += String(offsets[i]).padStart(10, "0") + " 00000 n \n";
  }
  pdf += `trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF`;
  const textPdf = new File([Buffer.from(pdf, "latin1")], "需求说明书.pdf", {
    type: "application/pdf",
  });
  const parsedTextPdf = await parseBriefFile(textPdf);
  assert.equal(parsedTextPdf.status, "ready");
  assert.equal(parsedTextPdf.ext, "pdf");
  assert.equal(parsedTextPdf.pageCount, 1);
  assert.match(parsedTextPdf.content, /Altera Brief Spec/);
});

test("organizeBriefLocally combines doc, supplementary text, and preserves locked snippets", () => {
  const doc = parseBriefTextDocument(
    "风屿 · 包装设计需求.pdf",
    "标题：风屿气泡水\n330 mL 无糖柚子气泡水包装，强调清凉留白。",
    "pdf",
    3,
  );
  const suggestion = organizeBriefLocally("版面再留白一些，希望拿在手上有种清凉的感觉。", doc, [
    "避免使用水果照片。",
  ]);

  assert.equal(
    suggestion.sourceLabel,
    formatBriefSourceLabel(doc, "版面再留白一些"),
  );
  assert.equal(suggestion.sourceLabel, "来自 风屿 · 包装设计需求.pdf 和补充文字");
  assert.match(suggestion.text, /风屿气泡水/);
  assert.match(suggestion.text, /避免使用水果照片/);
});

test("polishBriefLocally supports concise, vivid, structured, and snippet replacement", () => {
  const base = "希望版面再留白一些。不要用水果照片。";
  const structured = polishBriefLocally(base, "structured");
  assert.match(structured, /1\. /);
  assert.match(structured, /2\. /);

  const snippetPolished = polishBriefLocally(base, "vivid", "不要用水果照片");
  assert.match(snippetPolished, /视觉层次与情绪张力/);
});
