import { getMagi2AspectRatios, MAGI2_LIMITS, type Magi2Mode } from './magi2.ts';

// Adapted from SandAI's MAGI-2 Preview caption compilers, not fetched at runtime:
// https://github.com/SandAI-org/MAGI-2-Preview/tree/main/inference/prompt_enhancement/prompts
// The flagship provider accepts a variable duration and also has an omni-reference route.
const textCaption = (duration: number, ratio: string) => `Use exactly two top-level keys: global_layer and dynamic_layer. Build the static baseline once, then link each timed change back to it. Use this compact schema (fill values; use empty arrays for absent elements):
{"global_layer":{
 "context":"","description":"","aesthetics":{"style":"","contrast":"","saturation":"","color_scheme":"","visual_effects":"","mood_atmosphere":""},
 "audio_baseline":{"ambience":"","dialogue":{"language":"","speaker_tags":[]}},
 "objects_static":[{"object_id":"<object 1>","description":"","shape_and_color":"","texture":"","relative_size":"","position":"","orientation":""}],
 "video_metadata":{"duration":${duration},"aspect_ratio":"${ratio}"},"lighting_baseline":{"conditions":"","direction":"","shadows":"","source_consistency":""},"environment_baseline":{"background_setting":""},
 "alive_subjects_static":[{"subject_id":"<subject 1>","description":"","position":"","orientation":"","visual_attributes":{"gender":"","ethnicity":"","age_group":"","facial_features":"","clothing":"","appearance_details":""}}],
 "camera_cinematography":{"overall_camera_style":"","default_depth_of_field":"","lens_focal_length":""}},
 "dynamic_layer":{"timeline_segments":[{
 "segment_basic_info":{"timestamp_range":"","segment_description":"","active_background":"","lighting_delta":"","camera_delta":{"focus":"","camera_position":"","composition":"","camera_movement":{"type":"","direction":"","intensity":""}}},
 "objects":[{"object_id":"<object 1>","timestamp":"","number_of_objects":1,"dynamic_state":{"state_change":"","motion_detail":"","visible_condition":""},"spatial_position":{"location":"","relative_size":"","orientation":""}}],
 "alive_subjects":[{"subject_id":"<subject 1>","timestamp":"","number_of_subjects":1,"spatial_position":{"location":"","relative_size":"","orientation":""},"action":{"primary_action":"","body_configuration":"","motion_detail":"","interaction":"","facial_expression":""}}],
 "text_render":[{"text":"","timestamp":"","location":"","size":"","color":"","font":"","appearance_details":""}],
 "causal_events":[{"event_id":"event 1","timestamp_range":"","trigger":"","effect_outcome":"","physics":""}],
 "audio":{"dialogue_lines":[{"timestamp":"","speaker":"","text":"","delivery":""}],"ambience_deltas":[{"timestamp_range":"","ambience":""}],"special_audio_events":[{"timestamp":"","sound_description":"","visual_sync":""}]}}]}}
Set video_metadata to the selected duration (number) and aspect ratio. Use sequential <subject N> and <object N> IDs and reuse them across segments; link dialogue speakers to speaker_tags. Use MM:SS.s-MM:SS.s ranges. In each segment_description state the framing, main action, cause and resolved outcome. Carry each ending state into the next segment. Use the fewest segments the requested action needs.`;

const frameCaption = `Use this image-to-video caption schema:
{"global_caption":{"core_caption":"","format_and_structure":"","narrative_and_emotional_design":"","visual_design":"","audio_design":"","continuity_requirements":[]},"reference_bank":[],"shot_timeline":[],"audio_event_timeline":[],"visible_text":[],"generation_requirements":[]}
Study the actual First frame: its subjects, layout, composition, lighting, palette, texture and existing lettering establish the opening state. Record their visible identity and design in reference_bank. Describe motion from start through contact, weight shift or other physical response to a settled end; specify how the camera moves from the initial framing. Keep identity, geometry and lighting stable except for requested changes. Default to a continuous shot unless the brief calls for cuts. In shot_timeline give time ranges, action and camera; put synchronized sound in audio_event_timeline. Use empty arrays when inapplicable.`;

type GuideSettings = {
  mode: Magi2Mode; duration: number; aspectRatio?: string; audioEnabled?: boolean;
  images: number; videos: number; audios: number;
};

export function buildMagi2PromptGuide({ mode, duration, aspectRatio, audioEnabled, images, videos, audios }: GuideSettings): string {
  const ratio = aspectRatio ?? getMagi2AspectRatios(mode)[0];
  const inputs = mode === 'image_to_video'
    ? images === 2 ? 'Arrive at the supplied Last frame with a plausible transition.' : 'Only the First frame is supplied; the ending follows the draft.'
    : mode === 'reference_to_video'
      ? `Omni-reference: ${images} images, ${videos} videos, ${audios} audio clips. Bind the requested roles to the ordered one-based labels Image N, Video N and Audio N. These guide the scene; they are not first or last frames. Do not infer unseen video or unheard audio content from metadata.`
      : 'Text to video: no media are attached. Establish the scene from the draft alone.';
  return `Compile the user draft into a MAGI-2 ${mode} audiovisual director caption. Return one valid JSON object only, without Markdown, commentary or URLs; stay within ${MAGI2_LIMITS.maxPromptLength} characters.
Cover exactly ${duration} seconds, from 0.0 to ${duration}.0, without gaps, overlaps or events outside their shot. Aspect ratio: ${ratio === 'adaptive' ? 'adaptive (match the first frame)' : ratio}.
Preserve the explicit subjects, order of events, ending, exclusions, framing and style. Use affirmative, observable action, camera and lighting descriptions. Elaborate only what helps render the requested action. Keep spoken dialogue and readable text verbatim in their original language; never invent dialogue or signage. Use provider-native reference labels, not editor tokens or unsupported controls.
${audioEnabled === false ? 'Silent video: leave all sound and dialogue fields empty; describe visual action only.' : 'Synchronize requested sound to its visible cause.'}
${inputs}
${mode === 'image_to_video' ? frameCaption : textCaption(duration, ratio)}`;
}
