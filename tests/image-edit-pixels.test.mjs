import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const bundle = await build({ entryPoints: [fileURLToPath(new URL('../src/lib/images/imageEditPixels.ts', import.meta.url))],
  bundle: true, platform: 'node', format: 'esm', write: false });
const { compositeEditPixels, buildEditMarkupPixels, buildBinaryEditMaskPixels } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);

const pixel = (data, width, x, y) => {
  const offset = (y * width + x) * 4;
  return Array.from(data.subarray(offset, offset + 4));
};

test('the expanded PNG keeps original alpha inside the protected area and opaque fill outside', async () => {
  const module = { exports: {} };
  const renderer = await build({ entryPoints: [fileURLToPath(new URL('../src/components/outpaintSource.ts', import.meta.url))],
    bundle: true, platform: 'node', format: 'cjs', write: false });
  // One row of a source-over canvas, modeling only alpha. No browser or network.
  const alpha = new Uint8ClampedArray(4);
  const context = {
    fillRect(x, _y, width) { alpha.fill(255, x, x + width); },
    clearRect(x, _y, width) { alpha.fill(0, x, x + width); },
    drawImage(image, x) {
      image.alpha.forEach((a, i) => { alpha[x + i] = a + alpha[x + i] * (1 - a / 255); });
    },
  };
  const canvas = { getContext: () => context, toDataURL: () => Array.from(alpha) };
  const Image = class { alpha = [0, 128]; async decode() {} };
  new Function('module', 'Image', 'document', renderer.outputFiles[0].text)(module, Image, { createElement: () => canvas });
  const result = await module.exports.renderOutpaintSource('fixture', {
    width: 4, height: 1, image: { left: 1, top: 0, width: 2, height: 1 },
  });
  assert.deepEqual(result, [255, 0, 128, 255]);
});

test('a six-pixel feather rounds half-byte ties up and ignores transparent colors', () => {
  const source = new Uint8Array(64 * 64 * 4 + 1).subarray(1);
  const output = new Uint8ClampedArray(source.length + 2).subarray(2);
  // At the fifth column, 1/6 of opacity 255 is exactly 42.5, not 42.
  const samples = [
    [1, 20, [1, 2, 3, 0], [7, 8, 9, 255], [1, 2, 3, 0]],
    [2, 20, [0, 255, 0, 0], [220, 30, 5, 255], [220, 30, 5, 43]],
    [4, 20, [240, 40, 80, 64], [0, 0, 200, 192], [60, 10, 170, 128]],
    [6, 20, [80, 64, 24, 255], [255, 0, 0, 0], [80, 64, 24, 43]],
    [6, 21, [3, 9, 15, 255], [0, 0, 0, 255], [1, 2, 3, 255]],
    [7, 20, [0, 0, 0, 255], [23, 17, 80, 0], [23, 17, 80, 0]],
  ];
  for (const [x, y, before, after] of samples) {
    source.set(before, (y * 64 + x) * 4);
    output.set(after, (y * 64 + x) * 4);
  }
  const result = compositeEditPixels(source, output, 64, 64, { x: 2 / 64, y: 2 / 64, width: 60 / 64, height: 60 / 64 });
  for (const [x, y, before, after, expected] of samples) {
    assert.deepEqual(pixel(result, 64, x, y), expected, `pixel ${x},${y}`);
    assert.deepEqual(pixel(source, 64, x, y), before);
    assert.deepEqual(pixel(output, 64, x, y), after);
  }
});

test('fractional rectangles and equivalent contours agree on ordinary and expanded canvas edges', () => {
  const source = Uint8Array.from({ length: 128 * 64 * 4 + 1 }, (_, i) => i * 37 % 256).subarray(1);
  const output = Uint8ClampedArray.from({ length: source.length + 3 }, (_, i) => i * 19 % 256).subarray(3);
  for (const [box, left, top, right, bottom] of [
    [{ x: .11, y: .13, width: .52, height: .71 }, 14, 8, 81, 54],
    [{ x: .41, y: 0, width: .59, height: .83 }, 52, 0, 128, 54],
    [{ x: 0, y: .27, width: .64, height: .73 }, 0, 17, 82, 64],
  ]) for (const expandsCanvas of [false, true]) {
    const contour = { x: left / 128, y: top / 64, width: (right - left) / 128, height: (bottom - top) / 64, expandsCanvas,
      points: [[left, top], [right, top], [right, bottom], [left, bottom]].map(([x, y]) => ({ x: x / 128, y: y / 64 })) };
    const expected = compositeEditPixels(source, output, 128, 64, contour);
    const layered = { x: 0, y: 0, width: 1, height: 1, expandsCanvas, layers: [{ id: 'box', tool: 'rectangle', ...box }] };
    assert.deepEqual(compositeEditPixels(source, output, 128, 64, { ...box, expandsCanvas }), expected);
    assert.deepEqual(compositeEditPixels(source, output, 128, 64, layered), expected);
  }
});

test('rounding the layer above its parent cannot expose the bottom row to an edit', () => {
  const region = { x: .25, y: .25, width: .5, height: .5, layers: [
    { id: 'top', tool: 'rectangle', x: .25, y: .25 - 1e-12, width: .25, height: .25 },
  ] };
  const result = compositeEditPixels(new Uint8Array(256).fill(37), new Uint8Array(256).fill(201), 8, 8, region);
  const mask = buildBinaryEditMaskPixels(8, 8, region);
  const markup = buildEditMarkupPixels(region, 8, 8);
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
    const selected = x >= 2 && x < 4 && y >= 2 && y < 4;
    assert.deepEqual(pixel(result, 8, x, y), Array(4).fill(selected ? 201 : 37), `pixel ${x},${y}`);
    assert.deepEqual(pixel(mask, 8, x, y), selected ? [255, 255, 255, 255] : [0, 0, 0, 255], `mask ${x},${y}`);
  }
  assert.deepEqual(pixel(markup, 8, 2, 5), [255, 0, 0, 255]);
});

test('binary mask, markup and protected pixels agree on the union, gaps and canvas edges', () => {
  const region = { x: 0, y: 2 / 16, width: 30 / 32, height: 11 / 16, layers: [
    { id: 'edge', tool: 'rectangle', x: 0, y: 2 / 16, width: 5 / 32, height: 9 / 16 },
    { id: 'join', tool: 'rectangle', x: 3 / 32, y: 6 / 16, width: 5 / 32, height: 5 / 16 },
    { id: 'wedge', tool: 'mask', x: 20 / 32, y: 3 / 16, width: 10 / 32, height: 10 / 16,
      points: [{ x: 20 / 32, y: 3 / 16 }, { x: 30 / 32, y: 3 / 16 }, { x: 20 / 32, y: 13 / 16 }] },
  ] };
  const selected = [];
  for (let y = 0; y < 16; y++) for (let x = 0; x < 32; x++) {
    if ((x < 5 && y >= 2 && y < 11) || (x >= 3 && x < 8 && y >= 6 && y < 11)
      || (x >= 20 && y >= 3 && x + y < 32)) selected.push([x, y]);
  }
  const mask = buildBinaryEditMaskPixels(32, 16, region);
  const markup = buildEditMarkupPixels(region, 32, 16);
  const source = Uint8Array.from({ length: mask.length }, (_, i) => i % 256);
  const output = Uint8Array.from(source, byte => 255 - byte);
  const result = compositeEditPixels(source, output, 32, 16, region);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 32; x++) {
    const d = Math.min(...selected.map(([sx, sy]) => Math.abs(x - sx) + Math.abs(y - sy)));
    assert.deepEqual(pixel(mask, 32, x, y), d === 0 ? [255, 255, 255, 255] : [0, 0, 0, 255], `mask ${x},${y}`);
    assert.deepEqual(pixel(markup, 32, x, y), d > 0 && d <= 3 ? [255, 0, 0, 255] : [0, 0, 0, 0], `markup ${x},${y}`);
    assert.deepEqual(pixel(result, 32, x, y), pixel(d === 0 ? output : source, 32, x, y), `result ${x},${y}`);
  }
});

test('overlaps keep the larger feather and adjoining layers do not create a seam', () => {
  const layers = [
    { id: 'large', tool: 'rectangle', x: .25, y: .25, width: .5, height: .5 },
    { id: 'overlap', tool: 'rectangle', x: .25, y: .375, width: .125, height: .125 },
    { id: 'extension', tool: 'rectangle', x: .75, y: .375, width: .125, height: .125 },
  ];
  const source = new Uint8Array(64 * 64 * 4), output = new Uint8Array(source.length).fill(255);
  for (let i = 3; i < source.length; i += 4) source[i] = 255;
  for (const order of [layers, [...layers].reverse()]) {
    const result = compositeEditPixels(source, output, 64, 64, { x: .25, y: .25, width: .625, height: .5, layers: order });
    assert.deepEqual(pixel(result, 64, 16, 28), [85, 85, 85, 255]);
    assert.deepEqual(pixel(result, 64, 47, 28), [255, 255, 255, 255]);
    assert.deepEqual(pixel(result, 64, 55, 28), [255, 255, 255, 255]);
    assert.deepEqual(pixel(result, 64, 56, 28), [0, 0, 0, 255]);
  }
});
