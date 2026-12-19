export function computeStyleSourceHash(images: string[]): string {
  // Fast deterministic FNV-1a 32-bit hash over image lengths + sampled slices.
  let h = 0x811c9dc5;
  for (const img of images) {
    const sample =
      img.length <= 256
        ? img
        : `${img.length}:${img.slice(0, 96)}:${img.slice(Math.floor(img.length / 2), Math.floor(img.length / 2) + 64)}:${img.slice(-96)}`;
    for (let i = 0; i < sample.length; i++) {
      h ^= sample.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    h ^= 0x7c;
    h = Math.imul(h, 0x01000193);
  }
  return `sd_${(h >>> 0).toString(36)}_${images.length}`;
}
