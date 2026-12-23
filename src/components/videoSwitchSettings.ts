import type { GenerationConfig } from '../types';

type VideoSettings = Pick<GenerationConfig, 'videoDuration' | 'videoAspectRatio' | 'videoQuality'>;

/** What the user had before a model or action switch, and what the switch put there instead. */
interface VideoSwitch { own: VideoSettings; applied: VideoSettings }

/** The last model switch, and the last action switch made on that model since. */
export interface VideoSwitches { model?: VideoSwitch; action?: VideoSwitch }

const settingsOf = ({ videoDuration, videoAspectRatio, videoQuality }: VideoSettings): VideoSettings => ({ videoDuration, videoAspectRatio, videoQuality });

export const recordVideoSwitch = (own: GenerationConfig, applied: GenerationConfig): VideoSwitch => ({ own: settingsOf(own), applied: settingsOf(applied) });

// Edit, Extend or Upscale from a saved draft or the previous model has no action record here;
// Auto and the source ratio belong to that action.
const sourceAction = ({ videoOperation, videoQuality }: GenerationConfig, own?: VideoSettings): VideoSwitch | undefined =>
  videoOperation === 'edit' || videoOperation === 'extend' || videoOperation === 'upscale'
    ? { own: { videoDuration: own?.videoDuration ?? 5, videoAspectRatio: own?.videoAspectRatio ?? '16:9', videoQuality },
        applied: { videoDuration: -1, videoAspectRatio: 'adaptive', videoQuality } }
    : undefined;

// Replaced settings come back; anything chosen since the switch stays.
const undoSwitch = (draft: GenerationConfig, last?: VideoSwitch): GenerationConfig => last ? { ...draft,
  videoDuration: draft.videoDuration === last.applied.videoDuration ? last.own.videoDuration : draft.videoDuration,
  videoAspectRatio: draft.videoAspectRatio === last.applied.videoAspectRatio ? last.own.videoAspectRatio : draft.videoAspectRatio,
  videoQuality: draft.videoQuality === last.applied.videoQuality ? last.own.videoQuality : draft.videoQuality,
} : draft;

/** The draft an action switch starts from. What the model switch replaced stays replaced: this model may not offer it. */
export const beforeActionSwitch = (draft: GenerationConfig, { model, action }: VideoSwitches): GenerationConfig =>
  undoSwitch(draft, action ?? sourceAction(draft, model?.own));

/** The draft a model switch starts from. The next model fits the settings to what it offers. */
export const beforeModelSwitch = (draft: GenerationConfig, switches: VideoSwitches): GenerationConfig =>
  undoSwitch(beforeActionSwitch(draft, switches), switches.model);
