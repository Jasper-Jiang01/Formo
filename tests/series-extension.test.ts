import assert from "node:assert/strict";
import test from "node:test";
import "./source.mjs";
import {
  generateSeriesFromArtwork,
  syncSeriesFromUpstream,
  syncSeriesItems,
  toggleSeriesItemLock,
} from "../src/core/seriesEngine.ts";
import { connection } from "../src/features/exploration/graph.ts";
import type { ArtworkSpec } from "../src/core/types.ts";

const sampleArt: ArtworkSpec = {
  mode: "poster",
  layout: "ticket",
  ratio: "3:4",
  bg: "#261421",
  fg: "#FFF4E8",
  accent: "#FF6B4A",
  colors: ["#261421", "#5B213A", "#FF6B4A", "#FFBE5C", "#FFF4E8"],
  title: "夏日音乐节",
  sub: "08.16 19:00 · 滨江公园",
  badge: "早鸟票",
  cta: "立即购票",
};

test("seriesEngine generates 4 responsive formats with adapted layouts", () => {
  const items = generateSeriesFromArtwork(sampleArt);
  assert.equal(items.length, 4);
  assert.deepEqual(
    items.map((i) => i.ratio),
    ["3:4", "1:1", "16:9", "9:16"],
  );
  const banner = items.find((i) => i.id === "banner")!;
  const story = items.find((i) => i.id === "story")!;
  assert.equal(banner.artwork.layout, "split", "16:9 banner should adapt to horizontal split layout");
  assert.equal(story.artwork.layout, "hero", "9:16 story should adapt to tall hero layout");
});

test("seriesEngine live-syncs unlocked items while keeping locked banner frozen", () => {
  const initial = generateSeriesFromArtwork(sampleArt);
  const withBannerLocked = toggleSeriesItemLock(initial, "banner");

  const synced = syncSeriesItems(withBannerLocked, {
    sub: "08.23 20:00 · 改期至下周",
    palette: {
      bg: "#10162B",
      fg: "#F3F6FF",
      accent: "#6247EF",
      colors: ["#10162B", "#1F2B54", "#6247EF", "#38BDF8", "#F3F6FF"],
    },
  });

  const poster = synced.find((i) => i.id === "poster")!;
  const square = synced.find((i) => i.id === "square")!;
  const banner = synced.find((i) => i.id === "banner")!;
  const story = synced.find((i) => i.id === "story")!;

  assert.equal(poster.artwork.sub, "08.23 20:00 · 改期至下周");
  assert.equal(square.artwork.bg, "#10162B");
  assert.equal(story.artwork.accent, "#6247EF");
  // Locked banner must stay completely untouched
  assert.equal(banner.locked, true);
  assert.equal(banner.artwork.sub, "08.16 19:00 · 滨江公园");
  assert.equal(banner.artwork.bg, "#261421");
});

test("seriesEngine syncSeriesFromUpstream preserves locked items and graph allows mix/edit/generate -> series", () => {
  const initial = toggleSeriesItemLock(generateSeriesFromArtwork(sampleArt), "square");
  const updatedUpstream: ArtworkSpec = { ...sampleArt, title: "秋日爵士之夜" };
  const resynced = syncSeriesFromUpstream(initial, updatedUpstream);

  assert.equal(resynced.find((i) => i.id === "poster")!.artwork.title, "秋日爵士之夜");
  assert.equal(resynced.find((i) => i.id === "square")!.artwork.title, "夏日音乐节");

  const ok = connection(
    [
      { id: 1, kind: "mix" },
      { id: 2, kind: "series" },
    ],
    [],
    1,
    2,
  );
  assert.equal(ok.error, undefined);

  const bad = connection(
    [
      { id: 1, kind: "brief" },
      { id: 2, kind: "series" },
    ],
    [],
    1,
    2,
  );
  assert.ok(bad.error, "brief should not connect directly to series");
});
