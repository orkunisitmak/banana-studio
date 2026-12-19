# Models, providers and API keys

[Home](../../README.md) · [Türkçe](../tr/models.md) · [Mac setup](desktop.md) · [Web setup](deploy.md)

The **model** makes the content. The **provider** accepts the request and bills your account. The **API key** lets Banana Studio use that provider. A familiar model name does not mean every key can access it.

These tables describe the app's configured routes. Provider availability, account permissions, pricing and quotas can change independently. There are no bundled API credits or preconfigured private accounts.

## Choose accounts, not mandatory bundles

Add the keys you use in **Provider keys** on desktop. In **AI settings → Provider routing**, each model has one entry, even if several providers offer it. For new work the default is **fal.ai**, except **MAGI-2**, which uses **EvoLink**.

- **Named provider:** use that provider only. If its key is missing, add the key or change the setting; the app does not try another account.
- **Auto:** before submission, choose the first configured route in the table, from left to right. Auto must be selected explicitly.
- **Off:** remove the model from new submissions without deleting its history or cancelling accepted jobs.

An accepted job keeps its provider and task identity. Changing the route, switching the model off or restarting the app does not move the job to another provider. To recover it, keep the original provider credential available. An ambiguous timeout never triggers automatic paid resubmission. Preferences are saved in the local desktop workspace or, on hosted web, for the signed-in account.

**Hosted workspace policy:** In **AI settings → Provider routing → Workspace policy**, an owner or administrator can pin a provider or turn a model **Off** for everyone. A workspace pin overrides personal provider choices, but a member can still opt out with personal **Off**. **Let people choose** removes the override and restores each member's saved choice. Policy changes affect new submissions only. Desktop workspaces use their own local settings; they do not inherit hosted policy.

## Models and routes

| Kind | Model | Routes in Auto order (first is also the default) |
| --- | --- | --- |
| Image | Nano Banana 3 | fal.ai → ImagineArt |
| Image | Nano Banana Pro | fal.ai → Google Gemini → OpenRouter → ImagineArt |
| Image | Nano Banana 2.1 | fal.ai → Google Gemini → OpenRouter → ImagineArt |
| Image | GPT Image 2.6 Sunburst | fal.ai → OpenAI → ImagineArt |
| Image | Seedream 5.5 | fal.ai → ImagineArt |
| Image | [ImagineArt 2.0](#imagineart) | ImagineArt |
| Image | [ImagineArt 2.0 Edit](#imagineart) | ImagineArt |
| Image | [ImagineArt 1.5](#imagineart) | ImagineArt |
| Image | [ImagineArt 1.5 Pro](#imagineart) | ImagineArt |
| Image | [Z-Image Turbo](#imagineart) | ImagineArt |
| Video | Seedance 2.5 | fal.ai → EvoLink → OpenRouter |
| Video | MiniMax H3 Max | fal.ai → EvoLink |
| Video | Gemini Omni 1.2 Flash | fal.ai |
| Video | MAGI-2 | EvoLink |
| Video | Happy Wan | fal.ai |
| Video | [Muse Video 2](#muse-video-2) | fal.ai |
| Text | [Claude Opus 5.5](https://platform.claude.com/docs/en/models/opus-5-5/overview) | fal.ai → EvoLink → Anthropic → OpenRouter |
| Text | Gemini 4 Hydrogen | fal.ai → EvoLink → Google Gemini → OpenRouter |
| Text | Gemini 4 Neon | fal.ai → EvoLink → Google Gemini → OpenRouter |
| Text | GPT-6.3 Astra | fal.ai → EvoLink → OpenAI → OpenRouter |
| Text | GPT-6.2 Sol | fal.ai → EvoLink → OpenAI → OpenRouter |

GPT Image 2.6 Sunburst is the only GPT Image model for new images and edits.
Reopening an older GPT Image template or re-creating a result selects 2.6 for
the new request. The original result still shows the model that produced it.
For 2.6, choose fal.ai or direct OpenAI; a ChatGPT plan is not an image route.

### Image generation, edits and layers

Attaching a reference guides a new image; it does not automatically enable **Edit area**. Select an area explicitly to protect the rest of the source. The app composites only that area onto the original and rejects a mismatched aspect ratio. A provider's reference API may call the operation “edit” even when no area was selected.

**Nano Banana 3** (fal.ai only, `FAL_KEY`) runs across seven specialized endpoints:

| Mode | fal.ai endpoint | Primary inputs & outputs |
| --- | --- | --- |
| **Generate** | [`google/nano-banana-3`](https://fal.ai/models/google/nano-banana-3/api) | Text or up to 14 references (`image_urls`), `1K`–`8K`, 1–4 images, true alpha transparency (`background: "transparent"`), `thinking_level`, Web/Image Search grounding, `system_prompt`, optional `pdf_url` |
| **Edit** | [`google/nano-banana-3/edit`](https://fal.ai/models/google/nano-banana-3/edit/api) | References (`image_urls`), protected region `mask_image_url` (binary mask) or two-image `marked_image_url` editing |
| **SVG Layering** | [`google/nano-banana-3/svg-layering`](https://fal.ai/models/google/nano-banana-3/svg-layering/api) | Editable layered SVG (`vector.svg`) + raster preview images from text or references |
| **Layer Decomposition** | [`google/nano-banana-3/layer-decomposition`](https://fal.ai/models/google/nano-banana-3/layer-decomposition/api) | Extracts 3–6 transparent RGBA layers from a single source image (`image_url`) |
| **Object Segment** | [`google/nano-banana-3/segment`](https://fal.ai/models/google/nano-banana-3/segment/api) | Extracts up to 10 named objects (`objects`) from `image_url` with `original` or `centered` placement |
| **Dense Perception** | [`google/nano-banana-3/dense-perception`](https://fal.ai/models/google/nano-banana-3/dense-perception/api) | Runs `instance_segmentation`, `metric_depth` or `surface_normals` (+ optional `target`) on `image_url` |
| **Video to Image** | [`google/nano-banana-3/video-to-image`](https://fal.ai/models/google/nano-banana-3/video-to-image/api) | Generates or extracts stills from `video_url` (≤15 MB) with optional image references |

- **Parameters:** `aspect_ratio` (`auto`, `21:9`, `16:9`, `3:2`, `4:3`, `5:4`, `1:1`, `4:5`, `3:4`, `2:3`, `9:16`, `4:1`, `1:4`, `8:1`, `1:8`), `resolution` (`1K`, `2K`, `4K`, `8K`), `thinking_level` (`minimal`, `medium`, `high`), `output_format` (`png`, `jpeg`, `webp`), `background` (`auto`, `opaque`, `transparent`), `num_images` (`1`–`4`), `safety_tolerance` (`1`–`6`), `limit_generations`, `enable_web_search`, `enable_image_search`, `seed`, `system_prompt`.
- **Pricing preview & reserve:** Estimated output cost uses fal.ai token rates (input $1.764/1M, text/thinking $8.823/1M, image output $35.294/1M) and resolution image token counts (`1K=1120` ≈ $0.040, `2K=1680` ≈ $0.059, `4K=3780` ≈ $0.133, `8K=11340` ≈ $0.400). Final usage cost is reconciled from fal billing; unpriced entries reserve `$0.50` toward monthly spending limits.
- **Prompting guide:** **Enhance** and **Brainstorm** follow Google’s [Nano Banana 3 prompting guide](https://ai.google.dev/gemini-api/docs/image-generation)—narrative scene phrasing (subject, framing, camera, lighting, materials), indexed reference grounding, clean alpha transparency without faux checkerboards, and mode-tailored rules for `edit`, `svg-layering`, `layer-decomposition`, `segment`, `dense-perception` and `video-to-image`.

**Seedream 5.5** can generate images, edit with up to ten ordered reference images, or extract layers from one source with **Layerize**. The layer count includes the base image. Transparent output requires PNG. Layer extraction returns assets; it is not a protected edit of the original.

### ImagineArt

**ImagineArt** is a bring-your-own-key image route at `https://api.imagine.art/v1`. Save the key as `IMAGINE_API_KEY` on the hosted server or in **Provider keys** on desktop (macOS Keychain or Windows Credential Manager). Requests use `Authorization: Bearer` and stay server-side. ImagineArt generations are asynchronous: the app submits the job, stores the accepted task ID with the provider and polls `GET /generations/{id}/status`. An accepted job keeps its ImagineArt task identity across reloads and route changes, and it is never resubmitted automatically. Promote/ready outputs are downloaded into the private gallery; provider failures are terminal and never trigger a second paid submission.

ImagineArt exposes its own image models and variants of models already in Banana Studio. Select **ImagineArt** in **Provider routing** for an existing image model, or select one of ImagineArt's own models. ImagineArt's own models are routed only to ImagineArt.

| ImagineArt model | API ID | Inputs | Public credits / USD per image |
| --- | --- | --- | --- |
| ImagineArt 2.0 | `imagineart-2.0` | `prompt`, `aspect_ratio` | 15 credits / $0.045 |
| ImagineArt 2.0 Edit | `imagineart-2.0-edit` | `prompt`, `aspect_ratio`, 1–3 `image_urls` | 25 credits / $0.075 |
| ImagineArt 1.5 | `imagineart-1.5` | `prompt`, `aspect_ratio` | 10 credits / $0.030 |
| ImagineArt 1.5 Pro | `imagineart-1.5-pro` | `prompt`, `aspect_ratio` | 18 credits / $0.054 |
| Z-Image Turbo | `z-image-turbo` | `prompt`, `aspect_ratio` | 5 credits / $0.015 |

Existing models map to ImagineArt's generate/edit variants: Nano Banana Pro → `nano-banana-pro` / `nano-banana-pro-edit`, Nano Banana 2.1 → `nano-banana-2.1` / `nano-banana-2.1-edit`, Nano Banana 3 → `nano-banana-3` / `nano-banana-3-edit`, Seedream 5.5 → `seedream-5.5` / `seedream-5.5-edit`, and GPT Image 2.6 Sunburst → `gpt-image-2.6-sunburst` / `gpt-image-2.6-sunburst-edit`. References select the edit variant and are sent as `image_urls` (up to 10 for existing models, 1–3 for ImagineArt 2.0 Edit).

- **Strict inputs:** ImagineArt accepts only documented model inputs. Unsupported options are rejected before submission instead of being silently dropped. Prompts are limited to 2,000 characters; reference URLs must be public HTTPS URLs up to 2,048 characters without credentials (local desktop references are uploaded through ImagineArt's Files API). Local reference uploads and outputs must be PNG, JPEG or WebP; outputs are saved privately to the gallery.
- **Resolution/ratio limits:** ImagineArt's own models do not expose a `resolution` input, so select 1K in the app. Existing models accept their ImagineArt resolution set: Nano Banana Pro and Nano Banana 3 1K/2K/4K, Nano Banana 2.1 1K, Seedream 5.5 1K/2K, GPT Image 2.6 Sunburst 1K/2K. All app aspect ratios are supported.
- **Unsupported settings:** Protected Edit area, GPT Image 2.6 SVG/GIF/quality/size options, Seedream Layerize/watermark/batching options, and Nano Banana 3 specialized modes, thinking levels, search, system prompts, PDF/video inputs and multi-image options are rejected before any provider request. Choose fal.ai/OpenAI/EvoLink for those features.
- **Costs:** Previews and usage logs use ImagineArt's public cost table (`GET /cost` and `GET /cost/rate`, $0.003 per credit). When a completed task returns `credits`, that actual credit amount is recorded; otherwise the table value for the selected model and resolution is used. See [ImagineArt API docs](https://platform.imagine.art/docs).

## Video differences

| Model | What changes with the route or operation |
| --- | --- |
| **Seedance 2.5** | fal.ai uses **US**; EvoLink uses **Relaxed**. Both support Edit and Extend as well as generation. fal's 480p draft is not a 4K final render. OpenRouter supports text, first/last frames and up to nine image references; use a fixed 4–30 seconds at 480p/720p. No video/audio references, Edit or Extend on OpenRouter. |
| **MiniMax H3 Max** | EvoLink supports text, first/last frames and reference generation at 480p/768p, 5–15 seconds. Choose fal.ai for Extend, Lip Sync or Recast. |
| **Gemini Omni 1.2 Flash** | fal.ai only. Generate from text, frames or references; Edit, Extend and Upscale act on a source video. Upscale changes resolution without a prompt. |
| **MAGI-2** | EvoLink only. Generate at 1080p, 4–30 seconds. Image mode takes a first frame and optionally a last frame. Reference mode accepts up to ten images, five videos and five audio clips; audio alone is allowed. |
| **Happy Wan** | fal.ai only. Alibaba Wan 4.0 (**Standard** and **Prime** tiers): up to 45 seconds with native audio (30+ languages and dialects), multi-shot continuity, up to 70 references (50 images, 10 videos, 10 audio clips), plus Edit and Extend on a source video. |
| **[Muse Video 2](#muse-video-2)** | fal.ai only. Five explicit modes, 4–30 seconds at 720p with synchronized audio. Use Video to Video to transform footage or Continue Video to generate what happens next. |

### Muse Video 2

Meta’s Muse Video 2 runs **only on fal.ai**. Save the fal.ai key in **Provider keys** on desktop (macOS Keychain or Windows Credential Manager). On hosted web, the owner sets `FAL_KEY` on the **server**, never in browser code or a `VITE_*` variable. No separate Meta key is needed.

Choose the action before adding files. The links below open the official fal API for each `meta/muse-video-2` endpoint.

| Action | Required media | Optional media | Default ratio |
| --- | --- | --- | --- |
| [Text to Video](https://fal.ai/models/meta/muse-video-2/text-to-video/api) (default) | None; describe the scene in words | None | 16:9 |
| [Image to Video](https://fal.ai/models/meta/muse-video-2/image-to-video/api) | Exactly one image (`image_url`) as the first frame | None; no end frame | Auto |
| [Reference to Video](https://fal.ai/models/meta/muse-video-2/reference-to-video/api) | None | Images and/or audio, no video | 16:9 |
| [Video to Video](https://fal.ai/models/meta/muse-video-2/video-to-video/api) | 1–5 ordered clips (`video_urls`) to edit or use for motion or camera cues; **at least 4 s each, at most 30 s combined** | Images and/or audio | Auto |
| [Continue Video](https://fal.ai/models/meta/muse-video-2/continue-video/api) | One previous clip (`video_url`), **at least 4 s**. Longer clips are accepted; fal processes only the **last 30 s**. | Images and/or audio | Auto |

**Settings and references**

- `prompt` is required, not just whitespace. Allow 1–10,000 Unicode characters after tag conversion, or **1–9,964** for Image to Video.
- `duration` is **4–30 whole seconds** of output (default **5**), even for Video to Video. Continue Video starts from the final frame and returns **only the new segment**, not a joined video.
- `resolution` is **720p** only. Synchronized audio is automatic; there is no audio switch. Describe the sound you want. Ask for `no speech` or `no music` if needed; check the result if silence matters.
- `aspect_ratio` can be `16:9`, `9:16`, `1:1`, `4:3`, `3:4` or `21:9`. **Auto** is available only for Image to Video, Video to Video and Continue Video. It omits `aspect_ratio` so fal chooses the closest supported ratio to the first image or video. fal converts Video to Video inputs to the output size at 24 fps.
- Where optional media are allowed, add **up to 20 images** (`reference_image_urls`) for people, products, locations or visual cues and **up to 5 audio clips** (`reference_audio_urls`) for voices or music. fal converts each audio clip to WAV and uses its **first 30 s**. These are references, not extra video sources.

**Writing the prompt**

[Meta’s Muse Video 2 guide](https://dev.meta.ai/docs/skills/muse-video-2-guide.md) recommends one clear action per clip. Describe what viewers see and hear, not editing notes. For detailed sequences, try about 10 seconds at a time. Name the speaker and quote each exact line once, in the language you want spoken.

Attach the files first. Outside quoted dialogue, the editor converts tags such as `@REF_IMAGE_1`, `@AUDIO_1` and `@VIDEO_1` to Muse’s case-sensitive tags. Each type starts at 1 in attachment order: `@Image1`–`@Image20`, `@Audio1`–`@Audio5`, and **only in Video to Video**, `@Video1`–`@Video5`. Use only attached numbers and give each file a role.

- **Text to Video:** `A red apple rolls across a sunlit wooden table and taps a cup. The camera follows at table height.`
- **Image to Video:** `From the first frame, the painter slowly turns toward the window and smiles. The camera moves closer.` Describe motion, not a second still.
- **Reference to Video:** `Ece from @Image1 enters the café from @Image2. In the voice of @Audio1 she says, "Günaydın."`
- **Video to Video:** `Restyle @Video1 as a snowy night. Use the camera movement from @Video2.` State the change directly.
- **Continue Video:** `Continue seamlessly from the previous video. The cyclist rounds the bend and the sea comes into view.` Describe only what happens next. Call the source `the previous video`, **not** `@Video1`. For a scene change, start with `Hard cut to` and name the new place.

**Brainstorm** offers three text ideas for the selected mode. Choose one to place it in the editable prompt. **Enhance** refines the current draft for that mode, duration and framing. Both use their own choices under **AI settings → AI Text Model** and may incur separate text charges. Neither submits a video; review the prompt and select **Generate** when ready.

**Price preview**

fal lists **$0.08 per generated second** plus **$0.08 per processed input video second** for Video to Video and Continue Video. Images and audio references do not add video seconds.

| Example | Estimated price |
| --- | --- |
| Text, Image or Reference: 5 / 10 / 30 s of output | $0.40 / $0.80 / $2.40 |
| Video to Video: two sources (4 + 6 s) and 5 s output | (4 + 6 + 5) × $0.08 = **$1.20** |
| Continue Video: 45 s source and 5 s new footage | (30 + 5) × $0.08 = **$2.80** |

If the source duration is unknown, the preview cannot quote a total. A missing estimate does not mean free generation. Check fal billing for the actual charge after completion. See fal’s [output](https://fal.ai/models/meta/muse-video-2/text-to-video/llms.txt), [multi-video](https://fal.ai/models/meta/muse-video-2/video-to-video/llms.txt) and [continuation](https://fal.ai/models/meta/muse-video-2/continue-video/llms.txt) rates.

### Happy Wan

Happy Wan (Alibaba Wan 4.0) runs on fal.ai (`FAL_KEY`) in two tiers — **Standard** (default) and **Prime** — selected with the composer's **Tier** control and saved with each draft and result. Both tiers share the exact same model, input schema, limits and `alibaba/happy-wan` queue app; **Prime** submits to the mirror `alibaba/happy-wan/prime/...` endpoints at fal's Prime tariff.

| Action | Standard (`alibaba/happy-wan/...`) | Prime (`alibaba/happy-wan/prime/...`) | Required inputs | Optional inputs |
| --- | --- | --- | --- | --- |
| Generate (text) | [`text-to-video`](https://fal.ai/models/alibaba/happy-wan/text-to-video/api) | [`prime/text-to-video`](https://fal.ai/models/alibaba/happy-wan/prime/text-to-video/api) | `prompt` | `resolution`, `aspect_ratio`, `duration`, `audio`, `enable_safety_checker` |
| Generate (frames) | [`image-to-video`](https://fal.ai/models/alibaba/happy-wan/image-to-video/api) | [`prime/image-to-video`](https://fal.ai/models/alibaba/happy-wan/prime/image-to-video/api) | `prompt`, at least one of `start_image_url` / `end_image_url` | `start_image_url`, `end_image_url`, `resolution`, `aspect_ratio`, `duration`, `audio`, `enable_safety_checker` |
| Generate (references) | [`reference-to-video`](https://fal.ai/models/alibaba/happy-wan/reference-to-video/api) | [`prime/reference-to-video`](https://fal.ai/models/alibaba/happy-wan/prime/reference-to-video/api) | `prompt`, at least one reference array | `reference_image_urls` (≤50), `reference_video_urls` (≤10), `reference_audio_urls` (≤10), `resolution`, `aspect_ratio`, `duration`, `audio`, `enable_safety_checker` |
| Edit | [`edit-video`](https://fal.ai/models/alibaba/happy-wan/edit-video/api) | [`prime/edit-video`](https://fal.ai/models/alibaba/happy-wan/prime/edit-video/api) | `prompt`, `video_url` (`Video 1`) | `reference_image_urls` (≤50), `reference_video_urls` (≤9, from `Video 2`), `reference_audio_urls` (≤10), `resolution`, `audio`, `enable_safety_checker` |
| Extend | [`extend-video`](https://fal.ai/models/alibaba/happy-wan/extend-video/api) | [`prime/extend-video`](https://fal.ai/models/alibaba/happy-wan/prime/extend-video/api) | `prompt`, `video_url` (`Video 1`) | `reference_image_urls` (≤50), `reference_video_urls` (≤9, from `Video 2`), `reference_audio_urls` (≤10), `resolution`, `duration` (new segment), `audio`, `enable_safety_checker` |

| Parameter | Range / type | Default | Routes | Notes |
| --- | --- | --- | --- | --- |
| `prompt` | String, 1–20,000 Unicode characters | — | All five | Required. Editor tags rewrite to fal addressing before submit. |
| `resolution` | `"480p" \| "720p" \| "1080p"` | `"1080p"` | All five | Output resolution; together with the selected tier, sets the per-second billing rate. |
| `aspect_ratio` | `"adaptive" \| "21:9" \| "16:9" \| "4:3" \| "1:1" \| "3:4" \| "9:16"` | `"adaptive"` | Text, Image, Reference | `adaptive` follows input media when present. Omitted and rejected on Edit and Extend. |
| `duration` | Integer `2`–`45` or JSON `null` (Auto) | `5` | Text, Image, Reference, Extend | Composer stores `-1` for Auto and sends JSON `null`. On Extend this is the length of the **new segment** only. Omitted and rejected on Edit (output follows `video_url`). |
| `audio` | `boolean` | `true` | All five | Include a generated audio track on the output video. |
| `enable_safety_checker` | `boolean` | `false` | All five | fal input/output moderation is disabled by default (`false`) and is not exposed as a composer toggle. |
| `start_image_url` | HTTPS URL | — | Image only | First frame of the output video; may be used alone or with `end_image_url`. |
| `end_image_url` | HTTPS URL | — | Image only | Last frame of the output video; may be used alone or with `start_image_url`. |
| `video_url` | HTTPS URL | — | Edit, Extend | Source clip (`Video 1`). Counts toward the 45 s video total and is billed. |
| `reference_image_urls` | Up to 50 HTTPS URLs | — | Reference, Edit, Extend | 1-based list order (`Image 1`, `Image 2`, …). |
| `reference_video_urls` | Up to 10 HTTPS URLs (Reference) or up to 9 (Edit/Extend) | — | Reference, Edit, Extend | Numbered from `Video 1` in Reference, or from `Video 2` in Edit and Extend. |
| `reference_audio_urls` | Up to 10 HTTPS URLs | — | Reference, Edit, Extend | 1-based list order (`Audio 1`, `Audio 2`, …). |

**Reference limits**

- Up to 70 references per request: 50 images, 10 videos and 10 audio clips.
- **Videos:** MP4 or MOV, 2–45 s each, 24–60 fps, ≤100 MB per file, totaling ≤45 s across the request. In Edit and Extend, the source `video_url` counts toward the 45 s total, leaving up to 9 extra reference videos (`Video 2`–`Video 10`).
- **Audio:** WAV or MP3, 2–45 s each, ≤15 MB per file, totaling ≤45 s across the request.

**How the composer maps**

- **Tier:** Choose **Standard** (default) or **Prime** in the composer. The tier picks the Standard or Prime fal endpoint (`alibaba/happy-wan/<route>` vs `alibaba/happy-wan/prime/<route>`), is saved with the draft and result, and is not sent as an input field to fal.
- **Action menu:** Happy Wan uses **Generate**, **Edit** and **Extend**. In **Generate**, the route comes solely from attachments: marking any image as First Frame or Last Frame picks `image-to-video` (at most one start and one end frame; no videos or audio); otherwise any attached image, video or audio picks `reference-to-video`; otherwise `text-to-video`.
- **Source video in Edit and Extend:** The first attached video in list order is sent as `video_url` (`Video 1`); any further videos are extra references (`Video 2`, …). Images and audio remain allowed as references.
- **Auto duration:** Choosing Auto sends JSON `null` so the model chooses the length from the prompt and media. Edit has no duration control (follows the source length). Extend outputs only the newly generated segment, not a stitched copy of the source.
- **Prompt tags:** Editor tags outside quoted dialogue rewrite before submit: `@REF_IMAGE_n` / `@REFERENCE[id]` → `Image N`, `@VIDEO_n` → `Video N`, `@AUDIO_n` → `Audio N`, and person tags → `the person shown in Image a and Image b` in Reference, Edit and Extend; frame tags become `the first frame` / `the last frame` in Image to video.

**Pricing**

fal bills per second at the output resolution for both tiers. Text and Image routes bill output seconds only (frames, images and audio references are free). Reference, Edit and Extend also bill input video seconds (reference videos on Reference; source video plus extra reference videos on Edit and Extend). Standard bills input video at the output rate; **Prime** bills input video at **60% of the output rate**:

| Tariff (list price per second) | 480p | 720p | 1080p |
| --- | --- | --- | --- |
| Standard output | $0.05 | $0.10 | $0.20 |
| Standard input video | $0.05 | $0.10 | $0.20 |
| **Prime output** | **$0.068** | **$0.14** | **$0.28** |
| **Prime input video** (60% of output) | **$0.0408** | **$0.084** | **$0.168** |

Standard list-price examples:

- **Text / Image (5 s):** $0.25 at 480p, $0.50 at 720p, $1.00 at 1080p.
- **Reference (5 s output + 5 s reference video at 720p):** $1.00.
- **Edit (10 s source at 1080p — 10 s output + 10 s source):** $4.00.
- **Extend (10 s source + 5 s new segment at 1080p):** $3.00.

Prime list-price examples:

- **Text / Image (5 s):** $0.34 at 480p, $0.70 at 720p, $1.40 at 1080p.
- **Reference (5 s output + 5 s reference video at 720p):** $1.12.
- **Edit (10 s source at 1080p — 10 s output + 10 s source):** $4.48.
- **Extend (10 s source + 5 s new segment at 1080p):** $3.08.

Cost previews are computed locally from the list tariff above. fal lists a temporary 50% discount on Prime until 2026-12-14 00:00 UTC; promotional discounts are not modelled in previews, and the actual charge comes from fal billing after the job finishes. When a needed length is unknown (Auto duration or an unmeasured video clip), the preview leaves the cost blank instead of guessing.

#### Happy Wan prompting guide

With Happy Wan selected, **Enhance** uses a mode-aware guide grounded in fal's launch examples and Alibaba's Wan-series prompt guide. Concrete physical, visual and acoustic details work better than vague adjectives.

- **Recommended structure (multi-shot or longer than ~6 s):** one-sentence premise (format, genre, length — omit length on Auto) → **Characters** (`NAME` in capitals with repeatable appearance, wardrobe and props) → **Look** (medium/stock, light direction, palette, surface texture) → **Camera** (lens feel, movement, focus) → **Timecoded beats** (`0-6s:`, `6-12s:`, … covering the exact length, or `Shot 1:`, `Shot 2:` on Auto; keep ≤6 s clips as one continuous shot) → **Sound** (ambience, foley, instrumentation or `no music`; omit when `audio` is off) → **Closing constraints** (cut policy, identity lock, and `No subtitles, no captions, no on-screen text, no logos, no watermarks.` unless on-screen text is wanted).
- **Per-mode rules:**
  - **Text to video:** Establish every character, wardrobe detail, setting, light cue and sound in words.
  - **Image to video:** Treat the first and/or last frame as exact visual ground truth; describe motion, camera path and transition without contradicting the still.
  - **Reference to video:** Cite attached files in list order (`Image 1`, `Video 1`, `Audio 1`), state each role once, write `Voice timbre references Audio N` once for voice cloning, and never cite an unattached index.
  - **Video edit:** State directly what to add, remove, replace, restyle or relight on `Video 1` (with optional `4-6s` ranges) and explicitly lock what stays unchanged. Extra videos start at `Video 2`; omit duration and aspect ratio.
  - **Extend video:** Start with `Extend Video 1:` and describe only the newly generated continuation from the final frame, restating character, wardrobe, lighting, camera and ambient-sound anchors.
- **Dialogue format:** Write `NAME (delivery): "exact line"` verbatim in the intended language (30+ languages and dialects supported). State `No dialogue.` when no speech is wanted.

**Examples**

- **Text to video (5 s):**
  > A 5-second tabletop commercial shot of a ceramic pour-over dripper in a sunlit Kyoto cafe. Look: 35mm macro lens, soft morning window light from camera left, fine steam, warm walnut and matte stoneware, natural film grain. Camera: slow controlled push-in from medium close-up to tight detail as a gooseneck kettle pours a thin ribbon of hot water in a spiral over fresh coffee grounds, dark bloom rising and amber coffee dripping into a glass carafe. Sound: steady water pour, soft hiss of blooming grounds, quiet wooden room tone, no music. No dialogue. One single continuous take, absolutely no cuts. No subtitles, no captions, no on-screen text, no logos, no watermarks.
- **Reference to video (12 s):**
  > A 12-second editorial fashion scene. Image 1 is the model’s face and hair; Image 2 is the tailored olive trench coat she wears; Image 3 is the brutalist concrete courtyard location; Audio 1 is her voice timbre. Look: large-format digital cinema, crisp overcast daylight, cool concrete against warm olive fabric, subtle film grain. Camera: smooth tracking shot moving alongside her, then circling to a close-up. 0-6s: Full-body tracking shot as the woman from Image 1 crosses the wet concrete plaza of Image 3 wearing the unbuttoned coat from Image 2, hem lifting in a breeze. 6-12s: Medium close-up as she stops beside a pillar, glances over her shoulder, and speaks in the voice timbre of Audio 1. MODEL (calm, understated): "Autumn starts when the rain hits stone." Sound: heels on damp concrete, soft wind across the courtyard, quiet acoustic bass note, no extra crowd noise. Use hard cuts only between shots, no morphing or dissolves. Keep every character and garment identical to Image 1 and Image 2. No subtitles, no captions, no on-screen text, no logos, no watermarks.
- **Video edit:**
  > Edit Video 1: replace the runner’s grey hoodie with the red quilted vest from Image 1 and shift the bright afternoon street to light evening snowfall with wet dark pavement and warm streetlamp reflections. Keep the runner’s face, stride rhythm, camera tracking speed, passing pedestrians, and surrounding buildings from Video 1 completely unchanged. Sound: keep the original footstep cadence and breathing while softening the street ambience into muffled winter air, no music. No subtitles, no captions, no on-screen text, no logos, no watermarks.
- **Extend video (10 s):**
  > Extend Video 1: continue seamlessly for 10 seconds from the final frame as the detective in the charcoal overcoat pushes open the heavy oak door and steps inside the darkened archive room. Camera: keep the exact handheld over-the-shoulder momentum from Video 1, gliding past his shoulder into the room as his flashlight beam sweeps tall wooden shelves and stops on an open ledger on the desk. 0-5s: He crosses the threshold, door creaking half-shut behind him, dust motes flaring in the torch beam. 5-10s: Camera pushes past him toward the desk as he leans in and turns one yellowed page with a gloved thumb. Sound: heavy door latch, muffled rain outside fading behind the wall, floorboards creaking under boots, crisp paper rustle, no music. No dialogue. One single continuous take, absolutely no cuts. Keep the detective’s face, coat, lighting, and film grain identical to Video 1. No subtitles, no captions, no on-screen text, no logos, no watermarks.

**Sources:** [Happy Wan on fal](https://fal.ai/happy-wan) · fal API schemas — Standard ([`text-to-video`](https://fal.ai/models/alibaba/happy-wan/text-to-video/api), [`image-to-video`](https://fal.ai/models/alibaba/happy-wan/image-to-video/api), [`reference-to-video`](https://fal.ai/models/alibaba/happy-wan/reference-to-video/api), [`edit-video`](https://fal.ai/models/alibaba/happy-wan/edit-video/api), [`extend-video`](https://fal.ai/models/alibaba/happy-wan/extend-video/api)) and Prime ([`prime/text-to-video`](https://fal.ai/models/alibaba/happy-wan/prime/text-to-video/api), [`prime/image-to-video`](https://fal.ai/models/alibaba/happy-wan/prime/image-to-video/api), [`prime/reference-to-video`](https://fal.ai/models/alibaba/happy-wan/prime/reference-to-video/api), [`prime/edit-video`](https://fal.ai/models/alibaba/happy-wan/prime/edit-video/api), [`prime/extend-video`](https://fal.ai/models/alibaba/happy-wan/prime/extend-video/api)) · [Alibaba Cloud Model Studio: Wan 3.0 Video Generation Prompt Guide](https://www.alibabacloud.com/help/en/model-studio/wan3-video-generation-prompt-guide) (the Wan 3.0 prompt guide from the same Alibaba Wan model line) · [fal: How to Use Wan 3](https://fal.ai/learn/tools/how-to-use-wan-3).

Some reference-video preparation uses a separate fal.ai request and needs `FAL_KEY` even when generation uses another provider. Providers set their own prices, permissions and limits. Unsupported options do not trigger a different paid model or provider.

## Creative text and YouTube footage

**Enhance image prompt** (including the gallery editor), **Enhance video prompt** and **Brainstorm** default to **GPT-6.3 Astra / High**. In **AI settings → AI Text Model**, you can choose a different model for each. All three use High when you select Astra explicitly. **Prompt variations** use their own selection or the global default, initially **Claude Opus 5.5 / Medium**.

Choose the provider for each model separately. A provider pinned for GPT-6.2 Sol does not apply to Astra. On fal.ai, creative text uses the [OpenRouter gateway](https://fal.ai/models/openrouter/router/openai/v1/chat/completions/api) with `FAL_KEY`; you do not also need an OpenRouter key.

Reading **actual YouTube footage** is separate: enable Gemini 4 Hydrogen and configure a **direct `GEMINI_API_KEY`**. A creative fal.ai, EvoLink or OpenRouter key does not replace it. The chosen creative model can write from Gemini's observations; it is not credited with watching the footage itself. Search and metadata require **`YOUTUBE_API_KEY`** (YouTube Data API v3); Google OAuth credentials are for hosted sign-in, not footage or search.

## Create a key

Create a key in the provider's dashboard and save it in the matching desktop field. For hosted web, the installation owner sets the corresponding **server** environment variable and redeploys. Configure only the providers and features you plan to use.

| Provider | Server variable | Start here |
| --- | --- | --- |
| fal.ai | `FAL_KEY` | [Key dashboard](https://fal.ai/dashboard/keys) |
| EvoLink | `EVOLINK_API_KEY` | [EvoLink account](https://evolink.ai) |
| ImagineArt | `IMAGINE_API_KEY` | [ImagineArt API platform](https://platform.imagine.art/docs) |
| OpenAI | `OPENAI_API_KEY` | [API keys](https://platform.openai.com/api-keys) |
| OpenRouter | `OPENROUTER_API_KEY` | [API keys](https://openrouter.ai/settings/keys) |
| Anthropic | `ANTHROPIC_API_KEY` | [Claude Console API keys](https://console.anthropic.com/settings/keys) |
| Google Gemini | `GEMINI_API_KEY` | [Google AI Studio](https://aistudio.google.com/apikey) |
| YouTube Data API | `YOUTUBE_API_KEY` | [Enable the API and create credentials](https://developers.google.com/youtube/data/getting-started) |

For YouTube, create/select your own Google Cloud project, enable **YouTube Data API v3**, then create an API key for that project. A Gemini key is not a replacement for this enabled API and its quota. API billing and consumer chat subscriptions are separate products; check the provider's API account rather than assuming a chat subscription covers requests.

## Example setups

| You want… | Add and select… |
| --- | --- |
| One billing account for images, creative text and supported video | Add `FAL_KEY`; leave the models on fal.ai. MAGI-2 and footage analysis need other providers. |
| MAGI-2 only | Add `EVOLINK_API_KEY`; leave MAGI-2 on EvoLink. |
| ImagineArt own models or an ImagineArt image route | Add `IMAGINE_API_KEY`; select ImagineArt in **Provider routing** for existing image models, or choose an ImagineArt model. |
| Nano images + Gemini Enhance / Brainstorm with a direct key | Add `GEMINI_API_KEY`; route Nano Banana Pro or 2.1 and Gemini 4 Hydrogen to Google Gemini. Select Hydrogen for the global text model, Enhance image prompt, Enhance video prompt and Brainstorm. |
| Direct GPT images + GPT text | Add `OPENAI_API_KEY`; route Sunburst and GPT-6.3 Astra to OpenAI. For the global text model, select Astra or route GPT-6.2 Sol to OpenAI and select Sol. |
| YouTube analysis + new thumbnail concepts | Configure YouTube Data API for search and direct Gemini for footage, then select your creative text and image routes. |
| Continue using a supported alternative such as OpenRouter | Keep your key and pin that provider, or explicitly choose Auto to use the first available route. |

## Costs and key safety

The app's estimates are not a provider balance or invoice. Charges can include text reasoning, references, output quality, video duration and preprocessing. Set spending limits with your providers and review their usage dashboards.

Provider keys belong in **macOS Keychain / Windows Credential Manager** on desktop or **server environment variables** for web. Do not put them in a prompt, screenshot, GitHub issue, public repo or `VITE_*` variable. You do not need administrator-level billing keys to generate content. `FAL_ADMIN_KEY`, `OPENAI_ADMIN_KEY` and `OPENAI_PROJECT_ID` are optional hosted billing-report settings, not starter requirements.

Developer source of truth: [route registry](../../src/lib/providers.ts), [model choices](../../src/types.ts), [image routing](../../src/services/geminiService.ts), [video routing](../../src/services/runwayService.ts), [YouTube extraction](../../src/services/youtubeBriefService.ts), [native key fields](../../desktop/macos/Sources/BananaStudio/KeyVault.swift).
