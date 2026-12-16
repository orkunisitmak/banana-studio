import { editRegionPixels, getEditRegionLayers, type ImageEditRegion } from './imageEditRegion.js';

const MAX_FEATHER = 8;
type PixelBytes = Uint8Array | Uint8ClampedArray;
const featherCap = (area: { width: number; height: number }) =>
  Math.min(MAX_FEATHER, Math.floor(Math.min(area.width, area.height) / 12)) + 1;

/** Emit half-open canvas spans directly into each consumer's working buffer. */
const forEachEditSpan = (
  region: ImageEditRegion, width: number, height: number,
  bounds: { left: number; top: number; width: number; height: number },
  paint: (y: number, start: number, end: number, cap: number) => void,
) => {
  const right = bounds.left + bounds.width, bottom = bounds.top + bounds.height;
  for (const layer of getEditRegionLayers(region)) {
    const area = editRegionPixels(layer, width, height);
    const cap = featherCap(area);
    // Validation permits subpixel rounding differences. Clip both axes before
    // typed-array fills, where a negative offset would wrap to the last row.
    const first = Math.max(bounds.top, area.top), last = Math.min(bottom, area.top + area.height);
    if (!layer.points) {
      const start = Math.max(bounds.left, area.left), end = Math.min(right, area.left + area.width);
      for (let y = first; y < last; y++) paint(y, start, end, cap);
      continue;
    }
    const points = layer.points.map(p => ({ x: p.x * width, y: p.y * height }));
    const intersections: number[] = [];
    for (let y = first; y < last; y++) {
      const py = y + .5;
      intersections.length = 0;
      for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
        const a = points[j], b = points[i];
        if ((a.y > py) !== (b.y > py)) intersections.push(a.x + (py - a.y) * (b.x - a.x) / (b.y - a.y));
      }
      intersections.sort((a, b) => a - b);
      for (let i = 0; i + 1 < intersections.length; i += 2) {
        const start = Math.max(bounds.left, Math.ceil(intersections[i] - .5));
        const end = Math.min(right, Math.ceil(intersections[i + 1] - .5));
        if (start < end) paint(y, start, end, cap);
      }
    }
  }
};

// PNG and ImageData use straight RGBA. Weight colors by visible coverage
// and keep integer weights until rounding, including exact half-byte ties.
const blendEditPixel = (source: PixelBytes, output: PixelBytes, result: Uint8ClampedArray, index: number, distance: number, cap: number) => {
  const sameAlpha = source[index + 3] === output[index + 3];
  const from = sameAlpha ? cap - distance : (cap - distance) * source[index + 3];
  const to = sameAlpha ? distance : distance * output[index + 3];
  const total = from + to;
  for (let c = index; c < index + 3; c++) result[c] = Math.round((source[c] * from + output[c] * to) / total);
  if (!sameAlpha) result[index + 3] = Math.round(total / cap);
};

/** Feather inward only; outside pixels always come directly from source. */
export const compositeEditPixels = (source: PixelBytes, output: PixelBytes, width: number, height: number, region: ImageEditRegion): Uint8ClampedArray => {
  if (source.length !== width * height * 4 || output.length !== source.length) throw new Error('Edit pixel dimensions do not match.');
  const bounds = editRegionPixels(region, width, height);
  const result = new Uint8ClampedArray(source);
  // Expansions blend into the original, never toward the canvas border.
  const edge = (atCanvasEdge: boolean) => region.expandsCanvas && atCanvasEdge ? MAX_FEATHER + 1 : 1;
  // One rectangle has a known distance to each edge. Copy the solid center
  // by row and visit only the feather, without allocating a distance grid.
  const layer = region.layers?.[0] ?? region;
  if ((!region.layers || region.layers.length === 1) && !layer.points) {
    const area = region.layers ? editRegionPixels(layer, width, height) : bounds;
    const x0 = Math.max(bounds.left, area.left), x1 = Math.min(bounds.left + bounds.width, area.left + area.width);
    const y0 = Math.max(bounds.top, area.top), y1 = Math.min(bounds.top + bounds.height, area.top + area.height);
    const left = edge(x0 === 0), right = edge(x1 === width), top = edge(y0 === 0), bottom = edge(y1 === height);
    const cap = featherCap(area);
    const start = x0 + Math.max(0, cap - left), end = x1 - Math.max(0, cap - right);
    for (let y = y0; y < y1; y++) {
      const row = y * width, vertical = Math.min(y - y0 + top, y1 - 1 - y + bottom);
      if (vertical < cap) {
        for (let x = x0; x < x1; x++) blendEditPixel(source, output, result, (row + x) * 4, Math.min(vertical, x - x0 + left, x1 - 1 - x + right), cap);
        continue;
      }
      for (let x = x0; x < start; x++) blendEditPixel(source, output, result, (row + x) * 4, x - x0 + left, cap);
      result.set(output.subarray((row + start) * 4, (row + end) * 4), (row + start) * 4);
      for (let x = end; x < x1; x++) blendEditPixel(source, output, result, (row + x) * 4, x1 - 1 - x + right, cap);
    }
    return result;
  }
  const bw = bounds.width, bh = bounds.height;
  const distances = new Uint8Array(bw * bh);
  // Distance is measured across the union. Only multi-layer selections need
  // per-pixel feather divisors; overlaps keep the larger divisor.
  const caps = (region.layers?.length ?? 1) > 1 ? new Uint8Array(bw * bh) : undefined;
  let singleCap = 1;
  forEachEditSpan(region, width, height, bounds, (y, start, end, cap) => {
    const row = (y - bounds.top) * bw - bounds.left;
    const first = row + start, last = row + end;
    distances.fill(MAX_FEATHER + 1, first, last);
    if (!caps) singleCap = cap;
    else if (cap === MAX_FEATHER + 1) caps.fill(cap, first, last);
    else for (let i = first; i < last; i++) caps[i] = Math.max(caps[i], cap);
  });
  // Two passes measure distance to unselected pixels, including canvas edges.
  const [left, top] = [edge(bounds.left === 0), edge(bounds.top === 0)];
  const [right, bottom] = [edge(bounds.left + bw === width), edge(bounds.top + bh === height)];
  for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
    const i = y * bw + x;
    if (distances[i]) distances[i] = Math.min(distances[i], x ? distances[i - 1] + 1 : left, y ? distances[i - bw] + 1 : top);
  }
  for (let y = bh - 1; y >= 0; y--) for (let x = bw - 1; x >= 0; x--) {
    const i = y * bw + x;
    if (!distances[i]) continue;
    const distance = Math.min(distances[i], x < bw - 1 ? distances[i + 1] + 1 : right, y < bh - 1 ? distances[i + bw] + 1 : bottom);
    distances[i] = distance;
    const cap = caps ? caps[i] : singleCap;
    const index = ((bounds.top + y) * width + bounds.left + x) * 4;
    if (distance >= cap) {
      result[index] = output[index];
      result[index + 1] = output[index + 1];
      result[index + 2] = output[index + 2];
      result[index + 3] = output[index + 3];
      continue;
    }
    blendEditPixel(source, output, result, index, distance, cap);
  }
  return result;
};

/** GPT Image 2.6 `markup`: a transparent PNG layer, the same size as the source,
 * that outlines each selected area in red. The outline sits just OUTSIDE the
 * selection, so any trace the model leaves is discarded by the protected
 * composite, which keeps every outside pixel from the source. */
export const buildEditMarkupPixels = (region: ImageEditRegion, width: number, height: number): Uint8ClampedArray => {
  const bounds = editRegionPixels(region, width, height);
  const stroke = Math.max(3, Math.min(12, Math.round(Math.min(width, height) / 200)));
  const pixels = new Uint8ClampedArray(width * height * 4);
  // Chamfer distance from the selection, limited to a box around it.
  const left = Math.max(0, bounds.left - stroke), top = Math.max(0, bounds.top - stroke);
  const right = Math.min(width, bounds.left + bounds.width + stroke), bottom = Math.min(height, bounds.top + bounds.height + stroke);
  const bw = right - left, bh = bottom - top, far = stroke + 1;
  const distance = new Uint8Array(bw * bh).fill(far);
  forEachEditSpan(region, width, height, bounds, (y, start, end) => {
    const row = (y - top) * bw - left;
    distance.fill(0, row + start, row + end);
  });
  for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
    const i = y * bw + x;
    if (distance[i]) distance[i] = Math.min(far, x ? distance[i - 1] + 1 : far, y ? distance[i - bw] + 1 : far);
  }
  for (let y = bh - 1; y >= 0; y--) for (let x = bw - 1; x >= 0; x--) {
    const i = y * bw + x;
    if (!distance[i]) continue;
    distance[i] = Math.min(distance[i], x < bw - 1 ? distance[i + 1] + 1 : far, y < bh - 1 ? distance[i + bw] + 1 : far);
    if (distance[i] <= stroke) {
      const index = ((top + y) * width + left + x) * 4;
      pixels[index] = 255; pixels[index + 3] = 255;
    }
  }
  return pixels;
};

/** Lossless binary PNG mask: white (255) editable inside the selection, black (0) preserved outside. */
export const buildBinaryEditMaskPixels = (width: number, height: number, region: ImageEditRegion): Uint8ClampedArray => {
  const bounds = editRegionPixels(region, width, height);
  const pixels = new Uint8ClampedArray(width * height * 4);
  for (let i = 3; i < pixels.length; i += 4) pixels[i] = 255;
  forEachEditSpan(region, width, height, bounds, (y, start, end) => {
    const row = y * width;
    pixels.fill(255, (row + start) * 4, (row + end) * 4);
  });
  return pixels;
};
