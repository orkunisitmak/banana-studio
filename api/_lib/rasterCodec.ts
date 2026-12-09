type SharpFactory = typeof import('sharp').default;

let sharpLoader: Promise<SharpFactory> | null = null;
const loadSharp = (): Promise<SharpFactory> => {
  if (!sharpLoader) {
    sharpLoader = import('sharp')
      .then(mod => mod.default)
      .catch(async () => {
        const { createRequire } = await import('node:module');
        const { pathToFileURL } = await import('node:url');
        return createRequire(pathToFileURL(`${process.cwd()}/package.json`))('sharp') as SharpFactory;
      });
  }
  return sharpLoader;
};

export const decodeRaster = async (bytes: Buffer) => {
  const sharp = await loadSharp();
  return sharp(bytes, { limitInputPixels: 33_554_432, failOn: 'error' })
    .autoOrient().toColourspace('srgb').ensureAlpha().raw().toBuffer({ resolveWithObject: true });
};

export const encodeRasterPNG = async (pixels: Uint8Array | Uint8ClampedArray, width: number, height: number) => {
  const sharp = await loadSharp();
  return sharp(pixels, { raw: { width, height, channels: 4 } }).png().toBuffer();
};
