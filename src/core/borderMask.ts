// Find edge-connected background. Quantized edge samples model uneven light;
// disconnected foreground areas with similar colors are left alone.
export function borderMask(p: Uint8ClampedArray, w: number, h: number, tolerance = 42) {
  if (w * h * 4 !== p.length || w < 2 || h < 2) throw new Error("图像太小，无法识别主体");
  const n = w * h,
    groups = new Map<number, number[]>(),
    edge: number[] = [];
  for (let i = 0; i < n; i++) {
    if (i >= w && i < n - w && i % w !== 0 && i % w !== w - 1) continue;
    edge.push(i);
    const j = i * 4,
      key = p[j + 3]! < 32 ? -1 : ((p[j]! >> 5) << 6) + ((p[j + 1]! >> 5) << 3) + (p[j + 2]! >> 5);
    const bin = groups.get(key) ?? [0, 0, 0, 0];
    bin[0]!++;
    for (let c = 0; c < 3; c++) bin[c + 1]! += p[j + c]!;
    groups.set(key, bin);
  }
  const colors = [...groups.entries()]
    .filter(([key, v]) => key >= 0 && v[0]! >= edge.length * 0.03)
    .sort((a, b) => b[1][0]! - a[1][0]!)
    .slice(0, 6)
    .map(([, v]) => v.slice(1).map((ch) => ch / v[0]!));
  const transparent = (groups.get(-1)?.[0] ?? 0) > edge.length * 0.6;
  const visited = new Uint8Array(n),
    queue = new Int32Array(n),
    alpha = new Uint8ClampedArray(n).fill(255);
  let end = 0;
  function check(i: number) {
    if (visited[i]) return;
    visited[i] = 1;
    const j = i * 4;
    if (
      p[j + 3]! < 32 ||
      (!transparent &&
        colors.some(
          (rgb) =>
            (rgb[0]! - p[j]!) ** 2 + (rgb[1]! - p[j + 1]!) ** 2 + (rgb[2]! - p[j + 2]!) ** 2 <=
            3 * tolerance * tolerance,
        ))
    ) {
      alpha[i] = 0;
      queue[end++] = i;
    }
  }
  edge.forEach(check);
  for (let k = 0; k < end; k++) {
    const i = queue[k]!;
    if (i >= w) check(i - w);
    if (i < n - w) check(i + w);
    if (i % w !== 0) check(i - 1);
    if (i % w !== w - 1) check(i + 1);
  }
  for (let i = 0; i < n; i++) if (!p[4 * i + 3]) alpha[i] = 0;
  const area = alpha.reduce((a, b) => a + Number(!!b), 0) / n;
  if (area < 0.002 || area > 0.98) throw new Error("没有可靠的前景边界，请手涂选区");
  return alpha;
}
