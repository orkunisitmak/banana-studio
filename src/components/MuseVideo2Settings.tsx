import React from 'react';
import { Clock, Film, Ratio, Volume2 } from 'lucide-react';
import {
  MUSE_VIDEO_2_MODEL, MUSE_VIDEO_2_MODE_LABELS, getMuseVideo2AspectRatios, getMuseVideo2PromptLimit,
  type MuseVideo2Mode,
} from '../lib/video/museVideo2';
import type { GenerationConfig, VideoAspectRatio } from '../types';
import { Dropdown } from './ControlDropdown';

const actions = (Object.keys(MUSE_VIDEO_2_MODE_LABELS) as MuseVideo2Mode[]).map(value => ({
  value, label: MUSE_VIDEO_2_MODE_LABELS[value],
}));
const durations = Array.from({ length: 30 - 4 + 1 }, (_, i) => ({ label: `${i + 4}s`, value: String(i + 4) }));
const references = 'Add up to 20 images (@Image1) and 5 audio clips (@Audio1, first 30s each).';
const hints: Record<MuseVideo2Mode, string> = {
  text_to_video: 'Describe the scene, motion and sound. Choose another action to attach media.',
  image_to_video: 'Attach one first frame and describe what happens next. Auto uses the closest ratio to that image.',
  reference_to_video: `References are optional. ${references}`,
  video_to_video: `Use 1–5 videos in order (@Video1, @Video2…). Each must be at least 4s, 30s total maximum. Auto follows the first video. ${references}`,
  continue_video: `Attach one video of at least 4s. Only the last 30s of the previous video are used. Describe the next action or start with “Hard cut to”. Only the new clip is returned. ${references}`,
};

export function getMuseVideo2Hint(mode: MuseVideo2Mode) {
  return `${hints[mode]} Prompt limit: ${getMuseVideo2PromptLimit(mode).toLocaleString('en-US')} characters.`;
}

function withMuseAction(config: GenerationConfig, mode: MuseVideo2Mode, videoDuration: number): GenerationConfig {
  const images = config.referenceImages;
  const videos = config.referenceVideos || [];
  // Keep every attachment in order. Re-created drafts can carry explicit roles
  // that must not turn into an implicit keyframe or continuation on another route.
  return {
    ...config, videoModel: MUSE_VIDEO_2_MODEL, museVideo2Mode: mode, videoOperation: 'generate',
    magi2Mode: undefined, h3MaxMode: undefined, h3MaxOptions: undefined, falSeedanceOptions: undefined, happyWanOptions: undefined,
    videoQuality: '720p', audioEnabled: true, videoPromptExpansionMode: 'disabled',
    videoDuration, videoAspectRatio: getMuseVideo2AspectRatios(mode)[0],
    referenceImages: images.some(image => image.isFirstFrame || image.isLastFrame)
      ? images.map(image => image.isFirstFrame || image.isLastFrame ? { ...image, isFirstFrame: false, isLastFrame: false } : image) : images,
    referenceVideos: videos.some(video => video.isContinuation)
      ? videos.map(video => video.isContinuation ? { ...video, isContinuation: false } : video) : videos,
  };
}

export function selectMuseVideo2(config: GenerationConfig): GenerationConfig {
  const images = config.referenceImages;
  const videos = config.referenceVideos || [];
  const continuing = videos.length === 1 && (videos[0].isContinuation || config.videoOperation === 'extend'
    || config.videoModel === 'minimax-h3' && config.h3MaxMode === 'extend_video');
  const mode: MuseVideo2Mode = continuing ? 'continue_video' : videos.length ? 'video_to_video'
    : config.referenceAudios?.length || images.length > 1 ? 'reference_to_video' : images.length ? 'image_to_video' : 'text_to_video';
  return withMuseAction(config, mode, 5);
}

export function MuseVideo2Settings({ config, onChange }: { config: GenerationConfig; onChange: (config: GenerationConfig) => void }) {
  const mode = config.museVideo2Mode ?? 'text_to_video';
  const ratios = getMuseVideo2AspectRatios(mode);
  return <div role="group" aria-label="Muse Video 2 settings" className="flex min-w-0 max-w-full flex-wrap items-center gap-1.5 sm:gap-2">
    <Dropdown label="Muse Video 2 action" icon={Film} compact value={mode} options={actions} onSelect={(museVideo2Mode: MuseVideo2Mode) => {
      if (museVideo2Mode === mode) return;
      onChange(withMuseAction(config, museVideo2Mode, config.videoDuration));
    }} />
    <Dropdown label="Ratio" icon={Ratio} compact value={config.videoAspectRatio || ratios[0]}
      options={ratios.map(value => ({ label: value === 'adaptive' ? mode === 'image_to_video' ? 'Auto (first frame)' : 'Auto (first video)' : value, value }))}
      onSelect={(videoAspectRatio: VideoAspectRatio) => onChange({ ...config, videoAspectRatio })} />
    <Dropdown label="Duration" icon={Clock} compact value={String(config.videoDuration ?? 5)} options={durations}
      onSelect={value => onChange({ ...config, videoDuration: Number(value) })} />
    <span className="inline-flex min-w-0 items-center gap-2 py-1 text-xs text-[var(--pr-muted)]">
      <span className="pr-chip px-2 py-1 font-medium tabular-nums">720p</span>
      <span className="inline-flex items-center gap-1.5">
        <Volume2 className="h-4 w-4 shrink-0 text-royal-300" aria-hidden="true" /> Synchronized sound
      </span>
    </span>
  </div>;
}
