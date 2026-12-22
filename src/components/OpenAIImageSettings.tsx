import React, { useEffect, useState } from 'react';
import { Clock, Film, FileImage, Lightbulb, Ratio, Scan, Sparkles } from 'lucide-react';
import type { AspectRatio, GenerationConfig, OpenAIImageOptions, Resolution } from '../types';
import { correctOpenAIImageDimensions, getOpenAIImageOptions, getOpenAIImageSize, GIF_FRAME_COUNT, GPT_IMAGE_26_COMPLEXITY_OPTIONS, GPT_IMAGE_26_OUTPUT_FORMAT_OPTIONS, SUNBURST_QUALITY_OPTIONS, validateOpenAIImageSize } from '../lib/images/openaiImage';
import { getImageOperation } from '../lib/images/imageOperation';
import { Dropdown } from './ControlDropdown';
import { CustomImageDimensions, ImageSettingsPopover, type ImageSettingsFeedback } from './ImageSettingsPopover';

const GIF_FRAME_COUNT_OPTIONS = Array.from({ length: GIF_FRAME_COUNT.max - GIF_FRAME_COUNT.min + 1 }, (_, index) => {
  const value = GIF_FRAME_COUNT.min + index;
  return { label: `${value} frames`, value: String(value) };
});
// Common timings inside the documented 20–2000 ms range (10 ms steps).
const GIF_FRAME_DURATION_OPTIONS = [50, 100, 150, 200, 300, 500, 1000, 2000].map(value => ({ label: `${value} ms`, value: String(value) }));

type SizeNotice = { size: string; text: string } | null;

export const OpenAIImageSettings: React.FC<ImageSettingsFeedback & {
  config: GenerationConfig;
  onChange: (config: GenerationConfig) => void;
  onSizeAdjustment?: (notice: SizeNotice) => void;
}> = ({ config, onChange, onSizeAdjustment, costPreview, error }) => {
  const options = getOpenAIImageOptions(config.openaiImageOptions, config.imageModel);
  const isEdit = getImageOperation(config) === 'edit';
  const sizeLocked = config.referenceImages.some(ref => ref.isEditSource && ref.editRegion);
  const [draft, setDraft] = useState({ width: String(options.width), height: String(options.height) });
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState<SizeNotice>(null);
  const reportSize = (next: SizeNotice) => {
    setNotice(next);
    onSizeAdjustment?.(next);
  };
  const commitDimensions = (width: string, height: string) => {
    // Valid GIF frames can be smaller than the still-image correction threshold.
    const corrected = validateOpenAIImageSize(`${width}x${height}`, options.outputFormat)
      ? correctOpenAIImageDimensions(Number(width), Number(height), options)
      : { width: Number(width), height: Number(height) };
    setDraft({ width: String(corrected.width), height: String(corrected.height) });
    const changed = corrected.width !== Number(width) || corrected.height !== Number(height);
    reportSize(changed ? { size: `${corrected.width}x${corrected.height}`,
      text: `Auto-adjusted ${width || '—'} × ${height || '—'} → ${corrected.width} × ${corrected.height} px.` } : null);
    if (corrected.width !== options.width || corrected.height !== options.height) update(corrected);
  };
  useEffect(() => {
    setDraft({ width: String(options.width), height: String(options.height) });
    // Old templates can also contain sizes that need correction.
    if (!sizeLocked && options.size === 'custom' && validateOpenAIImageSize(`${options.width}x${options.height}`, options.outputFormat)) {
      commitDimensions(String(options.width), String(options.height));
    }
  }, [options.size, options.width, options.height, options.outputFormat, sizeLocked]);
  const update = (patch: Partial<OpenAIImageOptions>, configPatch: Partial<GenerationConfig> = {}) => {
    onChange({ ...config, ...configPatch, openaiImageOptions: getOpenAIImageOptions({ ...options, ...patch }, config.imageModel) });
  };
  const selectSize = (value: string) => {
    reportSize(null);
    if (value === 'custom') {
      setOpen(true);
      // Start from the selected canvas, not the model's unrelated default.
      const [width, height] = getOpenAIImageSize(config).split('x').map(Number);
      update({ size: 'custom', ...(width && height ? { width, height } : {}) });
    } else if (value === 'auto') update({ size: 'auto' });
    else update({ size: 'preset' }, { resolution: value as Resolution });
  };
  const custom = !sizeLocked && options.size === 'custom';
  const size = getOpenAIImageSize(config);
  const draftSize = `${draft.width}x${draft.height}`;
  const sizeError = custom ? validateOpenAIImageSize(draftSize, options.outputFormat) : null;
  const qualityLabel = SUNBURST_QUALITY_OPTIONS.find(item => item.value === options.quality)?.label;
  const numberField = (axis: 'width' | 'height') => {
    const label = axis === 'width' ? 'Width (px)' : 'Height (px)';
    return <label className="flex min-w-0 flex-col gap-1">
      <span className="pr-label">{label}</span>
      <input aria-label={label} aria-invalid={!!sizeError} type="number" inputMode="numeric" min={16} max={3840} step={16} value={draft[axis]}
        onChange={event => {
          setDraft({ ...draft, [axis]: event.target.value });
          reportSize(null);
        }}
        className="pr-field min-h-11 w-full min-w-0 px-3 text-base tabular-nums" />
    </label>;
  };
  return <>
    {sizeLocked && <span className="pr-chip inline-flex min-h-11 max-w-full items-center gap-2 px-3 text-sm tabular-nums" title="Protected edits preserve the source canvas">
      <Scan aria-hidden className="h-4 w-4 shrink-0 text-royal-300" />{options.width} × {options.height} source
    </span>}
    {!sizeLocked && <>
    <Dropdown label="Aspect Ratio" value={options.size === 'preset' ? config.aspectRatio : options.size}
      options={[...(['1:1', '4:3', '3:4', '16:9', '9:16'] as AspectRatio[]).map(value => ({ label: value, value })), { label: 'Custom size', value: 'custom' }, { label: 'Auto size', value: 'auto' }]}
      onSelect={(value: string) => {
        if (value === 'custom' || value === 'auto') return selectSize(value);
        reportSize(null);
        update({ size: 'preset' }, { aspectRatio: value as AspectRatio });
      }} icon={Ratio} compact />
    {options.size === 'preset' && <Dropdown label="Size" value={config.resolution}
      options={[{ label: 'Auto size', value: 'auto' }, ...(['1K', '2K', '4K'] as Resolution[]).map(value => ({ label: value, value })), { label: 'Custom size', value: 'custom' }]}
      onSelect={selectSize}
      icon={Scan} compact />}
    </>}
    <ImageSettingsPopover label="Sunburst settings" open={open} setOpen={setOpen}
      summary={`${custom ? size.replace('x', ' × ') : qualityLabel ?? options.quality} · ${options.outputFormat.toUpperCase()}`}
      error={sizeError || error} costPreview={custom && draftSize !== size ? undefined : costPreview}>
      {custom && <>
        <CustomImageDimensions size={sizeError ? '' : draftSize} onBlur={() => commitDimensions(draft.width, draft.height)}
          onSwap={() => commitDimensions(draft.height, draft.width)}
          onReset={() => {
            const [width, height] = getOpenAIImageSize({ ...config, openaiImageOptions: { ...options, size: 'preset' } }).split('x');
            commitDimensions(width, height);
          }}>
          {numberField('width')}
          {numberField('height')}
        </CustomImageDimensions>
        <p role="status" className="text-xs leading-5 text-royal-300">
          {notice?.size === size ? notice.text : 'Sizes auto-adjust when you finish editing.'}
        </p>
      </>}
      <div className="flex flex-wrap gap-3">
        <div className="flex min-w-0 flex-[1_1_9rem] flex-col gap-1">
          <span className="pr-label">Quality</span>
          <Dropdown label="Quality" value={options.quality} options={SUNBURST_QUALITY_OPTIONS}
            onSelect={(quality: OpenAIImageOptions['quality']) => update({ quality })} icon={Sparkles} compact />
        </div>
        <div className="flex min-w-0 flex-[1_1_13rem] flex-col gap-1">
          <span className="pr-label">Complexity</span>
          <Dropdown label="Complexity" value={options.complexity || 'high'} options={GPT_IMAGE_26_COMPLEXITY_OPTIONS}
            onSelect={(complexity: OpenAIImageOptions['complexity']) => update({ complexity })} icon={Lightbulb} compact />
        </div>
      </div>
      <div className="flex flex-wrap gap-3 border-t border-[var(--pr-line)] pt-3">
        <div className="flex min-w-0 flex-[1_1_7rem] flex-col gap-1">
          <span className="pr-label">Output</span>
          <Dropdown label="Output" value={options.outputFormat}
            options={GPT_IMAGE_26_OUTPUT_FORMAT_OPTIONS.map(option => ({ ...option, disabled: isEdit && option.value !== 'png' }))}
            onSelect={(outputFormat: OpenAIImageOptions['outputFormat']) => update({ outputFormat })} icon={FileImage} compact />
        </div>
        {options.outputFormat === 'gif' && <>
          <div className="flex min-w-0 flex-[1_1_9rem] flex-col gap-1">
            <span className="pr-label">Frames</span>
            <Dropdown label="Frames" value={String(options.gifFrameCount)} options={GIF_FRAME_COUNT_OPTIONS}
              onSelect={(value: string) => update({ gifFrameCount: Number(value) })} icon={Film} compact />
          </div>
          <div className="flex min-w-0 flex-[1_1_9rem] flex-col gap-1">
            <span className="pr-label">Frame duration</span>
            <Dropdown label="Frame duration" value={String(options.gifFrameDurationMs)}
              options={GIF_FRAME_DURATION_OPTIONS.some(option => option.value === String(options.gifFrameDurationMs)) ? GIF_FRAME_DURATION_OPTIONS
                : [...GIF_FRAME_DURATION_OPTIONS, { label: `${options.gifFrameDurationMs} ms`, value: String(options.gifFrameDurationMs) }]}
              onSelect={(value: string) => update({ gifFrameDurationMs: Number(value) })} icon={Clock} compact />
          </div>
        </>}
      </div>
    </ImageSettingsPopover>
  </>;
};
