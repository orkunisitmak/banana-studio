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
const toggleClass = 'flex h-[42px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-white/[0.07] bg-[#171e28] px-2.5 text-xs text-gray-300 cursor-pointer';
const safetyHint = 'Disabling checks requires fal account authorization.';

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
    happyWanOptions: { ...DEFAULT_HAPPY_WAN_OPTIONS, ...config.happyWanOptions, tier: getHappyWanTier(config.happyWanOptions) },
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
    tier: getHappyWanTier(config.happyWanOptions),
  };
  const updateOptions = (patch: Partial<HappyWanOptions>) => onChange({
    ...config,
    happyWanOptions: { ...options, ...patch },
  });
  return <>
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
      <span className="flex h-[42px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-white/[0.07] bg-[#171e28] px-2.5 text-xs text-gray-400" title="Edit output length follows the source video.">
        <Clock className="h-3.5 w-3.5 text-gray-500" />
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
    <label className={toggleClass} title={safetyHint}>
      <input
        type="checkbox"
        aria-label="Safety checker"
        aria-description={safetyHint}
        checked={options.enableSafetyChecker}
        className="accent-violet-400"
        onChange={e => updateOptions({ enableSafetyChecker: e.target.checked })}
      />
      Safety checker
    </label>
  </>;
}
