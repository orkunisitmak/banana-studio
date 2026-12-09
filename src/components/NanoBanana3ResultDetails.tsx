import React, { useEffect, useState } from 'react';
import { NANO_BANANA_3_MODE_LABELS, type NanoBanana3Result } from '../lib/images/nanoBanana3';
import { fetchMediaBlob } from '../lib/gallery/mediaDownload';
import { refreshMediaAccessUrl } from '../services/storageService';

/** Other Nano Banana 3 outputs (layers, cutouts, SVGs, extra variations) are signed only on demand. */
export function NanoBanana3ResultDetails({
  result,
  onUseAsReference,
}: {
  result: NanoBanana3Result;
  onUseAsReference?: (url: string) => void;
}) {
  const [selection, select] = useState(0);
  const [preview, setPreview] = useState<{ source: string; url: string } | null>(null);
  const [error, setError] = useState('');
  const [downloading, setDownloading] = useState(false);

  const images = result.images || [];
  const index = Math.min(selection, Math.max(0, images.length - 1));
  const selectedImage = images[index];

  useEffect(() => {
    let active = true;
    setError('');
    if (!selectedImage?.url) {
      setPreview(null);
      return;
    }
    refreshMediaAccessUrl(selectedImage.url, false)
      .then(url => {
        if (active) setPreview({ source: selectedImage.url, url });
      })
      .catch(() => {
        if (active) setError('The preview could not be loaded. Try downloading the original.');
      });
    return () => { active = false; };
  }, [selectedImage?.url]);

  const downloadFile = async (sourceUrl: string, fallbackName: string) => {
    setDownloading(true);
    setError('');
    try {
      const blob = await fetchMediaBlob(await refreshMediaAccessUrl(sourceUrl, false));
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fallbackName;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setError('Could not download this file. Try again.');
    } finally {
      setDownloading(false);
    }
  };

  const title = result.isLayers
    ? `${images.length} extracted layers`
    : result.mode === 'segment'
      ? `${images.length} segmented cutout${images.length === 1 ? '' : 's'}`
      : result.mode === 'svg-layering'
        ? 'Layered Vector SVG'
        : result.mode === 'dense-perception'
          ? `Dense Perception (${result.task || NANO_BANANA_3_MODE_LABELS[result.mode]})`
          : `${images.length} generated image${images.length === 1 ? '' : 's'}`;

  return (
    <section aria-label="Nano Banana 3 outputs" className="space-y-3 rounded-xl border border-gray-700 bg-gray-900/40 p-4 text-sm text-gray-300">
      <h4 className="font-semibold text-white">{title}</h4>

      {images.length > 1 && (
        <label className="block text-xs">
          {result.isLayers ? 'Select layer (0 = background, 1..N = foreground RGBA)' : 'Select output'}
          <select
            className="mt-1 w-full rounded bg-gray-800 p-2 text-white"
            value={index}
            onChange={e => select(Number(e.target.value))}
          >
            {images.map((item, i) => (
              <option key={i} value={i}>
                {result.isLayers
                  ? (i === 0 ? 'Layer 0: Background (inpainted)' : `Layer ${i}: Foreground RGBA`)
                  : result.mode === 'segment'
                    ? `Cutout ${i + 1}${item.file_name ? ` (${item.file_name})` : ''}`
                    : `Image ${i + 1}`}
              </option>
            ))}
          </select>
        </label>
      )}

      {selectedImage && preview?.source === selectedImage.url && (
        <img
          className="max-h-72 w-full rounded object-contain bg-[radial-gradient(#262b36_1px,transparent_1px)] [background-size:12px_12px]"
          src={preview.url}
          alt={selectedImage.file_name || `Nano Banana 3 output ${index + 1}`}
        />
      )}

      {result.description && (
        <div className="rounded-lg border border-gray-700/60 bg-gray-950/60 p-2.5 text-xs text-gray-300">
          <span className="block text-[10px] font-semibold uppercase tracking-wider text-gray-500 mb-1">Model Description</span>
          <p className="whitespace-pre-wrap">{result.description}</p>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {selectedImage && (
          <button
            type="button"
            className="rounded bg-violet-600 px-3 py-2 text-xs font-medium text-white hover:bg-violet-500 disabled:opacity-60"
            disabled={downloading}
            onClick={() => downloadFile(
              selectedImage.url,
              selectedImage.file_name || `nano-banana-3-${index + 1}.${selectedImage.content_type?.includes('jpeg') ? 'jpg' : selectedImage.content_type?.includes('webp') ? 'webp' : 'png'}`,
            )}
          >
            {downloading ? 'Downloading…' : images.length > 1 ? 'Download selected raster' : 'Download raster'}
          </button>
        )}

        {result.svg && (
          <button
            type="button"
            className="rounded bg-emerald-600 px-3 py-2 text-xs font-medium text-white hover:bg-emerald-500 disabled:opacity-60"
            disabled={downloading}
            onClick={() => downloadFile(result.svg!.url, result.svg!.file_name || 'nano-banana-3-layered.svg')}
          >
            {downloading ? 'Downloading…' : 'Download SVG'}
          </button>
        )}

        {onUseAsReference && selectedImage && (
          <button
            type="button"
            className="rounded bg-gray-800 px-3 py-2 text-xs font-medium text-white hover:bg-gray-700"
            onClick={async () => {
              try {
                onUseAsReference(await refreshMediaAccessUrl(selectedImage.url, false));
              } catch {
                setError('Could not open this image as a reference. Try again.');
              }
            }}
          >
            Use as reference
          </button>
        )}
      </div>

      {selectedImage && (
        <details>
          <summary className="cursor-pointer text-xs text-gray-400">Output metadata</summary>
          <pre className="mt-2 max-h-60 overflow-auto whitespace-pre-wrap break-all text-xs">
            {JSON.stringify({ selected: selectedImage, svg: result.svg, task: result.task }, (key, value) => key === 'url' ? undefined : value, 2)}
          </pre>
        </details>
      )}

      {error && <p role="alert" className="text-xs text-red-300">{error}</p>}
    </section>
  );
}
