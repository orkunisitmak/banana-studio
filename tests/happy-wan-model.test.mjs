import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const compiled = await build({
  stdin: {
    contents: `
      export * from './src/lib/video/happyWan.ts';
      export { buildHappyWanPromptGuide, HAPPY_WAN_PROMPT_EXAMPLES } from './src/lib/video/happyWanPromptGuide.ts';
    `,
    resolveDir: root,
    loader: 'ts',
  },
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node',
});
const {
  buildHappyWanInput,
  DEFAULT_HAPPY_WAN_OPTIONS,
  estimateHappyWanCost,
  getHappyWanConfigError,
  getHappyWanDurationOptions,
  getHappyWanEndpoint,
  getHappyWanFrames,
  getHappyWanLabel,
  getHappyWanLimits,
  getHappyWanMode,
  getHappyWanTier,
  HAPPY_WAN_ALL_ENDPOINTS,
  HAPPY_WAN_ASPECT_RATIOS,
  HAPPY_WAN_CLIP_MIME,
  HAPPY_WAN_DURATION,
  HAPPY_WAN_ENDPOINTS,
  HAPPY_WAN_LABEL,
  HAPPY_WAN_LIMITS,
  HAPPY_WAN_MODE_LABELS,
  HAPPY_WAN_MODEL,
  HAPPY_WAN_OPERATIONS,
  HAPPY_WAN_PRICING,
  HAPPY_WAN_PRIME_ENDPOINTS,
  HAPPY_WAN_PRIME_LABEL,
  HAPPY_WAN_QUALITIES,
  HAPPY_WAN_QUEUE_APP,
  HAPPY_WAN_TIERS,
  isHappyWanQuality,
  normalizeHappyWanDuration,
  normalizeHappyWanPrompt,
  parseHappyWanEndpoint,
  resolveHappyWanTier,
  buildHappyWanPromptGuide,
  HAPPY_WAN_PROMPT_EXAMPLES,
} = await import(`data:text/javascript;base64,${Buffer.from(compiled.outputFiles[0].text).toString('base64')}`);

const imgUrl = 'https://media.example.com/ref.png';
const endUrl = 'https://media.example.com/end.jpg';
const vidUrl = 'https://media.example.com/clip.mp4';
const audUrl = 'https://media.example.com/audio.wav';

const img = (id, extra = {}) => ({
  id,
  data: `https://media.example.com/${id}.png`,
  mimeType: 'image/png',
  ...extra,
});
const vid = (id, extra = {}) => ({
  id,
  url: `https://media.example.com/${id}.mp4`,
  mimeType: 'video/mp4',
  duration: 5,
  size: 1024 * 1024,
  ...extra,
});
const aud = (id, extra = {}) => ({
  id,
  url: `https://media.example.com/${id}.wav`,
  mimeType: 'audio/wav',
  duration: 5,
  size: 512 * 1024,
  ...extra,
});

const baseConfig = {
  videoOperation: 'generate',
  videoQuality: '1080p',
  videoDuration: 5,
  videoAspectRatio: 'adaptive',
  prompt: 'A red fox trots across fresh snow.',
  audioEnabled: true,
  happyWanOptions: { ...DEFAULT_HAPPY_WAN_OPTIONS },
  referenceImages: [],
  referenceVideos: [],
  referenceAudios: [],
};

test('Happy Wan constants, endpoints, limits, operations and duration helpers match contract', () => {
  assert.equal(HAPPY_WAN_MODEL, 'happy-wan');
  assert.equal(HAPPY_WAN_LABEL, 'Happy Wan');
  assert.equal(HAPPY_WAN_PRIME_LABEL, 'Happy Wan Prime');
  assert.equal(HAPPY_WAN_QUEUE_APP, 'alibaba/happy-wan');
  assert.deepEqual(HAPPY_WAN_TIERS, [
    { label: 'Standard', value: 'standard' },
    { label: 'Prime', value: 'prime' },
  ]);
  assert.deepEqual(HAPPY_WAN_ENDPOINTS, {
    text_to_video: 'alibaba/happy-wan/text-to-video',
    image_to_video: 'alibaba/happy-wan/image-to-video',
    reference_to_video: 'alibaba/happy-wan/reference-to-video',
    edit: 'alibaba/happy-wan/edit-video',
    extend: 'alibaba/happy-wan/extend-video',
  });
  assert.deepEqual(HAPPY_WAN_PRIME_ENDPOINTS, {
    text_to_video: 'alibaba/happy-wan/prime/text-to-video',
    image_to_video: 'alibaba/happy-wan/prime/image-to-video',
    reference_to_video: 'alibaba/happy-wan/prime/reference-to-video',
    edit: 'alibaba/happy-wan/prime/edit-video',
    extend: 'alibaba/happy-wan/prime/extend-video',
  });
  assert.deepEqual(HAPPY_WAN_ALL_ENDPOINTS, [
    ...Object.values(HAPPY_WAN_ENDPOINTS),
    ...Object.values(HAPPY_WAN_PRIME_ENDPOINTS),
  ]);
  assert.equal(HAPPY_WAN_ALL_ENDPOINTS.length, 10);
  for (const mode of Object.keys(HAPPY_WAN_ENDPOINTS)) {
    assert.equal(getHappyWanEndpoint(mode), HAPPY_WAN_ENDPOINTS[mode]);
    assert.equal(getHappyWanEndpoint(mode, 'standard'), HAPPY_WAN_ENDPOINTS[mode]);
    assert.equal(getHappyWanEndpoint(mode, 'prime'), HAPPY_WAN_PRIME_ENDPOINTS[mode]);
    assert.deepEqual(parseHappyWanEndpoint(HAPPY_WAN_ENDPOINTS[mode]), { mode, tier: 'standard' });
    assert.deepEqual(parseHappyWanEndpoint(HAPPY_WAN_PRIME_ENDPOINTS[mode]), { mode, tier: 'prime' });
  }
  for (const junk of [undefined, null, '', 'alibaba/happy-wan', 'alibaba/happy-wan/prime', 'alibaba/happy-wan/prime/upscale', 'alibaba/happy-wan/unknown', 42, {}]) {
    assert.equal(parseHappyWanEndpoint(junk), undefined, String(junk));
  }
  assert.equal(getHappyWanTier(), 'standard');
  assert.equal(getHappyWanTier(null), 'standard');
  assert.equal(getHappyWanTier({}), 'standard');
  assert.equal(getHappyWanTier({ tier: 'standard' }), 'standard');
  assert.equal(getHappyWanTier({ tier: 'prime' }), 'prime');
  assert.equal(getHappyWanTier({ tier: 'Prime' }), 'standard');
  assert.equal(getHappyWanTier({ tier: 'unknown' }), 'standard');
  assert.equal(resolveHappyWanTier({ tier: 'prime' }, 'alibaba/happy-wan/text-to-video'), 'prime');
  assert.equal(resolveHappyWanTier({ tier: 'standard' }, 'alibaba/happy-wan/prime/text-to-video'), 'standard');
  assert.equal(resolveHappyWanTier({ tier: 'Prime' }, 'alibaba/happy-wan/prime/text-to-video'), 'prime');
  assert.equal(resolveHappyWanTier({ tier: 'unknown' }, 'alibaba/happy-wan/prime/edit-video'), 'prime');
  assert.equal(resolveHappyWanTier(undefined, 'alibaba/happy-wan/prime/extend-video'), 'prime');
  assert.equal(resolveHappyWanTier(null, 'alibaba/happy-wan/text-to-video'), 'standard');
  assert.equal(resolveHappyWanTier({}, undefined), 'standard');
  assert.equal(resolveHappyWanTier({ tier: 'Prime' }, null), 'standard');
  assert.equal(getHappyWanLabel(), 'Happy Wan');
  assert.equal(getHappyWanLabel('standard'), 'Happy Wan');
  assert.equal(getHappyWanLabel('prime'), 'Happy Wan Prime');
  assert.deepEqual(HAPPY_WAN_MODE_LABELS, {
    text_to_video: 'Text to video',
    image_to_video: 'Image to video',
    reference_to_video: 'Reference to video',
    edit: 'Video edit',
    extend: 'Extend',
  });
  assert.deepEqual(HAPPY_WAN_OPERATIONS.map(op => op.value), ['generate', 'edit', 'extend']);
  assert.deepEqual(HAPPY_WAN_ASPECT_RATIOS, ['adaptive', '21:9', '16:9', '4:3', '1:1', '3:4', '9:16']);
  assert.deepEqual(HAPPY_WAN_QUALITIES, ['480p', '720p', '1080p']);
  assert.deepEqual(HAPPY_WAN_DURATION, { min: 2, max: 45, default: 5, auto: -1 });
  assert.deepEqual(HAPPY_WAN_PRICING, {
    standard: {
      output: { '480p': 0.05, '720p': 0.10, '1080p': 0.20 },
      inputVideo: { '480p': 0.05, '720p': 0.10, '1080p': 0.20 },
    },
    prime: {
      output: { '480p': 0.068, '720p': 0.14, '1080p': 0.28 },
      inputVideo: { '480p': 0.0408, '720p': 0.084, '1080p': 0.168 },
    },
  });
  assert.deepEqual(DEFAULT_HAPPY_WAN_OPTIONS, { enableSafetyChecker: false, tier: 'standard' });
  assert.equal(HAPPY_WAN_LIMITS.referenceImages, 50);
  assert.equal(HAPPY_WAN_LIMITS.referenceVideos, 10);
  assert.equal(HAPPY_WAN_LIMITS.extraReferenceVideos, 9);
  assert.equal(HAPPY_WAN_LIMITS.referenceAudios, 10);
  assert.equal(HAPPY_WAN_LIMITS.prompt, 20000);
  assert.deepEqual(getHappyWanLimits('generate'), { images: 50, videos: 10, audios: 10 });
  assert.deepEqual(getHappyWanLimits('edit'), { images: 50, videos: 10, audios: 10 });
  assert.deepEqual(getHappyWanLimits('extend'), { images: 50, videos: 10, audios: 10 });

  assert.equal(isHappyWanQuality('480p'), true);
  assert.equal(isHappyWanQuality('720p'), true);
  assert.equal(isHappyWanQuality('1080p'), true);
  assert.equal(isHappyWanQuality('4K'), false);
  assert.equal(isHappyWanQuality('360p'), false);

  assert.deepEqual(getHappyWanDurationOptions('edit'), []);
  for (const mode of ['text_to_video', 'image_to_video', 'reference_to_video', 'extend']) {
    const options = getHappyWanDurationOptions(mode);
    assert.equal(options[0], -1);
    assert.equal(options[1], 2);
    assert.equal(options.at(-1), 45);
    assert.equal(options.length, 45);
  }

  assert.equal(normalizeHappyWanDuration('edit', 10), -1);
  assert.equal(normalizeHappyWanDuration('text_to_video', -1), -1);
  assert.equal(normalizeHappyWanDuration('text_to_video', 1), 2);
  assert.equal(normalizeHappyWanDuration('text_to_video', 46), 45);
  assert.equal(normalizeHappyWanDuration('text_to_video', 12.4), 12);
  assert.equal(normalizeHappyWanDuration('extend', 0), 5);
  assert.equal(normalizeHappyWanDuration('extend', Number.NaN), 5);

  assert.equal(HAPPY_WAN_CLIP_MIME.video.test('video/mp4'), true);
  assert.equal(HAPPY_WAN_CLIP_MIME.video.test('video/quicktime'), true);
  assert.equal(HAPPY_WAN_CLIP_MIME.video.test('video/webm'), false);
  assert.equal(HAPPY_WAN_CLIP_MIME.audio.test('audio/wav'), true);
  assert.equal(HAPPY_WAN_CLIP_MIME.audio.test('audio/mpeg'), true);
  assert.equal(HAPPY_WAN_CLIP_MIME.audio.test('audio/mp3'), true);
  assert.equal(HAPPY_WAN_CLIP_MIME.audio.test('audio/ogg'), false);
});

test('getHappyWanMode infers all five routes from action and attachments', () => {
  assert.equal(getHappyWanMode(baseConfig), 'text_to_video');
  assert.equal(getHappyWanMode({ ...baseConfig, referenceImages: [img('s', { isFirstFrame: true })] }), 'image_to_video');
  assert.equal(getHappyWanMode({ ...baseConfig, referenceImages: [img('e', { isLastFrame: true })] }), 'image_to_video');
  assert.equal(getHappyWanMode({ ...baseConfig, referenceImages: [img('s', { isFirstFrame: true }), img('e', { isLastFrame: true })] }), 'image_to_video');
  assert.equal(getHappyWanMode({ ...baseConfig, referenceImages: [img('r')] }), 'reference_to_video');
  assert.equal(getHappyWanMode({ ...baseConfig, referenceVideos: [vid('v1')] }), 'reference_to_video');
  assert.equal(getHappyWanMode({ ...baseConfig, referenceAudios: [aud('a1')] }), 'reference_to_video');
  assert.equal(getHappyWanMode({ ...baseConfig, videoOperation: 'edit', referenceImages: [img('s', { isFirstFrame: true })] }), 'edit');
  assert.equal(getHappyWanMode({ ...baseConfig, videoOperation: 'extend', referenceVideos: [vid('v1')] }), 'extend');

  const frames = getHappyWanFrames([img('e', { isLastFrame: true }), img('s', { isFirstFrame: true })]);
  assert.equal(frames.start?.id, 's');
  assert.equal(frames.end?.id, 'e');
});

test('buildHappyWanInput emits exact wire keys for all five endpoints and every valid combination', () => {
  // 3 resolutions x 7 aspect ratios
  for (const resolution of ['480p', '720p', '1080p']) {
    for (const aspectRatio of HAPPY_WAN_ASPECT_RATIOS) {
      const built = buildHappyWanInput({
        mode: 'text_to_video',
        prompt: 'A lantern drifts across dark water.',
        resolution,
        aspectRatio,
        duration: 5,
      });
      assert.equal(built.endpoint, 'alibaba/happy-wan/text-to-video');
      assert.equal(built.mode, 'text_to_video');
      assert.deepEqual(Object.keys(built.input).sort(), ['aspect_ratio', 'audio', 'duration', 'enable_safety_checker', 'prompt', 'resolution']);
      assert.deepEqual(built.input, {
        prompt: 'A lantern drifts across dark water.',
        resolution,
        aspect_ratio: aspectRatio,
        duration: 5,
        audio: true,
        enable_safety_checker: false,
      });
    }
  }

  // Duration boundaries and Auto conversions
  assert.equal(buildHappyWanInput({ mode: 'text_to_video', prompt: 'x', resolution: '720p', duration: 2 }).input.duration, 2);
  assert.equal(buildHappyWanInput({ mode: 'text_to_video', prompt: 'x', resolution: '720p', duration: 45 }).input.duration, 45);
  assert.equal(buildHappyWanInput({ mode: 'text_to_video', prompt: 'x', resolution: '720p', duration: null }).input.duration, null);
  assert.equal(buildHappyWanInput({ mode: 'text_to_video', prompt: 'x', resolution: '720p', duration: -1 }).input.duration, null);
  assert.equal(buildHappyWanInput({ mode: 'text_to_video', prompt: 'x', resolution: '720p' }).input.duration, null);

  // Explicit boolean toggles and defaults
  const enabled = buildHappyWanInput({
    mode: 'text_to_video', prompt: 'x', resolution: '480p', duration: 5, audio: true, enableSafetyChecker: true,
  });
  assert.equal(enabled.input.audio, true);
  assert.equal(enabled.input.enable_safety_checker, true);

  const muted = buildHappyWanInput({
    mode: 'text_to_video', prompt: 'x', resolution: '480p', duration: 5, audio: false, enableSafetyChecker: false,
  });
  assert.equal(muted.input.audio, false);
  assert.equal(muted.input.enable_safety_checker, false);

  // Image to video: start only, end only, and both
  const startOnly = buildHappyWanInput({ mode: 'image_to_video', prompt: 'Move forward.', resolution: '1080p', aspectRatio: '16:9', duration: 8, startImageUrl: imgUrl });
  assert.equal(startOnly.endpoint, 'alibaba/happy-wan/image-to-video');
  assert.deepEqual(Object.keys(startOnly.input).sort(), ['aspect_ratio', 'audio', 'duration', 'enable_safety_checker', 'prompt', 'resolution', 'start_image_url']);
  assert.equal(startOnly.input.start_image_url, imgUrl);

  const endOnly = buildHappyWanInput({ mode: 'image_to_video', prompt: 'Arrive at still.', resolution: '720p', duration: 6, endImageUrl: endUrl });
  assert.deepEqual(Object.keys(endOnly.input).sort(), ['aspect_ratio', 'audio', 'duration', 'enable_safety_checker', 'end_image_url', 'prompt', 'resolution']);
  assert.equal(endOnly.input.end_image_url, endUrl);

  const bothFrames = buildHappyWanInput({ mode: 'image_to_video', prompt: 'Bridge frames.', resolution: '720p', duration: 10, startImageUrl: imgUrl, endImageUrl: endUrl });
  assert.deepEqual(Object.keys(bothFrames.input).sort(), ['aspect_ratio', 'audio', 'duration', 'enable_safety_checker', 'end_image_url', 'prompt', 'resolution', 'start_image_url']);

  // Reference to video at max capacities (50 / 10 / 10)
  const imgs50 = Array(50).fill(imgUrl);
  const vids10 = Array(10).fill(vidUrl);
  const auds10 = Array(10).fill(audUrl);
  const fullRef = buildHappyWanInput({
    mode: 'reference_to_video',
    prompt: 'Image 1 walks through Video 1 to Audio 1.',
    resolution: '1080p',
    aspectRatio: '21:9',
    duration: 15,
    imageUrls: imgs50,
    videoUrls: vids10,
    audioUrls: auds10,
  });
  assert.equal(fullRef.endpoint, 'alibaba/happy-wan/reference-to-video');
  assert.deepEqual(Object.keys(fullRef.input).sort(), [
    'aspect_ratio', 'audio', 'duration', 'enable_safety_checker', 'prompt',
    'reference_audio_urls', 'reference_image_urls', 'reference_video_urls', 'resolution',
  ]);
  assert.equal(fullRef.input.reference_image_urls.length, 50);
  assert.equal(fullRef.input.reference_video_urls.length, 10);
  assert.equal(fullRef.input.reference_audio_urls.length, 10);

  // Audio-only reference_to_video omits empty image/video arrays
  const audioOnlyRef = buildHappyWanInput({
    mode: 'reference_to_video', prompt: 'Cut to Audio 1.', resolution: '720p', duration: 5, audioUrls: [audUrl],
  });
  assert.deepEqual(Object.keys(audioOnlyRef.input).sort(), [
    'aspect_ratio', 'audio', 'duration', 'enable_safety_checker', 'prompt', 'reference_audio_urls', 'resolution',
  ]);

  // Edit with source only and with max extra references (50 / 9 / 10)
  const editBasic = buildHappyWanInput({
    mode: 'edit', prompt: 'Convert the scene to clay.', resolution: '1080p', videoUrl: vidUrl,
  });
  assert.equal(editBasic.endpoint, 'alibaba/happy-wan/edit-video');
  assert.deepEqual(Object.keys(editBasic.input).sort(), ['audio', 'enable_safety_checker', 'prompt', 'resolution', 'video_url']);

  const editFull = buildHappyWanInput({
    mode: 'edit', prompt: 'Restyle Video 1.', resolution: '720p', videoUrl: vidUrl,
    imageUrls: imgs50, videoUrls: Array(9).fill(vidUrl), audioUrls: auds10,
  });
  assert.deepEqual(Object.keys(editFull.input).sort(), [
    'audio', 'enable_safety_checker', 'prompt',
    'reference_audio_urls', 'reference_image_urls', 'reference_video_urls', 'resolution', 'video_url',
  ]);
  assert.equal(editFull.input.reference_video_urls.length, 9);

  // Extend with explicit duration and Auto
  const extendBasic = buildHappyWanInput({
    mode: 'extend', prompt: 'Extend Video 1: follow her indoors.', resolution: '1080p', videoUrl: vidUrl, duration: 10,
    videoUrls: Array(9).fill(vidUrl),
  });
  assert.equal(extendBasic.endpoint, 'alibaba/happy-wan/extend-video');
  assert.deepEqual(Object.keys(extendBasic.input).sort(), [
    'audio', 'duration', 'enable_safety_checker', 'prompt', 'reference_video_urls', 'resolution', 'video_url',
  ]);
  assert.equal(extendBasic.input.duration, 10);
  assert.equal(buildHappyWanInput({ mode: 'extend', prompt: 'Extend Video 1.', resolution: '720p', videoUrl: vidUrl, duration: -1 }).input.duration, null);
});

test('buildHappyWanInput enforces strict boundaries, URL rules, prompt lengths and cross-route rejections', () => {
  // Prompt boundaries: 0, 1, 20000 (incl. astral code points), 20001
  assert.equal(buildHappyWanInput({ mode: 'text_to_video', prompt: 'a', resolution: '720p', duration: 5 }).input.prompt, 'a');
  const maxPrompt = '\u{1F3AC}'.repeat(20000);
  assert.equal(buildHappyWanInput({ mode: 'text_to_video', prompt: maxPrompt, resolution: '720p', duration: 5 }).input.prompt, maxPrompt);

  const invalidBodies = [
    null,
    [],
    { mode: 'upscale', prompt: 'x', resolution: '720p' },
    { mode: 'text_to_video', prompt: '', resolution: '720p', duration: 5 },
    { mode: 'text_to_video', prompt: '   \n\t ', resolution: '720p', duration: 5 },
    { mode: 'text_to_video', prompt: `${maxPrompt}!`, resolution: '720p', duration: 5 },
    { mode: 'text_to_video', prompt: 'x', resolution: '4K', duration: 5 },
    { mode: 'text_to_video', prompt: 'x', resolution: '360p', duration: 5 },
    { mode: 'text_to_video', prompt: 'x', resolution: '720p', aspectRatio: '2:1', duration: 5 },
    ...[1, 46, 2.5, '5', 0, -2, Number.NaN].map(duration => ({ mode: 'text_to_video', prompt: 'x', resolution: '720p', duration })),
    { mode: 'text_to_video', prompt: 'x', resolution: '720p', duration: 5, audio: 'true' },
    { mode: 'text_to_video', prompt: 'x', resolution: '720p', duration: 5, enableSafetyChecker: 'false' },
    // Cross-route field/media rejections (including empty and non-array forbidden arrays)
    { mode: 'text_to_video', prompt: 'x', resolution: '720p', startImageUrl: imgUrl },
    { mode: 'text_to_video', prompt: 'x', resolution: '720p', endImageUrl: endUrl },
    { mode: 'text_to_video', prompt: 'x', resolution: '720p', videoUrl: vidUrl },
    { mode: 'text_to_video', prompt: 'x', resolution: '720p', imageUrls: [imgUrl] },
    { mode: 'text_to_video', prompt: 'x', resolution: '720p', videoUrls: [vidUrl] },
    { mode: 'text_to_video', prompt: 'x', resolution: '720p', audioUrls: [audUrl] },
    { mode: 'text_to_video', prompt: 'x', resolution: '1080p', imageUrls: [] },
    { mode: 'text_to_video', prompt: 'x', resolution: '1080p', videoUrls: [] },
    { mode: 'text_to_video', prompt: 'x', resolution: '1080p', audioUrls: [] },
    { mode: 'text_to_video', prompt: 'x', resolution: '1080p', imageUrls: 123 },
    { mode: 'text_to_video', prompt: 'x', resolution: '1080p', videoUrls: 'bad' },
    { mode: 'text_to_video', prompt: 'x', resolution: '1080p', audioUrls: {} },
    { mode: 'image_to_video', prompt: 'x', resolution: '720p' },
    { mode: 'image_to_video', prompt: 'x', resolution: '720p', startImageUrl: imgUrl, videoUrl: vidUrl },
    { mode: 'image_to_video', prompt: 'x', resolution: '720p', startImageUrl: imgUrl, imageUrls: [imgUrl] },
    { mode: 'image_to_video', prompt: 'x', resolution: '720p', startImageUrl: imgUrl, videoUrls: [vidUrl] },
    { mode: 'image_to_video', prompt: 'x', resolution: '720p', startImageUrl: imgUrl, audioUrls: [audUrl] },
    { mode: 'image_to_video', prompt: 'x', resolution: '720p', startImageUrl: imgUrl, imageUrls: [] },
    { mode: 'image_to_video', prompt: 'x', resolution: '720p', startImageUrl: imgUrl, videoUrls: [] },
    { mode: 'image_to_video', prompt: 'x', resolution: '720p', startImageUrl: imgUrl, audioUrls: [] },
    { mode: 'image_to_video', prompt: 'x', resolution: '720p', startImageUrl: imgUrl, imageUrls: 123 },
    { mode: 'image_to_video', prompt: 'x', resolution: '720p', startImageUrl: imgUrl, videoUrls: 'bad' },
    { mode: 'image_to_video', prompt: 'x', resolution: '720p', startImageUrl: imgUrl, audioUrls: {} },
    { mode: 'reference_to_video', prompt: 'x', resolution: '720p' },
    { mode: 'reference_to_video', prompt: 'x', resolution: '720p', imageUrls: [imgUrl], startImageUrl: imgUrl },
    { mode: 'reference_to_video', prompt: 'x', resolution: '720p', imageUrls: [imgUrl], endImageUrl: endUrl },
    { mode: 'reference_to_video', prompt: 'x', resolution: '720p', imageUrls: [imgUrl], videoUrl: vidUrl },
    { mode: 'reference_to_video', prompt: 'x', resolution: '720p', imageUrls: Array(51).fill(imgUrl) },
    { mode: 'reference_to_video', prompt: 'x', resolution: '720p', videoUrls: Array(11).fill(vidUrl) },
    { mode: 'reference_to_video', prompt: 'x', resolution: '720p', audioUrls: Array(11).fill(audUrl) },
    { mode: 'edit', prompt: 'x', resolution: '720p' },
    { mode: 'edit', prompt: 'x', resolution: '720p', videoUrl: vidUrl, aspectRatio: '16:9' },
    { mode: 'edit', prompt: 'x', resolution: '720p', videoUrl: vidUrl, duration: 5 },
    { mode: 'edit', prompt: 'x', resolution: '720p', videoUrl: vidUrl, duration: null },
    { mode: 'edit', prompt: 'x', resolution: '720p', videoUrl: vidUrl, startImageUrl: imgUrl },
    { mode: 'edit', prompt: 'x', resolution: '720p', videoUrl: vidUrl, endImageUrl: endUrl },
    { mode: 'edit', prompt: 'x', resolution: '720p', videoUrl: vidUrl, videoUrls: Array(10).fill(vidUrl) },
    { mode: 'extend', prompt: 'x', resolution: '720p' },
    { mode: 'extend', prompt: 'x', resolution: '720p', videoUrl: vidUrl, aspectRatio: '16:9' },
    { mode: 'extend', prompt: 'x', resolution: '720p', videoUrl: vidUrl, startImageUrl: imgUrl },
    { mode: 'extend', prompt: 'x', resolution: '720p', videoUrl: vidUrl, videoUrls: Array(10).fill(vidUrl) },
    { mode: 'extend', prompt: 'x', resolution: '720p', videoUrl: vidUrl, duration: 1 },
    { mode: 'extend', prompt: 'x', resolution: '720p', videoUrl: vidUrl, duration: 46 },
  ];

  for (const body of invalidBodies) {
    assert.throws(() => buildHappyWanInput(body), JSON.stringify(body));
  }

  // Non-https, credentialed, malformed and over-long URLs
  const badUrls = [
    'http://media.example.com/ref.png',
    'data:image/png;base64,AAAA',
    'https://user:pass@media.example.com/ref.png',
    'https://user@media.example.com/ref.png',
    'not-a-url',
    `https://media.example.com/${'a'.repeat(4000)}`,
  ];
  for (const bad of badUrls) {
    assert.throws(() => buildHappyWanInput({ mode: 'image_to_video', prompt: 'x', resolution: '720p', startImageUrl: bad }), /HTTPS URL/, bad);
    assert.throws(() => buildHappyWanInput({ mode: 'edit', prompt: 'x', resolution: '720p', videoUrl: bad }), /HTTPS URL/, bad);
  }
});

test('buildHappyWanInput routes Prime tier to Prime endpoints with identical payload, no tier key, and rejects invalid tiers', () => {
  const cases = [
    { mode: 'text_to_video', prompt: 'Fox on snow.', resolution: '1080p', aspectRatio: '16:9', duration: 5, audio: true, enableSafetyChecker: true },
    { mode: 'image_to_video', prompt: 'Bridge frames.', resolution: '720p', aspectRatio: 'adaptive', duration: 8, startImageUrl: imgUrl, endImageUrl: endUrl, audio: false, enableSafetyChecker: false },
    { mode: 'reference_to_video', prompt: 'Image 1 in Video 1 with Audio 1.', resolution: '1080p', aspectRatio: '9:16', duration: -1, imageUrls: [imgUrl], videoUrls: [vidUrl], audioUrls: [audUrl] },
    { mode: 'edit', prompt: 'Edit Video 1.', resolution: '720p', videoUrl: vidUrl, imageUrls: [imgUrl], videoUrls: [vidUrl], audioUrls: [audUrl] },
    { mode: 'extend', prompt: 'Extend Video 1.', resolution: '480p', duration: 6, videoUrl: vidUrl, imageUrls: [imgUrl], videoUrls: [vidUrl], audioUrls: [audUrl] },
  ];
  for (const body of cases) {
    const standard = buildHappyWanInput(body);
    const explicitStandard = buildHappyWanInput({ ...body, tier: 'standard' });
    const prime = buildHappyWanInput({ ...body, tier: 'prime' });
    assert.equal(standard.tier, 'standard');
    assert.equal(standard.endpoint, HAPPY_WAN_ENDPOINTS[body.mode]);
    assert.deepEqual(explicitStandard, standard);
    assert.equal(prime.tier, 'prime');
    assert.equal(prime.mode, body.mode);
    assert.equal(prime.endpoint, HAPPY_WAN_PRIME_ENDPOINTS[body.mode]);
    assert.deepEqual(prime.input, standard.input);
    assert.equal(Object.hasOwn(prime.input, 'tier'), false);
    assert.equal(Object.hasOwn(standard.input, 'tier'), false);
  }
  for (const badTier of [null, 'Prime', 1, '', 'ultra', true, {}]) {
    assert.throws(
      () => buildHappyWanInput({ mode: 'text_to_video', tier: badTier, prompt: 'x', resolution: '720p', duration: 5 }),
      /Choose Standard or Prime for Happy Wan\./,
      String(badTier),
    );
  }
});

test('getHappyWanConfigError validates every browser-side constraint', () => {
  assert.equal(getHappyWanConfigError(baseConfig), null);
  assert.equal(getHappyWanConfigError({ ...baseConfig, videoDuration: -1 }), null);
  assert.equal(getHappyWanConfigError({ ...baseConfig, videoDuration: 2 }), null);
  assert.equal(getHappyWanConfigError({ ...baseConfig, videoDuration: 45 }), null);

  // Action, quality, ratio, duration
  assert.match(getHappyWanConfigError({ ...baseConfig, videoOperation: 'upscale' }), /Generate, Edit, and Extend/);
  assert.equal(getHappyWanConfigError({ ...baseConfig, happyWanOptions: { enableSafetyChecker: true, tier: 'prime' } }), null);
  assert.equal(getHappyWanConfigError({ ...baseConfig, happyWanOptions: { enableSafetyChecker: true } }), null);
  for (const badTier of [null, 'Prime', 1, '', 'pro']) {
    assert.equal(
      getHappyWanConfigError({ ...baseConfig, happyWanOptions: { enableSafetyChecker: true, tier: badTier } }),
      'Choose Standard or Prime for Happy Wan.',
      String(badTier),
    );
  }
  assert.match(getHappyWanConfigError({ ...baseConfig, videoQuality: '4K' }), /480p, 720p, 1080p/);
  assert.match(getHappyWanConfigError({ ...baseConfig, videoAspectRatio: '2:1' }), /adaptive/);
  assert.match(getHappyWanConfigError({ ...baseConfig, videoDuration: 1 }), /2–45 seconds/);
  assert.match(getHappyWanConfigError({ ...baseConfig, videoDuration: 46 }), /2–45 seconds/);
  assert.match(getHappyWanConfigError({ ...baseConfig, videoDuration: 5.5 }), /2–45 seconds/);

  // Image to video: start-only, end-only, both ok; invalid mixes rejected
  assert.equal(getHappyWanConfigError({ ...baseConfig, referenceImages: [img('s', { isFirstFrame: true })] }), null);
  assert.equal(getHappyWanConfigError({ ...baseConfig, referenceImages: [img('e', { isLastFrame: true })] }), null);
  assert.equal(getHappyWanConfigError({ ...baseConfig, referenceImages: [img('s', { isFirstFrame: true }), img('e', { isLastFrame: true })] }), null);
  assert.match(getHappyWanConfigError({ ...baseConfig, referenceImages: [img('s', { isFirstFrame: true }), img('plain')] }), /every image must be the start or end frame/);
  assert.match(getHappyWanConfigError({ ...baseConfig, referenceImages: [img('both', { isFirstFrame: true, isLastFrame: true })] }), /both the start and end frame/);
  assert.match(getHappyWanConfigError({ ...baseConfig, referenceImages: [img('s1', { isFirstFrame: true }), img('s2', { isFirstFrame: true })] }), /at most one start frame/);
  assert.match(getHappyWanConfigError({ ...baseConfig, referenceImages: [img('e1', { isLastFrame: true }), img('e2', { isLastFrame: true })] }), /at most one end frame/);
  assert.match(getHappyWanConfigError({ ...baseConfig, referenceImages: [img('s', { isFirstFrame: true })], referenceVideos: [vid('v1')] }), /Remove the videos and audio/);
  assert.match(getHappyWanConfigError({ ...baseConfig, referenceImages: [img('s', { isFirstFrame: true })], referenceAudios: [aud('a1')] }), /Remove the videos and audio/);

  // Reference to video counts
  assert.equal(getHappyWanConfigError({
    ...baseConfig,
    referenceImages: Array.from({ length: 50 }, (_, i) => img(`i${i}`)),
    referenceVideos: Array.from({ length: 10 }, (_, i) => vid(`v${i}`, { duration: 4 })),
    referenceAudios: Array.from({ length: 10 }, (_, i) => aud(`a${i}`, { duration: 4 })),
  }), null);
  assert.match(getHappyWanConfigError({ ...baseConfig, referenceImages: Array.from({ length: 51 }, (_, i) => img(`i${i}`)) }), /50 reference images/);
  assert.match(getHappyWanConfigError({ ...baseConfig, referenceVideos: Array.from({ length: 11 }, (_, i) => vid(`v${i}`, { duration: 2 })) }), /10 reference videos/);
  assert.match(getHappyWanConfigError({ ...baseConfig, referenceAudios: Array.from({ length: 11 }, (_, i) => aud(`a${i}`, { duration: 2 })) }), /10 reference audio/);

  // Edit & extend rules
  assert.match(getHappyWanConfigError({ ...baseConfig, videoOperation: 'edit' }), /source video/);
  assert.match(getHappyWanConfigError({ ...baseConfig, videoOperation: 'extend' }), /source video/);
  assert.equal(getHappyWanConfigError({ ...baseConfig, videoOperation: 'edit', videoDuration: -1, referenceVideos: [vid('src', { duration: 10 })] }), null);
  assert.match(getHappyWanConfigError({ ...baseConfig, videoOperation: 'extend', videoDuration: 1, referenceVideos: [vid('src', { duration: 10 })] }), /Extend adds 2–45 seconds, or Auto\./);
  assert.equal(getHappyWanConfigError({ ...baseConfig, videoOperation: 'extend', videoDuration: -1, referenceVideos: [vid('src', { duration: 10 })] }), null);
  assert.match(getHappyWanConfigError({
    ...baseConfig,
    videoOperation: 'edit',
    referenceVideos: Array.from({ length: 11 }, (_, i) => vid(`v${i}`, { duration: 2 })),
  }), /up to 9 extra reference videos/);
  assert.match(getHappyWanConfigError({
    ...baseConfig,
    videoOperation: 'edit',
    referenceVideos: [vid('src', { duration: 10 })],
    referenceImages: [img('s', { isFirstFrame: true })],
  }), /does not use frame roles/);

  // Clip durations, totals (including source in edit/extend), file sizes and MIME checks
  assert.match(getHappyWanConfigError({ ...baseConfig, referenceVideos: [vid('v1', { duration: 1.5 })] }), /2–45 seconds/);
  assert.match(getHappyWanConfigError({ ...baseConfig, referenceVideos: [vid('v1', { duration: 46 })] }), /2–45 seconds/);
  assert.match(getHappyWanConfigError({ ...baseConfig, referenceVideos: [vid('v1', { duration: 25 }), vid('v2', { duration: 21 })] }), /total at most 45 seconds/);
  assert.match(getHappyWanConfigError({ ...baseConfig, videoOperation: 'extend', referenceVideos: [vid('src', { duration: 30 }), vid('extra', { duration: 16 })] }), /total at most 45 seconds/);
  assert.match(getHappyWanConfigError({ ...baseConfig, referenceAudios: [aud('a1', { duration: 1 })] }), /2–45 seconds/);
  assert.match(getHappyWanConfigError({ ...baseConfig, referenceAudios: [aud('a1', { duration: 25 }), aud('a2', { duration: 21 })] }), /total at most 45 seconds/);
  assert.match(getHappyWanConfigError({ ...baseConfig, referenceVideos: [vid('v1', { size: 100 * 1024 * 1024 + 1 })] }), /100 MB/);
  assert.match(getHappyWanConfigError({ ...baseConfig, referenceAudios: [aud('a1', { size: 15 * 1024 * 1024 + 1 })] }), /15 MB/);
  assert.match(getHappyWanConfigError({ ...baseConfig, referenceVideos: [vid('v1', { mimeType: 'video/webm' })] }), /MP4 or MOV/);
  assert.match(getHappyWanConfigError({ ...baseConfig, referenceAudios: [aud('a1', { mimeType: 'audio/ogg' })] }), /WAV or MP3/);

  // Prompt checks
  assert.match(getHappyWanConfigError({ ...baseConfig, prompt: '   ' }), /Enter a prompt/);
  assert.match(getHappyWanConfigError({ ...baseConfig, prompt: 'x'.repeat(20001) }), /20,000/);
  assert.equal(getHappyWanConfigError({ ...baseConfig, prompt: '\u{20000}'.repeat(20000) }), null);
});

test('estimateHappyWanCost reproduces fal published examples and returns null when lengths are unknown', () => {
  const close = (actual, expected) => {
    assert.ok(actual, `expected cost ${expected}, got null`);
    assert.equal(actual.source, 'published_estimate');
    assert.ok(Math.abs(actual.usd - expected) < 1e-9, `expected ${expected}, got ${actual.usd}`);
  };

  // Published text-to-video 5s examples: $0.25 / $0.50 / $1.00
  close(estimateHappyWanCost({ ...baseConfig, videoQuality: '480p', videoDuration: 5 }), 0.25);
  close(estimateHappyWanCost({ ...baseConfig, videoQuality: '720p', videoDuration: 5 }), 0.50);
  close(estimateHappyWanCost({ ...baseConfig, videoQuality: '1080p', videoDuration: 5 }), 1.00);

  // Image-to-video frames are free
  close(estimateHappyWanCost({
    ...baseConfig, videoQuality: '720p', videoDuration: 5,
    referenceImages: [img('s', { isFirstFrame: true }), img('e', { isLastFrame: true })],
  }), 0.50);

  // Reference-to-video: 5s out + 5s ref video at 720p = $1.00 (images and audio free)
  close(estimateHappyWanCost({
    ...baseConfig, videoQuality: '720p', videoDuration: 5,
    referenceImages: [img('i1')], referenceVideos: [vid('v1', { duration: 5 })], referenceAudios: [aud('a1', { duration: 10 })],
  }), 1.00);

  // Edit: 10s source at 1080p = $4.00 (10s output + 10s source)
  close(estimateHappyWanCost({
    ...baseConfig, videoOperation: 'edit', videoQuality: '1080p', videoDuration: -1,
    referenceVideos: [vid('src', { duration: 10 })],
  }), 4.00);

  // Edit with extra ref video: 10s source + 10s output + 5s extra = 25s * $0.10 = $2.50
  close(estimateHappyWanCost({
    ...baseConfig, videoOperation: 'edit', videoQuality: '720p', videoDuration: -1,
    referenceVideos: [vid('src', { duration: 10 }), vid('extra', { duration: 5 })],
  }), 2.50);

  // Extend: 10s source + 5s added at 1080p = $3.00
  close(estimateHappyWanCost({
    ...baseConfig, videoOperation: 'extend', videoQuality: '1080p', videoDuration: 5,
    referenceVideos: [vid('src', { duration: 10 })],
  }), 3.00);


  // Prime published examples: 5s text/image = $0.34 / $0.70 / $1.40 (exact after 4-decimal rounding)
  const exact = (actual, expected) => {
    assert.ok(actual, `expected cost ${expected}, got null`);
    assert.equal(actual.source, 'published_estimate');
    assert.equal(actual.usd, expected);
  };
  const primeOptions = { ...DEFAULT_HAPPY_WAN_OPTIONS, tier: 'prime' };
  exact(estimateHappyWanCost({ ...baseConfig, happyWanOptions: primeOptions, videoQuality: '480p', videoDuration: 5 }), 0.34);
  exact(estimateHappyWanCost({ ...baseConfig, happyWanOptions: primeOptions, videoQuality: '720p', videoDuration: 5 }), 0.70);
  exact(estimateHappyWanCost({ ...baseConfig, happyWanOptions: primeOptions, videoQuality: '1080p', videoDuration: 5 }), 1.40);
  exact(estimateHappyWanCost({
    ...baseConfig, happyWanOptions: primeOptions, videoQuality: '720p', videoDuration: 5,
    referenceImages: [img('s', { isFirstFrame: true }), img('e', { isLastFrame: true })],
  }), 0.70);

  // Prime reference: 5s out + 5s reference video at 720p = 5*0.14 + 5*0.084 = $1.12
  exact(estimateHappyWanCost({
    ...baseConfig, happyWanOptions: primeOptions, videoQuality: '720p', videoDuration: 5,
    referenceImages: [img('i1')], referenceVideos: [vid('v1', { duration: 5 })], referenceAudios: [aud('a1', { duration: 10 })],
  }), 1.12);

  // Prime edit: 10s source at 1080p = 10*0.28 + 10*0.168 = $4.48
  exact(estimateHappyWanCost({
    ...baseConfig, happyWanOptions: primeOptions, videoOperation: 'edit', videoQuality: '1080p', videoDuration: -1,
    referenceVideos: [vid('src', { duration: 10 })],
  }), 4.48);

  // Prime extend: 10s source + 5s added at 1080p = 5*0.28 + 10*0.168 = $3.08
  exact(estimateHappyWanCost({
    ...baseConfig, happyWanOptions: primeOptions, videoOperation: 'extend', videoQuality: '1080p', videoDuration: 5,
    referenceVideos: [vid('src', { duration: 10 })],
  }), 3.08);

  // Standard published examples remain exact as well
  exact(estimateHappyWanCost({ ...baseConfig, videoQuality: '480p', videoDuration: 5 }), 0.25);
  exact(estimateHappyWanCost({ ...baseConfig, videoQuality: '720p', videoDuration: 5 }), 0.50);
  exact(estimateHappyWanCost({ ...baseConfig, videoQuality: '1080p', videoDuration: 5 }), 1.00);
  exact(estimateHappyWanCost({
    ...baseConfig, videoOperation: 'edit', videoQuality: '1080p', videoDuration: -1,
    referenceVideos: [vid('src', { duration: 10 })],
  }), 4.00);
  exact(estimateHappyWanCost({
    ...baseConfig, videoOperation: 'extend', videoQuality: '1080p', videoDuration: 5,
    referenceVideos: [vid('src', { duration: 10 })],
  }), 3.00);
  assert.equal(estimateHappyWanCost({ ...baseConfig, happyWanOptions: primeOptions, videoDuration: -1 }), null);
  assert.equal(estimateHappyWanCost({ ...baseConfig, happyWanOptions: primeOptions, videoOperation: 'edit', referenceVideos: [vid('src', { duration: undefined })] }), null);
  assert.equal(estimateHappyWanCost({ ...baseConfig, happyWanOptions: primeOptions, videoOperation: 'extend', videoDuration: -1, referenceVideos: [vid('src', { duration: 10 })] }), null);
  assert.equal(estimateHappyWanCost({ ...baseConfig, happyWanOptions: primeOptions, videoQuality: '4K' }), null);
  // Unknown lengths or invalid quality -> null
  assert.equal(estimateHappyWanCost({ ...baseConfig, videoDuration: -1 }), null);
  assert.equal(estimateHappyWanCost({ ...baseConfig, videoOperation: 'extend', videoDuration: -1, referenceVideos: [vid('src', { duration: 10 })] }), null);
  assert.equal(estimateHappyWanCost({ ...baseConfig, videoOperation: 'edit', referenceVideos: [vid('src', { duration: undefined })] }), null);
  assert.equal(estimateHappyWanCost({ ...baseConfig, videoOperation: 'edit', referenceVideos: [] }), null);
  assert.equal(estimateHappyWanCost({ ...baseConfig, referenceVideos: [vid('v1', { duration: undefined })] }), null);
  assert.equal(estimateHappyWanCost({ ...baseConfig, videoQuality: '4K' }), null);
  // Out-of-range or non-integer output durations -> null
  for (const videoDuration of [0, 1, 46, 100, 5.5, Number.NaN]) {
    assert.equal(estimateHappyWanCost({ ...baseConfig, videoDuration }), null, `text_to_video duration ${videoDuration}`);
    assert.equal(estimateHappyWanCost({ ...baseConfig, videoDuration, referenceImages: [img('s', { isFirstFrame: true })] }), null, `image_to_video duration ${videoDuration}`);
    assert.equal(estimateHappyWanCost({ ...baseConfig, videoDuration, referenceImages: [img('r')] }), null, `reference_to_video duration ${videoDuration}`);
    assert.equal(estimateHappyWanCost({ ...baseConfig, videoOperation: 'extend', videoDuration, referenceVideos: [vid('src', { duration: 10 })] }), null, `extend duration ${videoDuration}`);
  }
});

test('normalizeHappyWanPrompt rewrites editor tags per mode and preserves quoted dialogue', () => {
  const person1 = img('p1', { personId: 1 });
  const person1b = img('p1b', { personId: 1 });
  const person2 = img('p2', { personId: 2 });
  const person3 = img('p3', { personId: 3 });

  // Reference to video: Image N, Video N, Audio N + person groups + stable @REFERENCE tags + quoted literal
  assert.equal(
    normalizeHappyWanPrompt(
      '@MAIN_PERSON walks with @SECOND_PERSON and @PERSON_3 into @VIDEO_1 wearing @REF_IMAGE_4 using @AUDIO_1 and @REFERENCE[p2]. She says "@REF_IMAGE_1 @AUDIO_1".',
      'reference_to_video',
      [person1, person1b, person2, person3],
      [vid('v1')],
      [aud('a1')],
    ),
    'the person shown in Image 1 and Image 2 walks with the person shown in Image 3 and the person shown in Image 4 into Video 1 wearing Image 4 using Audio 1 and Image 3. She says "@REF_IMAGE_1 @AUDIO_1".',
  );

  // Person fallback when no image is assigned
  assert.equal(
    normalizeHappyWanPrompt('@ME greets @PERSON_4', 'reference_to_video', []),
    'the main person greets person 4',
  );

  // Edit and extend: source is Video 1, extra is Video 2
  assert.equal(
    normalizeHappyWanPrompt('Edit @VIDEO: add jacket from @REF_IMAGE_1, copy motion from @VIDEO_2, voice @AUDIO.', 'edit', [img('i1')], [vid('v1'), vid('v2')], [aud('a1')]),
    'Edit Video 1: add jacket from Image 1, copy motion from Video 2, voice Audio 1.',
  );
  assert.equal(
    normalizeHappyWanPrompt('Extend @VIDEO_1 using @REF_IMAGE_1 and @AUDIO_2.', 'extend', [img('i1')], [vid('v1')], [aud('a1'), aud('a2')]),
    'Extend Video 1 using Image 1 and Audio 2.',
  );

  // Image to video: frames become the first frame / the last frame
  const start = img('start', { isFirstFrame: true });
  const end = img('end', { isLastFrame: true });
  assert.equal(
    normalizeHappyWanPrompt('Move from @FIRST_FRAME (@REF_IMAGE_1) to @LAST_FRAME (@REF_IMAGE_2).', 'image_to_video', [start, end]),
    'Move from the first frame (the first frame) to the last frame (the last frame).',
  );

  // Text to video fallback
  assert.equal(
    normalizeHappyWanPrompt('@ME walks toward @VIDEO.', 'text_to_video', []),
    'the main person walks toward the video.',
  );

  // Missing/malformed stable image tokens and Unicode possessives around tags
  assert.equal(
    normalizeHappyWanPrompt("Barış'ın @REFERENCE[missing] and @MISSING_IMAGE_2 with @REFERENCE[%E0%A4%A] and '@REF_IMAGE_1'.", 'reference_to_video', [img('i1')]),
    "Barış'ın the image and the image with @REFERENCE[%E0%A4%A] and '@REF_IMAGE_1'.",
  );
});

test('buildHappyWanPromptGuide and HAPPY_WAN_PROMPT_EXAMPLES reflect mode, duration, ratio, references and audio', () => {
  const t2v = buildHappyWanPromptGuide('text_to_video', { duration: 15, aspectRatio: '21:9', audioEnabled: true });
  assert.match(t2v, /15 seconds/);
  assert.match(t2v, /21:9/);
  assert.match(t2v, /Sound:/);
  assert.match(t2v, /NAME \(delivery\):/);

  const shortMuted = buildHappyWanPromptGuide('text_to_video', { duration: 5, aspectRatio: 'adaptive', audioEnabled: false });
  assert.match(shortMuted, /single continuous shot/i);
  assert.match(shortMuted, /adaptive/i);
  assert.match(shortMuted, /AUDIO: Off/);
  assert.doesNotMatch(shortMuted, /Include a concise "Sound:" line/);

  const autoT2v = buildHappyWanPromptGuide('text_to_video', { duration: -1, aspectRatio: '16:9', audioEnabled: true });
  assert.match(autoT2v, /Auto/);
  assert.match(autoT2v, /numbered shots/i);

  const i2vBoth = buildHappyWanPromptGuide('image_to_video', { duration: 10, aspectRatio: 'adaptive', hasStartFrame: true, hasEndFrame: true });
  assert.match(i2vBoth, /Both a first frame and a last frame/);

  const i2vEnd = buildHappyWanPromptGuide('image_to_video', { duration: 8, aspectRatio: 'adaptive', hasStartFrame: false, hasEndFrame: true });
  assert.match(i2vEnd, /Only a last frame/);

  const r2v = buildHappyWanPromptGuide('reference_to_video', { duration: 12, aspectRatio: '16:9', images: 3, videos: 2, audios: 1 });
  assert.match(r2v, /Image 1–Image 3/);
  assert.match(r2v, /Video 1–Video 2/);
  assert.match(r2v, /Audio 1/);
  assert.match(r2v, /3 image\(s\), 2 video\(s\), 1 audio clip\(s\)/);

  const editGuide = buildHappyWanPromptGuide('edit', { duration: -1, images: 2, videos: 3, audios: 1 });
  assert.match(editGuide, /Video 1 \(source video\)/);
  assert.match(editGuide, /Video 2–Video 3/);
  assert.match(editGuide, /Do not state a target length or aspect ratio/);

  const extendGuide = buildHappyWanPromptGuide('extend', { duration: 10, videos: 1, audioEnabled: true });
  assert.match(extendGuide, /Extend Video 1:/);
  assert.match(extendGuide, /10 seconds/);
  assert.match(extendGuide, /only the new segment/i);

  // Examples cover all five modes and each is <= 1200 chars
  const modes = new Set();
  for (const example of HAPPY_WAN_PROMPT_EXAMPLES) {
    modes.add(example.mode);
    assert.ok(example.title.trim().length > 0);
    assert.ok(example.prompt.trim().length > 0);
    assert.ok(example.prompt.length <= 1200, `${example.title} exceeded 1200 chars (${example.prompt.length})`);
  }
  assert.deepEqual([...modes].sort(), ['edit', 'extend', 'image_to_video', 'reference_to_video', 'text_to_video']);
  assert.ok(HAPPY_WAN_PROMPT_EXAMPLES.length >= 6 && HAPPY_WAN_PROMPT_EXAMPLES.length <= 8);
});
