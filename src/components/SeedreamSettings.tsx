import React, { useState } from 'react';
import { FileImage, Scan, Sparkles } from 'lucide-react';
import { SEEDREAM_IMAGE_SIZES, SEEDREAM_LAYER_SIZES, SEEDREAM_MAX_IMAGES, SEEDREAM_MAX_INLINE_LAYER_IMAGES, SEEDREAM_MAX_LAYER_IMAGES, type SeedreamOptions } from '../lib/images/seedream55';
import { Dropdown } from './ControlDropdown';
import { CustomImageDimensions, ImageSettingsPopover, type ImageSettingsFeedback } from './ImageSettingsPopover';

const SIZE_LABELS = {
  square_hd: 'Square HD', square: 'Square', portrait_4_3: 'Portrait 3:4', portrait_16_9: 'Portrait 9:16',
  landscape_4_3: 'Landscape 4:3', landscape_16_9: 'Landscape 16:9', auto_1K: 'Auto 1K', 'auto_1.5K': 'Auto 1.5K', auto_2K: 'Auto 2K', auto: 'Auto (source)',
};
const IMAGE_SIZES = [...SEEDREAM_IMAGE_SIZES.map(value => ({ value, label: SIZE_LABELS[value] })), { value: 'custom', label: 'Custom size' }];
const LAYER_SIZES = SEEDREAM_LAYER_SIZES.map(value => ({ value, label: SIZE_LABELS[value] }));
const BATCH = Array.from({ length: SEEDREAM_MAX_IMAGES }, (_, i) => ({ label: `${i + 1} image${i ? 's' : ''}`, value: String(i + 1) }));
const DEFAULT_CUSTOM_SIZE = { width: 1280, height: 720 };

export function SeedreamSettings({ options, onChange, error, costPreview }: ImageSettingsFeedback & {
  options: SeedreamOptions;
  onChange: (patch: Partial<SeedreamOptions>) => void;
}) {
  const [open, setOpen] = useState(false);
  const layerize = options.mode === 'layerize';
  const custom = !layerize && typeof options.imageSize === 'object' ? options.imageSize : null;
  const noSync = layerize && options.maxImages > SEEDREAM_MAX_INLINE_LAYER_IMAGES;
  const format = options.outputFormat.toUpperCase();
  const summary = layerize ? `${options.maxImages} max · ${format}` : custom ? `${custom.width} × ${custom.height} · ${format}` : format;

  function numberInput(label: string, value: number, max: number, change: (value: number) => void, min = 1) {
    return <label className="flex min-w-0 flex-col gap-1">
      <span className="pr-label">{label}</span>
      <input type="number" aria-label={label} inputMode="numeric" min={min} max={max} step={1} value={value || ''}
        aria-invalid={!Number.isInteger(value) || value < min || value > max}
        className="pr-field min-h-11 w-full min-w-0 px-3 text-base tabular-nums" onChange={e => change(Number(e.target.value))} />
    </label>;
  }
  function toggle(label: string, checked: boolean, change: (value: boolean) => void, hint: string, disabled = false) {
    return <label className={`flex min-h-11 items-center gap-3 py-3 ${disabled ? 'cursor-not-allowed' : 'cursor-pointer'}`}>
      <span className="min-w-0 flex-1">
        <span className="block font-medium">{label}</span>
        <span className="mt-0.5 block text-xs leading-5 text-[var(--pr-muted)]">{hint}</span>
      </span>
      <input type="checkbox" aria-label={label} aria-description={hint} checked={checked} disabled={disabled}
        className="h-5 w-5 shrink-0 accent-royal-600" onChange={e => change(e.target.checked)} />
    </label>;
  }
  return <>
    {layerize ? (
      <Dropdown label="Layer size" value={options.layerSize} options={LAYER_SIZES} onSelect={layerSize => onChange({ layerSize })} icon={Scan} compact />
    ) : <>
      <Dropdown label="Image size" value={custom ? 'custom' : String(options.imageSize)} options={IMAGE_SIZES}
        onSelect={size => {
          if (size !== 'custom') return onChange({ imageSize: size });
          if (!custom) onChange({ imageSize: DEFAULT_CUSTOM_SIZE });
          setOpen(true);
        }} icon={Scan} compact />
      <Dropdown label="Images per request" value={String(options.numImages)} options={BATCH} onSelect={n => onChange({ numImages: Number(n) })} icon={Sparkles} compact />
    </>}
    <ImageSettingsPopover label="Seedream settings" summary={summary} open={open} setOpen={setOpen} error={error} costPreview={costPreview}>
      {custom && <CustomImageDimensions size={`${custom.width}x${custom.height}`}
        onSwap={() => onChange({ imageSize: { width: custom.height, height: custom.width } })}
        onReset={() => onChange({ imageSize: DEFAULT_CUSTOM_SIZE })}>
        {numberInput('Width (px)', custom.width, 14142, width => onChange({ imageSize: { ...custom, width } }))}
        {numberInput('Height (px)', custom.height, 14142, height => onChange({ imageSize: { ...custom, height } }))}
      </CustomImageDimensions>}
      <div className="flex flex-wrap gap-3">
        {layerize && <div className="min-w-0 flex-[1_1_10rem]">
          {numberInput('Max images (incl. base)', options.maxImages, SEEDREAM_MAX_LAYER_IMAGES, maxImages => onChange({ maxImages }), 2)}
        </div>}
        <div className="flex min-w-0 flex-[1_1_10rem] flex-col gap-1">
          <span className="pr-label">{layerize ? 'Base image format' : 'Output format'}</span>
          <Dropdown label={layerize ? 'Base image format' : 'Output format'} value={options.outputFormat} options={[
            { value: 'png', label: layerize ? 'PNG base' : 'PNG' }, { value: 'jpeg', label: layerize ? 'JPEG base' : 'JPEG', disabled: !layerize && options.background === 'transparent' },
          ]} onSelect={outputFormat => onChange({ outputFormat })} icon={FileImage} compact />
        </div>
        {!layerize && <div className="flex min-w-0 flex-[1_1_12rem] flex-col gap-1">
          <span className="pr-label">Background</span>
          <Dropdown label="Background" value={options.background} options={[
            { value: 'auto', label: 'Auto background' }, { value: 'opaque', label: 'Opaque' },
            { value: 'transparent', label: 'Transparent (PNG)', disabled: options.outputFormat !== 'png' },
          ]} onSelect={background => onChange({ background })} compact />
        </div>}
      </div>
      <div className="divide-y divide-[var(--pr-line)] border-t border-[var(--pr-line)]">
        {layerize && toggle('Text recognition', options.enableTextRecognition, enableTextRecognition => onChange({ enableTextRecognition }), 'Include formatted OCR text on recognized text layers.')}
        {toggle('Watermark', options.watermark, watermark => onChange({ watermark }), 'Include the visible provider watermark.')}
        {toggle('Sync mode', !noSync && options.syncMode, syncMode => onChange({ syncMode }), noSync
          ? `Above ${SEEDREAM_MAX_INLINE_LAYER_IMAGES} outputs, fal always returns URLs.` : 'Request inline data instead of URLs. Output data is not available in fal request history.', noSync)}
        {toggle('Safety checker', options.enableSafetyChecker, enableSafetyChecker => onChange({ enableSafetyChecker }), 'Disabling checks requires fal account authorization.')}
      </div>
    </ImageSettingsPopover>
  </>;
}
