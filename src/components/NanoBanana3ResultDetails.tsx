import React, { useEffect, useState } from 'react';
import { Download, FileImage, Layers, Plus } from 'lucide-react';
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
  const [downloading, setDownloading] = useState<'raster' | 'svg' | null>(null);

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

  const downloadFile = async (kind: 'raster' | 'svg', sourceUrl: string, fallbackName: string) => {
    setDownloading(kind);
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
      setDownloading(null);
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

  const OutputIcon = result.isLayers || result.svg ? Layers : FileImage;

  return (
    <section aria-label="Nano Banana 3 outputs" className="pr-panel min-w-0 space-y-3 p-3 text-sm leading-relaxed [overflow-wrap:anywhere] sm:p-4">
      <div className="flex items-center gap-2.5">
        <OutputIcon aria-hidden="true" className="h-5 w-5 shrink-0 text-royal-300" />
        <h4 className="pr-title min-w-0 flex-1 text-base">{title}</h4>
        {images.length > 1 && <span className="pr-chip shrink-0 px-2 py-1 text-xs tabular-nums">{index + 1} / {images.length}</span>}
      </div>

      {images.length > 1 && (
        <label className="block min-w-0">
          <span className="pr-label">{result.isLayers ? 'Select layer (0 = background, 1..N = foreground RGBA)' : 'Select output'}</span>
          <select
            className="pr-field mt-1.5 block min-h-11 w-full min-w-0 max-w-full px-3 py-2 text-base sm:text-sm"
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
        <figure>
          <img
            className="max-h-[min(18rem,42dvh)] w-full rounded-2xl border border-[var(--pr-line)] bg-[var(--pr-field)] bg-[radial-gradient(#a9c9ff26_1px,transparent_1px)] object-contain [background-size:12px_12px]"
            src={preview.url}
            alt={selectedImage.file_name || `Nano Banana 3 output ${index + 1}`}
          />
          {(selectedImage.file_name || (selectedImage.width != null && selectedImage.height != null)) && (
            <figcaption className="pr-label mt-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              {selectedImage.file_name && <span>{selectedImage.file_name}</span>}
              {selectedImage.width != null && selectedImage.height != null && <span className="tabular-nums">{selectedImage.width} × {selectedImage.height}</span>}
            </figcaption>
          )}
        </figure>
      )}

      {(selectedImage || result.svg) && (
        <div className="grid grid-cols-1 gap-2">
          {selectedImage && (
            <button
              type="button"
              className={`${result.svg ? 'pr-secondary' : 'pr-primary'} inline-flex min-h-11 items-center justify-center gap-2 px-3 py-2 text-sm font-medium disabled:opacity-60`}
              disabled={downloading !== null}
              onClick={() => downloadFile(
                'raster',
                selectedImage.url,
                selectedImage.file_name || `nano-banana-3-${index + 1}.${selectedImage.content_type?.includes('jpeg') ? 'jpg' : selectedImage.content_type?.includes('webp') ? 'webp' : 'png'}`,
              )}
            >
              <Download aria-hidden="true" className="h-4 w-4 shrink-0" />
              {downloading === 'raster' ? 'Downloading…' : images.length > 1 ? 'Download selected raster' : 'Download raster'}
            </button>
          )}

          {result.svg && (
            <button
              type="button"
              className="pr-primary inline-flex min-h-11 items-center justify-center gap-2 px-3 py-2 text-sm font-medium disabled:opacity-60"
              title={result.svg.file_name || 'nano-banana-3-layered.svg'}
              disabled={downloading !== null}
              onClick={() => downloadFile('svg', result.svg!.url, result.svg!.file_name || 'nano-banana-3-layered.svg')}
            >
              <Download aria-hidden="true" className="h-4 w-4 shrink-0" />
              {downloading === 'svg' ? 'Downloading…' : 'Download SVG'}
            </button>
          )}

          {onUseAsReference && selectedImage && (
            <button
              type="button"
              className="pr-secondary inline-flex min-h-11 items-center justify-center gap-2 px-3 py-2 text-sm font-medium"
              onClick={async () => {
                try {
                  onUseAsReference(await refreshMediaAccessUrl(selectedImage.url, false));
                } catch {
                  setError('Could not open this image as a reference. Try again.');
                }
              }}
            >
              <Plus aria-hidden="true" className="h-4 w-4 shrink-0" />
              Use as reference
            </button>
          )}
        </div>
      )}

      {error && <p role="alert" className="text-sm text-red-300">{error}</p>}

      {result.description && (
        <div className="space-y-1 border-t border-[var(--pr-line)] pt-3">
          <span className="pr-label">Model Description</span>
          <p className="whitespace-pre-wrap">{result.description}</p>
        </div>
      )}

      {selectedImage && (
        <details className="min-w-0 border-t border-[var(--pr-line)]">
          <summary className="cursor-pointer pt-3 text-sm text-royal-300 hover:text-white">Output metadata</summary>
          <pre tabIndex={0} className="pr-field mt-2 max-h-[min(15rem,45dvh)] overflow-auto whitespace-pre-wrap break-all p-3 text-xs leading-relaxed">
            {JSON.stringify({ selected: selectedImage, svg: result.svg, task: result.task }, (key, value) => key === 'url' ? undefined : value, 2)}
          </pre>
        </details>
      )}
    </section>
  );
}
