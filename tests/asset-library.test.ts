import "./source.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { isSafeExternalUrl, extractPageImageMeta } from "../server/assetFetch.ts";
import { extractImageUrlFromHtml, normalizeExternalUrl } from "../src/core/webAssetImport.ts";
import { mergeAssetCollections } from "../src/core/assetLibraryStorage.ts";
import { createLocalAssetRepository } from "../src/core/assetRepository.ts";
import type { Collection } from "../src/core/assetStorage.ts";
import { buildRecipeFile } from "../src/core/recipe.ts";

test("isSafeExternalUrl allows public http/https URLs and blocks private/SSRF targets", () => {
  assert.ok(isSafeExternalUrl("https://images.unsplash.com/photo-123.jpg"));
  assert.ok(isSafeExternalUrl("http://dribbble.com/shots/123"));

  assert.equal(isSafeExternalUrl("http://localhost:5179/api"), null);
  assert.equal(isSafeExternalUrl("http://127.0.0.1/secret"), null);
  assert.equal(isSafeExternalUrl("http://192.168.1.10/img.png"), null);
  assert.equal(isSafeExternalUrl("http://10.0.0.5/img.png"), null);
  assert.equal(isSafeExternalUrl("http://169.254.169.254/latest/meta-data"), null);
  assert.equal(isSafeExternalUrl("http://172.16.0.1/internal"), null);
  assert.equal(isSafeExternalUrl("file:///etc/passwd"), null);
  assert.equal(isSafeExternalUrl("https://user:pass@example.com/a.png"), null);
});

test("extractPageImageMeta extracts og:image, twitter:image, title and resolves relative URLs", () => {
  const html = `
    <html>
      <head>
        <title>Poster Inspiration &amp; Archive</title>
        <meta property="og:image" content="/covers/hero-poster.webp" />
      </head>
      <body><img src="/logo.png" /></body>
    </html>
  `;
  const meta = extractPageImageMeta(html, "https://example.design/works/42");
  assert.equal(meta.title, "Poster Inspiration & Archive");
  assert.equal(meta.imageUrl, "https://example.design/covers/hero-poster.webp");

  const fallbackHtml = `
    <html>
      <head><meta name="twitter:title" content="Swiss Grid" /></head>
      <body>
        <img src="/favicon.png" />
        <img src="https://cdn.example.design/art/swiss-01.jpg" />
      </body>
    </html>
  `;
  const meta2 = extractPageImageMeta(fallbackHtml, "https://example.design/grid");
  assert.equal(meta2.title, "Swiss Grid");
  assert.equal(meta2.imageUrl, "https://cdn.example.design/art/swiss-01.jpg");
});

test("webAssetImport normalizes bare URLs and extracts dragged <img> URLs from HTML", () => {
  assert.equal(
    normalizeExternalUrl("unsplash.com/photos/abc"),
    "https://unsplash.com/photos/abc",
  );
  assert.equal(
    normalizeExternalUrl("https://cdn.site.com/a.png?w=800"),
    "https://cdn.site.com/a.png?w=800",
  );
  assert.equal(normalizeExternalUrl("not a url"), null);

  assert.equal(
    extractImageUrlFromHtml('<a href="x"><img src="https://img.site.com/pic.jpg?a=1&amp;b=2" /></a>'),
    "https://img.site.com/pic.jpg?a=1&b=2",
  );
});

test("AssetRepository filters by sourceType and searches sourceUrl domains, and mergeAssetCollections deduplicates", () => {
  let list: Collection[] = [];
  const repo = createLocalAssetRepository(
    () => list,
    (next) => {
      list = next;
    },
  );
  const webEntry = repo.saveAsset({
    name: "极简海报",
    board: false,
    sourceType: "web",
    sourceUrl: "https://www.behance.net/gallery/123",
    tags: ["behance.net", "网页采集"],
    items: [{ image: "data:image/png;base64,AAAA" }],
  });
  const genEntry = repo.saveAsset({
    name: "A · 赛博霓虹",
    board: false,
    sourceType: "generated",
    tags: ["AI生成"],
    items: [{ image: "data:image/png;base64,BBBB" }],
  });

  assert.equal(repo.listAssets({ sourceType: "web" }).length, 1);
  assert.equal(repo.listAssets({ sourceType: "generated" }).length, 1);
  assert.equal(repo.listAssets({ keyword: "behance" })[0]?.id, webEntry.id);

  const merged = mergeAssetCollections([genEntry], [genEntry, webEntry]);
  assert.deepEqual(
    merged.map((c) => c.id),
    [genEntry.id, webEntry.id],
  );
});

test("saveDirectionToLibrary saves generated visual image once, deduplicates repeats, and never leaks into recipes", async () => {
  const { useCanvasStore } = await import("../src/store/canvasStore.ts");
  const prev = useCanvasStore.getState();
  const sampleImage = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB";
  useCanvasStore.setState({
    collections: [],
    nodes: [
      {
        id: 101,
        kind: "generate",
        x: 0,
        y: 0,
        width: 668,
        mode: "visual",
        status: "ready",
        directions: [
          {
            id: "dir-1",
            label: "A",
            concept: "液态玻璃质感",
            rationale: "高反光极简构图",
            artwork: {
              mode: "visual",
              image: sampleImage,
              isAiGeneratedImage: true,
              nativeSize: [1024, 1024],
              ratio: "1:1",
              layout: "hero",
              bg: "#111111",
              fg: "#ffffff",
              accent: "#6247EF",
              colors: ["#111111", "#6247EF", "#FFFFFF"],
              title: "",
              sub: "",
              badge: "",
              cta: "",
            },
          },
        ],
      },
    ],
    edges: [],
  });

  try {
    await useCanvasStore.getState().saveDirectionToLibrary(101, 0);
    assert.equal(useCanvasStore.getState().collections.length, 1);
    const saved = useCanvasStore.getState().collections[0]!;
    assert.equal(saved.sourceType, "generated");
    assert.equal(saved.items[0]?.image, sampleImage);
    assert.match(saved.name, /液态玻璃质感/);

    // Repeat click deduplicates cleanly
    await useCanvasStore.getState().saveDirectionToLibrary(101, 0);
    assert.equal(useCanvasStore.getState().collections.length, 1);

    // Recipe export remains sanitized
    const recipeJson = JSON.stringify(
      buildRecipeFile("测试", useCanvasStore.getState().nodes, useCanvasStore.getState().edges),
    );
    assert.ok(!recipeJson.includes(sampleImage));
  } finally {
    useCanvasStore.setState({
      collections: prev.collections,
      nodes: prev.nodes,
      edges: prev.edges,
    });
  }
});
