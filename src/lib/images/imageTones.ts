/** Up to five representative colors from RGBA pixels, dark to light. */
export const pickTones = (pixels: ArrayLike<number>, limit = 5): string[] => {
  const bins = new Map<number, { r: number; g: number; b: number; count: number }>();
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3] < 128) continue;
    const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2];
    const key = (r >> 5) << 6 | (g >> 5) << 3 | b >> 5;
    const bin = bins.get(key);
    if (bin) { bin.r += r; bin.g += g; bin.b += b; bin.count++; } else bins.set(key, { r, g, b, count: 1 });
  }
  // Small saturated areas identify an image better than one more shade of its background.
  const ranked = [...bins.values()].map(({ r, g, b, count }) => {
    const color = [r / count, g / count, b / count];
    return { color, weight: count * (1 + (Math.max(...color) - Math.min(...color)) / 64) };
  }).sort((a, b) => b.weight - a.weight);
  const picked: number[][] = [];
  for (const distance of [72, 40, 20]) {
    for (const { color } of ranked) {
      if (picked.length === limit) break;
      if (picked.every(other => Math.hypot(...color.map((value, i) => value - other[i])) >= distance)) picked.push(color);
    }
  }
  const luma = ([r, g, b]: number[]) => .2126 * r + .7152 * g + .0722 * b;
  return picked.sort((a, b) => luma(a) - luma(b)).map(color => `rgb(${color.map(Math.round).join(' ')})`);
};
