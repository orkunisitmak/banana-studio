import React, { useEffect, useState } from 'react';
import { Download, FileImage, Layers, Plus } from 'lucide-react';
import type { SeedreamResult } from '../lib/images/seedream55';
import { fetchMediaBlob } from '../lib/gallery/mediaDownload';
import { refreshMediaAccessUrl } from '../services/storageService';

/** Other outputs are signed only when viewed or downloaded, never for every gallery tile. */
export function SeedreamResultDetails({ result, onUseAsReference }: { result: SeedreamResult; onUseAsReference?: (url: string) => void }) {
  const [selection, select] = useState(0);
  const [preview, setPreview] = useState<{ source: string; url: string } | null>(null);
  const [error, setError] = useState('');
  const [downloading, setDownloading] = useState(false);
  const index = Math.min(selection, result.images.length - 1);
  const image = result.images[index];
  const layer = result.layers?.[index];
  useEffect(() => {
    let active = true;
    setError('');
    refreshMediaAccessUrl(image.url, false).then(url => {
      if (active) setPreview({ source: image.url, url });
    }).catch(() => { if (active) setError('The preview could not be loaded. Try downloading the original.'); });
    return () => { active = false; };
  }, [image.url]);

  const download = async () => {
    setDownloading(true);
    setError('');
    try {
      const blob = await fetchMediaBlob(await refreshMediaAccessUrl(image.url, false));
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = image.file_name || `seedream-${index + 1}.${blob.type === 'image/jpeg' ? 'jpg' : 'png'}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch { setError('Could not download this image. Try again.'); }
    finally { setDownloading(false); }
  };
  const OutputIcon = result.layers ? Layers : FileImage;

  return <section aria-label="Seedream outputs" className="pr-panel min-w-0 space-y-3 p-3 text-sm leading-relaxed [overflow-wrap:anywhere] sm:p-4">
    <div className="flex items-center gap-2.5">
      <OutputIcon aria-hidden="true" className="h-5 w-5 shrink-0 text-royal-300" />
      <h4 className="pr-title min-w-0 flex-1 text-base">{result.images.length} {result.layers ? 'layers' : 'generated images'}</h4>
      {result.images.length > 1 && <span className="pr-chip shrink-0 px-2 py-1 text-xs tabular-nums">{index + 1} / {result.images.length}</span>}
    </div>
    <label className="block min-w-0">
      <span className="pr-label">{result.layers ? 'Select layer (bottom to top)' : 'Select image'}</span>
      <select className="pr-field mt-1.5 block min-h-11 w-full min-w-0 max-w-full px-3 py-2 text-base sm:text-sm" value={index} onChange={e => select(Number(e.target.value))}>
        {result.images.map((_, i) => <option key={i} value={i}>{result.layers ? `${result.layers[i]?.z_index ?? i}: ${result.layers[i]?.name || (i === 0 ? 'Base image' : 'Layer')}` : `Image ${i + 1}`}</option>)}
      </select>
    </label>
    {preview?.source === image.url && (
      <figure>
        <img
          className="max-h-[min(18rem,42dvh)] w-full rounded-2xl border border-[var(--pr-line)] bg-[var(--pr-field)] bg-[radial-gradient(#a9c9ff26_1px,transparent_1px)] object-contain [background-size:12px_12px]"
          src={preview.url}
          alt={layer?.name || `Seedream output ${index + 1}`}
        />
        {(image.file_name || (image.width != null && image.height != null)) && (
          <figcaption className="pr-label mt-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            {image.file_name && <span>{image.file_name}</span>}
            {image.width != null && image.height != null && <span className="tabular-nums">{image.width} × {image.height}</span>}
          </figcaption>
        )}
      </figure>
    )}
    <div className="grid grid-cols-1 gap-2">
      <button type="button" className="pr-primary inline-flex min-h-11 items-center justify-center gap-2 px-3 py-2 text-sm font-medium disabled:opacity-60" disabled={downloading} onClick={download}>
        <Download aria-hidden="true" className="h-4 w-4 shrink-0" />
        {downloading ? 'Downloading…' : 'Download selected original'}
      </button>
      {onUseAsReference && <button type="button" className="pr-secondary inline-flex min-h-11 items-center justify-center gap-2 px-3 py-2 text-sm font-medium" onClick={async () => {
        try { onUseAsReference(await refreshMediaAccessUrl(image.url, false)); }
        catch { setError('Could not open this image as a reference. Try again.'); }
      }}>
        <Plus aria-hidden="true" className="h-4 w-4 shrink-0" />
        Use as reference
      </button>}
    </div>
    {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
    {layer?.description && <p className="whitespace-pre-wrap">{layer.description}</p>}
    {layer?.bounding_box && (
      <dl className="space-y-2 border-t border-[var(--pr-line)] pt-3 text-xs tabular-nums">
        <div className="flex flex-wrap justify-between gap-x-2">
          <dt className="pr-label">Bounds (px):</dt><dd>{layer.bounding_box.absolute.join(', ')}</dd>
        </div>
        <div className="flex flex-wrap justify-between gap-x-2">
          <dt className="pr-label">Normalized:</dt><dd>{layer.bounding_box.normalized.join(', ')}</dd>
        </div>
      </dl>
    )}
    {layer?.text_recognition && (
      <div className="space-y-1 border-t border-[var(--pr-line)] pt-3">
        <span className="pr-label">Recognized text</span>
        <p className="whitespace-pre-wrap">{layer.text_recognition.text}</p>
      </div>
    )}
    <details className="min-w-0 border-t border-[var(--pr-line)]">
      <summary className="cursor-pointer pt-3 text-sm text-royal-300 hover:text-white">{layer ? 'Layer metadata and OCR styles' : 'File metadata'}</summary>
      <pre tabIndex={0} className="pr-field mt-2 max-h-[min(15rem,45dvh)] overflow-auto whitespace-pre-wrap break-all p-3 text-xs leading-relaxed">
        {JSON.stringify(layer || image, (key, value) => key === 'url' ? undefined : value, 2)}
      </pre>
    </details>
  </section>;
}
