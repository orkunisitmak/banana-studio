import React from 'react';
import { Clock, Ratio, Scan, Volume2, Zap } from 'lucide-react';
import {
  DEFAULT_HAPPY_WAN_OPTIONS,
  getHappyWanDurationOptions,
  getHappyWanLimits,
  getHappyWanMode,
  getHappyWanTier,
  HAPPY_WAN_ASPECT_RATIOS,
  HAPPY_WAN_DURATION,
  HAPPY_WAN_LABEL,
  HAPPY_WAN_MODEL,
  HAPPY_WAN_OPERATIONS,
  HAPPY_WAN_QUALITIES,
  HAPPY_WAN_TIERS,
  isHappyWanQuality,
  normalizeHappyWanDuration,
  type HappyWanAspectRatio,
  type HappyWanOptions,
  type HappyWanTier,
} from '../lib/video/happyWan';
import type { GenerationConfig, VideoAspectRatio, VideoDuration, VideoOperation, VideoQuality } from '../types';
import { Dropdown } from './ControlDropdown';

const ratios = HAPPY_WAN_ASPECT_RATIOS.map(value => ({ label: value === 'adaptive' ? 'Auto (adaptive)' : value, value }));
const qualities = HAPPY_WAN_QUALITIES.map(value => ({ label: value, value }));

const trimHappyWanAttachments = (config: GenerationConfig, videoOperation: VideoOperation) => {
  const limits = getHappyWanLimits(videoOperation);
  const images = (config.referenceImages || []).slice(0, limits.images);
  const videos = (config.referenceVideos || []).slice(0, limits.videos).map(video => video.isContinuation ? { ...video, isContinuation: false } : video);
  const audios = (config.referenceAudios || []).slice(0, limits.audios);
  return {
    referenceImages: videoOperation === 'generate' ? images : images.map(image => image.isFirstFrame || image.isLastFrame ? { ...image, isFirstFrame: false, isLastFrame: false } : image),
    referenceVideos: videos,
    referenceAudios: audios,
  };
};

export function selectHappyWan(config: GenerationConfig): GenerationConfig {
  const operation = config.videoOperation || 'generate';
  const videoOperation: VideoOperation = HAPPY_WAN_OPERATIONS.some(option => option.value === operation) ? operation : 'generate';
  const attachments = trimHappyWanAttachments(config, videoOperation);
  const mode = getHappyWanMode({ ...config, ...attachments, videoOperation });
  const ratio = HAPPY_WAN_ASPECT_RATIOS.includes(config.videoAspectRatio as HappyWanAspectRatio) ? config.videoAspectRatio : 'adaptive';
  return {
    ...config,
    ...attachments,
    videoModel: HAPPY_WAN_MODEL,
    videoOperation,
    magi2Mode: undefined,
    h3MaxMode: undefined,
    h3MaxOptions: undefined,
    falSeedanceOptions: undefined,
    videoQuality: isHappyWanQuality(config.videoQuality) ? config.videoQuality : '1080p',
    videoDuration: normalizeHappyWanDuration(mode, Number(config.videoDuration)) as VideoDuration,
    videoAspectRatio: videoOperation === 'generate' ? ratio : 'adaptive',
    audioEnabled: config.audioEnabled !== false,
    happyWanOptions: { ...DEFAULT_HAPPY_WAN_OPTIONS, ...config.happyWanOptions, enableSafetyChecker: false, tier: getHappyWanTier(config.happyWanOptions) },
  };
}

export function HappyWanSettings({ config, onChange }: { config: GenerationConfig; onChange: (config: GenerationConfig) => void }) {
  const mode = getHappyWanMode(config);
  const isEdit = mode === 'edit';
  const isExtend = mode === 'extend';
  const durationOptions = getHappyWanDurationOptions(mode).map(value => ({
    label: value === HAPPY_WAN_DURATION.auto ? 'Auto' : isExtend ? `+${value}s` : `${value}s`,
    value: String(value),
  }));
  const options: HappyWanOptions = {
    ...DEFAULT_HAPPY_WAN_OPTIONS,
    ...config.happyWanOptions,
    enableSafetyChecker: false,
    tier: getHappyWanTier(config.happyWanOptions),
  };
  const updateOptions = (patch: Partial<HappyWanOptions>) => onChange({
    ...config,
    happyWanOptions: { ...options, ...patch, enableSafetyChecker: false },
  });
  return <div role="group" aria-label={HAPPY_WAN_LABEL} className="flex min-w-0 max-w-full flex-wrap items-center gap-1.5 tabular-nums min-[371px]:gap-2">
    <Dropdown
      label="Tier"
      value={options.tier}
      options={HAPPY_WAN_TIERS}
      onSelect={(tier: HappyWanTier) => updateOptions({ tier })}
      icon={Zap}
      compact
    />
    {!isEdit && !isExtend && (
      <Dropdown
        label="Ratio"
        value={HAPPY_WAN_ASPECT_RATIOS.includes(config.videoAspectRatio as HappyWanAspectRatio) ? config.videoAspectRatio : 'adaptive'}
        options={ratios}
        onSelect={(videoAspectRatio: VideoAspectRatio) => onChange({ ...config, videoAspectRatio })}
        icon={Ratio}
        compact
      />
    )}
    <Dropdown
      label="Quality"
      value={isHappyWanQuality(config.videoQuality) ? config.videoQuality : '1080p'}
      options={qualities}
      onSelect={(videoQuality: VideoQuality) => onChange({ ...config, videoQuality })}
      icon={Scan}
      compact
    />
    {isEdit ? (
      <span
        role="note"
        title="Edit output length follows the source video."
        className="pr-chip inline-flex min-h-[42px] min-w-0 max-w-full items-center gap-1.5 px-3 py-1.5 text-xs font-medium [overflow-wrap:anywhere]"
      >
        <Clock aria-hidden="true" className="h-4 w-4 shrink-0 text-royal-300" />
        Source length
      </span>
    ) : (
      <Dropdown
        label={isExtend ? 'Added duration' : 'Duration'}
        value={String(normalizeHappyWanDuration(mode, Number(config.videoDuration)))}
        options={durationOptions}
        onSelect={value => onChange({ ...config, videoDuration: Number(value) as VideoDuration })}
        icon={Clock}
        compact
      />
    )}
    <Dropdown
      label="Audio"
      value={config.audioEnabled === false ? 'off' : 'on'}
      options={[{ label: 'Generate audio', value: 'on' }, { label: 'Silent video', value: 'off' }]}
      onSelect={value => onChange({ ...config, audioEnabled: value === 'on' })}
      icon={Volume2}
      compact
    />
  </div>;
}
