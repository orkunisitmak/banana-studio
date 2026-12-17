import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const bundle = await build({
  stdin: { contents: `
    export * from './src/lib/video/museVideo2.ts';
    export { videoDraftError } from './src/lib/video/videoDraftValidation.ts';
    export { getReferenceImageLimit } from './src/lib/images/imageReferences.ts';
    export { getStableImageTag } from './src/lib/references/referenceTokens.ts';
  `, resolveDir: fileURLToPath(new URL('..', import.meta.url)), loader: 'ts' },
  bundle: true, write: false, platform: 'node', format: 'esm',
});
const {
  buildMuseVideo2Input, estimateMuseVideo2Cost, getMuseVideo2AspectRatios, getMuseVideo2ConfigError,
  getMuseVideo2DurationError, getMuseVideo2Limits, getMuseVideo2PromptLimit, normalizeMuseVideo2Prompt,
  getReferenceImageLimit, getStableImageTag, videoDraftError,
} = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);

const request = { videoModel: 'muse-video-2', prompt: 'A bell rings at dusk.', generationId: 'draft-7' };
const images = ['https://cdn.example.com/z.png?version=2', 'https://cdn.example.com/a.png'];
const videos = ['https://cdn.example.com/two.mp4', 'https://cdn.example.com/one.mov'];
const audios = ['https://cdn.example.com/voice.wav', 'https://cdn.example.com/music.mp3'];
const fixed = ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9'];
const cases = [
  { mode: 'text_to_video', path: 'text-to-video', limits: [0, 0, 0], required: {}, wire: { aspect_ratio: '16:9' } },
  { mode: 'image_to_video', path: 'image-to-video', limits: [1, 0, 0], required: { imageUrls: [images[0]] }, wire: { image_url: images[0] } },
  { mode: 'reference_to_video', path: 'reference-to-video', limits: [20, 0, 5], required: {}, wire: { aspect_ratio: '16:9' } },
  { mode: 'video_to_video', path: 'video-to-video', limits: [20, 5, 5], required: { videoUrls: videos, videoDurations: [5.5, 24.5] }, wire: { video_urls: videos } },
  { mode: 'continue_video', path: 'continue-video', limits: [20, 1, 5], required: { videoUrls: [videos[1]], videoDurations: [65] }, wire: { video_url: videos[1] } },
];

function draft(body) {
  return {
    mode: 'video', videoModel: body.videoModel, videoProvider: 'fal', videoOperation: 'generate',
    museVideo2Mode: body.mode, prompt: body.prompt, videoDuration: body.duration,
    videoQuality: body.resolution, videoAspectRatio: body.aspectRatio,
    referenceImages: (body.imageUrls || []).map((data, i) => ({ id: `i${i}`, data, mimeType: 'image/png' })),
    referenceVideos: (body.videoUrls || []).map((url, i) => ({ id: `v${i}`, url, duration: body.videoDurations?.[i], mimeType: 'video/mp4' })),
    referenceAudios: (body.audioUrls || []).map((url, i) => ({ id: `a${i}`, url, duration: 90, mimeType: 'audio/wav' })),
  };
}

function rejectBoth(body, reason) {
  assert.match(getMuseVideo2ConfigError(draft(body)), reason);
  assert.throws(() => buildMuseVideo2Input(body), reason);
}

for (const { mode, path, limits, required, wire } of cases) {
  const body = { ...request, mode, ...required };
  test(`Muse Video 2 ${mode}: exact route, fields, defaults, output lengths and aspect ratios`, () => {
    const [imageCount, videoCount, audioCount] = limits;
    assert.deepEqual(getMuseVideo2Limits(mode), { images: imageCount, videos: videoCount, audios: audioCount });
    assert.equal(getReferenceImageLimit(draft(body)), imageCount);
    assert.equal(videoDraftError(draft(body)), null);
    assert.deepEqual(buildMuseVideo2Input(body), {
      mode, endpoint: `meta/muse-video-2/${path}`,
      input: { prompt: request.prompt, duration: 5, resolution: '720p', ...wire },
    });
    const canMatch = !wire.aspect_ratio;
    assert.deepEqual(getMuseVideo2AspectRatios(mode), canMatch ? ['adaptive', ...fixed] : fixed);
    for (const aspectRatio of fixed) {
      for (const duration of [4, 30]) {
        const explicit = { ...body, aspectRatio, duration, resolution: '720p' };
        assert.equal(videoDraftError(draft(explicit)), null);
        assert.deepEqual(buildMuseVideo2Input(explicit).input, {
          prompt: request.prompt, duration, resolution: '720p', ...wire, aspect_ratio: aspectRatio,
        });
      }
    }
    for (const aspectRatio of ['adaptive', null, '']) {
      const auto = { ...body, aspectRatio };
      if (canMatch) {
        assert.equal(videoDraftError(draft(auto)), null);
        assert.equal('aspect_ratio' in buildMuseVideo2Input(auto).input, false);
      } else rejectBoth(auto, /aspect ratio/i);
    }
    for (const aspectRatio of ['auto', '2:1', '4:5', false, []]) rejectBoth({ ...body, aspectRatio }, /aspect ratio/i);
    for (const duration of [null, -1, 0, 3, 4.5, 31, '5', NaN, Infinity]) rejectBoth({ ...body, duration }, /duration/i);
    for (const resolution of [null, '', '480p', '1080p', '4K', 720]) rejectBoth({ ...body, resolution }, /720p/);
  });

  test(`Muse Video 2 ${mode}: nonblank prompt and exact Unicode code point limit`, () => {
    const max = mode === 'image_to_video' ? 9964 : 10000;
    assert.equal(getMuseVideo2PromptLimit(mode), max);
    const prompt = '\u{1d11e}'.repeat(max);
    assert.equal(getMuseVideo2ConfigError(draft({ ...body, prompt })), null);
    assert.equal(buildMuseVideo2Input({ ...body, prompt }).input.prompt, prompt);
    for (const invalid of ['', '\t \n', undefined, false, null, prompt + 'ş']) rejectBoth({ ...body, prompt: invalid }, /prompt/i);
  });
}

test('Muse defaults to Text to Video; action, model, provider, operation and other-model settings cannot leak through', () => {
  assert.equal(buildMuseVideo2Input(request).mode, 'text_to_video');
  assert.equal(getReferenceImageLimit(draft(request)), 0);
  for (const mode of [null, '', 'text_only', 'extend', 'edit', '__proto__', 'constructor', ['text_to_video']]) {
    rejectBoth({ ...request, mode }, /action/i);
  }
  for (const bad of [null, [], {}, { ...request, videoModel: 'minimax-h3' }, { ...request, audio: false },
    { ...request, generateAudio: false }, { ...request, seed: 1 }, { ...request, videoUrl: videos[0] }]) {
    assert.throws(() => buildMuseVideo2Input(bad), /Muse Video 2/);
  }
  for (const videoOperation of ['extend', 'edit', 'upscale', 'reference_edit']) {
    assert.match(videoDraftError({ ...draft(request), videoOperation }), /action/i);
  }
  assert.match(videoDraftError({ ...draft(request), videoProvider: 'evolink' }), /fal/i);
});

test('Text, image and reference modes reject incompatible attachments and stale frame roles', () => {
  for (const extra of [{ imageUrls: images }, { videoUrls: videos }, { audioUrls: audios }]) {
    rejectBoth({ ...request, ...extra }, /media/i);
  }
  const image = { ...request, mode: 'image_to_video', imageUrls: [images[0]] };
  for (const extra of [{ imageUrls: [] }, { imageUrls: images }, { audioUrls: audios }, { videoUrls: videos }]) {
    rejectBoth({ ...image, ...extra }, /first frame/i);
  }
  const tagged = draft(image);
  tagged.referenceImages[0].isFirstFrame = true;
  assert.equal(videoDraftError(tagged), null);
  assert.match(videoDraftError({ ...tagged, museVideo2Mode: 'reference_to_video' }), /frame/i);
  tagged.referenceImages[0].isLastFrame = true;
  assert.match(videoDraftError(tagged), /frame/i);
  rejectBoth({ ...request, mode: 'reference_to_video', videoUrls: videos }, /videos/i);
});

test('Image, audio and video lists retain their own order and capacity at the limits, including long audio', () => {
  const imageUrls = Object.freeze(Array.from({ length: 20 }, (_, i) => `https://cdn.example.com/${20 - i}.png`));
  const audioUrls = Object.freeze(Array.from({ length: 5 }, (_, i) => `https://cdn.example.com/${5 - i}.wav`));
  const videoUrls = Object.freeze(Array.from({ length: 5 }, (_, i) => `https://cdn.example.com/${5 - i}.mp4`));
  for (const { mode, required, wire } of cases.filter(item => item.limits[0] === 20)) {
    const multi = mode === 'video_to_video';
    const prompt = `Use @Image20 and @Audio5${multi ? ' with @Video5' : ''}.`;
    const body = { ...request, mode, ...required, prompt, imageUrls, audioUrls,
      ...(multi ? { videoUrls, videoDurations: [4, 5, 6, 7, 8] } : {}) };
    assert.equal(videoDraftError(draft(body)), null);
    assert.deepEqual(buildMuseVideo2Input(body).input, {
      prompt, resolution: '720p', duration: 5, ...wire, ...(multi ? { video_urls: videoUrls } : {}),
      reference_image_urls: imageUrls, reference_audio_urls: audioUrls,
    });
    rejectBoth({ ...body, imageUrls: [...imageUrls, images[0]] }, /20 reference images/i);
    rejectBoth({ ...body, audioUrls: [...audioUrls, audios[0]] }, /5 reference audio/i);
  }
  const reference = { ...request, mode: 'reference_to_video' };
  assert.deepEqual(buildMuseVideo2Input({ ...reference, audioUrls }).input.reference_audio_urls, audioUrls);
  assert.deepEqual(buildMuseVideo2Input({ ...reference, imageUrls }).input.reference_image_urls, imageUrls);
});

test('Source counts and durations: measured on the client, mandatory and one-to-one at admission', () => {
  for (const mode of ['video_to_video', 'continue_video']) {
    const body = { ...request, mode, videoUrls: [videos[0]] };
    rejectBoth({ ...body, videoUrls: [] }, /source video/i);
    const excessive = mode === 'video_to_video' ? 6 : 2;
    rejectBoth({ ...body, videoUrls: Array(excessive).fill(videos[0]), videoDurations: Array(excessive).fill(4) }, /source video/i);
    assert.equal(videoDraftError(draft(body)), null);
    assert.equal(estimateMuseVideo2Cost(draft(body)), null);
    for (const videoDurations of [undefined, null, [], 5, [4, 4], [undefined]]) {
      assert.throws(() => buildMuseVideo2Input({ ...body, videoDurations }), /duration/i);
    }
    for (const seconds of [null, NaN, Infinity, -1, 0, 3.999, '4']) {
      const invalid = { ...body, videoDurations: [seconds] };
      rejectBoth(invalid, /at least 4 seconds/i);
      assert.equal(estimateMuseVideo2Cost(draft(invalid)), null);
    }
    assert.equal(buildMuseVideo2Input({ ...body, videoDurations: [4] }).input.duration, 5);
  }
  const multi = { ...request, mode: 'video_to_video', videoUrls: videos, videoDurations: [26.001, 4] };
  rejectBoth(multi, /30 seconds/);
  assert.equal(estimateMuseVideo2Cost(draft(multi)), null);
  assert.match(getMuseVideo2DurationError('video_to_video', [undefined, 3.999]), /4 seconds/);
  assert.equal(getMuseVideo2DurationError('video_to_video', [undefined, 4]), null);
  assert.equal(getMuseVideo2DurationError('continue_video', [90]), null);
  const tagged = draft({ ...multi, videoDurations: [4, 4] });
  tagged.referenceVideos[0].isContinuation = true;
  assert.match(videoDraftError(tagged), /continuation/i);
  assert.throws(() => buildMuseVideo2Input({ ...request, videoDurations: [5] }), /duration/i);
});

test('Only public HTTPS media URLs can reach fal, including when one bad entry follows a valid one', () => {
  const body = { ...request, mode: 'video_to_video', videoUrls: videos, videoDurations: [4, 5], imageUrls: images, audioUrls: audios };
  for (const field of ['imageUrls', 'videoUrls', 'audioUrls']) {
    for (const wrongType of [null, images[0], { url: images[0] }]) {
      assert.throws(() => buildMuseVideo2Input({ ...body, [field]: wrongType }), /arrays/i);
    }
    for (const url of [null, 42, '', 'not a URL', 'file:///clip', 'blob:local', 'data:image/png;base64,YQ==',
      'http://cdn.example.com/image', 'https://user:pass@cdn.example.com/image', 'https://localhost/media',
      'https://127.1/video', 'https://0x7f000001/video', 'https://[::1]/media', 'https://[::ffff:10.0.0.1]/media',
      'https://169.254.169.254/media', 'https://192.168.1.2/media', 'https://host.internal/media', 'https://cdn.example.com/a b',
      'https://cdn.example.com/clip\u0000', 'https://cdn.example.com/' + 'a'.repeat(4000)]) {
      assert.throws(() => buildMuseVideo2Input({ ...body, [field]: [body[field][0], url] }), /public HTTPS/i);
    }
  }
  const local = draft(body);
  local.referenceImages[0].data = 'data:image/png;base64,YQ==';
  local.referenceVideos[1].url = 'blob:local-video';
  local.referenceAudios[0].url = 'blob:local-audio';
  assert.equal(videoDraftError(local), null);
  local.referenceVideos[1].url = 'https://10.0.0.1/source';
  assert.match(videoDraftError(local), /public HTTPS.*Video 2/);
});

test('Stable IDs follow the submitted order, identities retain all views, and quoted Turkish dialogue stays literal', () => {
  const stills = [{ id: 'profile', personId: 1 }, { id: 'ışık / red' }, { id: 'front', isSubjectImage: true }, { id: 'actor', personId: 3 }];
  const tag = getStableImageTag('ışık / red');
  const spoken = `Barış'ın repliği: “İstanbul'da  @REF_IMAGE_9!\n@Video9, @Audio6.” '@ME burada' "@REFERENCE[missing]"`;
  const prompt = `@MAIN_PERSON and @PERSON_3 use ${tag}, @REF\\_IMAGE\\_4 and @VIDEO_2 with @AUDIO_1. ${spoken}`;
  const final = normalizeMuseVideo2Prompt(prompt, 'video_to_video', stills, videos, audios);
  assert.equal(final, `the person shown in @Image1 and @Image3 and the person shown in @Image4 use @Image2, @Image4 and @Video2 with @Audio1. ${spoken}`);
  assert.equal(normalizeMuseVideo2Prompt(tag, 'reference_to_video', stills.slice(1), [], []), '@Image1');
  assert.equal(normalizeMuseVideo2Prompt('@FIRST_FRAME and @REF_IMAGE_1', 'image_to_video', [stills[0]], [], []), 'the first frame and the first frame');
  assert.equal(normalizeMuseVideo2Prompt('Hard cut to @VIDEO_1 with @image1 and @audio1.', 'continue_video', stills, [videos[0]], audios),
    'Hard cut to the previous video with @Image1 and @Audio1.');
  const continuation = buildMuseVideo2Input({ ...request, mode: 'continue_video', prompt: `After @Video1: ${spoken}`, videoUrls: [videos[1]], videoDurations: [35] });
  assert.equal(continuation.input.prompt, `After the previous video: ${spoken}`);
});

test('Missing references cannot silently bind to a different input; limits apply after identity expansion', () => {
  const image = { id: 'only', personId: 1 };
  for (const token of ['@REFERENCE[missing]', '@REFERENCE[only', '@REFERENCE[%E0%A4%A]', '@MISSING_IMAGE_2', '@SECOND_PERSON',
    '@PERSON_4', '@Image0', '@Image1.5', '@Image2', '@Audio2', '@Video1', '@LAST_FRAME']) {
    assert.throws(() => normalizeMuseVideo2Prompt(token, 'reference_to_video', [image], [], [audios[0]]));
  }
  rejectBoth({ ...request, prompt: '@Image1' }, /not attached/i);
  rejectBoth({ ...request, mode: 'continue_video', prompt: '@Video2', videoUrls: [videos[0]], videoDurations: [4] }, /not attached/i);
  const config = draft({ ...request, mode: 'reference_to_video', imageUrls: [images[0]], prompt: 'x'.repeat(9995) + ' @ME' });
  config.referenceImages[0].personId = 1;
  assert.match(getMuseVideo2ConfigError(config), /10,000/);
});

test('Published USD estimates charge only output and processed source seconds; no quote for missing lengths', () => {
  for (const mode of ['text_to_video', 'image_to_video', 'reference_to_video']) {
    for (const [duration, usd] of [[5, 0.4], [10, 0.8], [30, 2.4]]) {
      assert.deepEqual(estimateMuseVideo2Cost(draft({ ...request, mode, duration })), { usd, source: 'published_estimate' });
    }
  }
  const quote = (mode, durations, duration = 5) => estimateMuseVideo2Cost({
    museVideo2Mode: mode, videoDuration: duration, referenceVideos: durations.map(seconds => ({ duration: seconds })),
  });
  assert.deepEqual(quote('video_to_video', [4, 6.25], 10), { usd: 1.62, source: 'published_estimate' });
  assert.deepEqual(quote('continue_video', [4]), { usd: 0.72, source: 'published_estimate' });
  for (const duration of [30, 30.1, 600]) assert.deepEqual(quote('continue_video', [duration]), { usd: 2.8, source: 'published_estimate' });
  assert.equal(quote('video_to_video', [4, undefined]), null);
  assert.equal(quote('continue_video', []), null);
  assert.equal(quote('video_to_video', [4], -1), null);
});
