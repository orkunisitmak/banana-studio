# Your first project in Banana Studio

[Home](../../README.md) · [Türkçe](../tr/guide.md) · [Install](desktop.md) · [Models and keys](models.md)

Banana Studio brings the steps of a creative project into one workspace: gather references, describe an idea, explore alternatives, generate, refine and save. The AI models are external services; the app is the interface and project organizer around them.

## Choose your workspace

For personal work on a Mac or Windows PC, use the [standalone download](desktop.md). It starts a local gallery and asks only for the provider keys you need. You do not create a Banana Studio account or set up a database.

For a shared browser workspace, use a [self-hosted web deployment](deploy.md). Its owner manages Google sign-in, access and server API keys. Desktop and web galleries are separate; there is no automatic transfer between them.

## Write prompts from the gallery

The gallery and the prompt box share one screen. Your results, folders and search fill the page; the box at the bottom holds the prompt, references, model, settings and cost estimate, and stays in place as you browse. The arrow in its top row folds it to a single line with the prompt, price and generate button; click the line or its arrow to open it again. Nothing in your draft is lost, and the choice is remembered on that browser. On phones and very short windows it starts folded: tap the prompt or the arrow to open every setting, and tap the gallery to fold it again. While an item is open the box steps aside and keeps your draft. A read-only gallery has no prompt box.

## Make your first image

1. Open **Provider keys** in the desktop app, or ask your web workspace owner to configure a provider.
2. Add the key for your intended route. For example, add a fal.ai key to use the default image routes.
3. In the prompt box at the bottom of the gallery, select image generation and your model. If using an alternative such as direct OpenAI for Sunburst, select that provider in **AI settings → Provider routing**.
4. Describe your idea: “A warm editorial illustration of a mountain cabin at sunrise, simple shapes, wide composition.”
5. Choose aspect ratio, size, quality and image count where supported. The amount beside the generate button is the estimated total; point at it, focus it or tap it to see how it was calculated. It is a guide, not a fixed price.
6. Select **Generate image**. Follow the job in the gallery above, then open or download the result.

You can write the prompt yourself. Enhance and Brainstorm are optional and may need a different provider key.

## Use references without accidentally editing them

In the prompt box, add images with **Image / Add reference images** or from the reference library. You can also drop files anywhere on the gallery. To use an existing result, drag its card onto the prompt box, or choose **Use as Reference** on its gallery card or **Reference** in its details. Use the `@` menu to identify their roles: an object, a person, a color palette or a style example.

For example: “Create a new split-screen scene. Use the person from `@[Reference 1]` on the left and the person from `@[Reference 2]` on the right.” Use the actual labels offered by the editor.

Attaching images creates a reference-based **new generation**. A protected area edit starts only when you explicitly enter **Edit image** and select an area. A style example guides the visual language; it should not silently become the scene to copy or the identity to use.

Open **Saved References** (the folder button). Drop PNG, JPG or WebP files on **Images** to save them to the library without adding them to your draft. On **People**, drop photos to start a new person, or drop more into an open person editor. Review the selected photos (up to 16), enter a name and choose **Save person**. Nothing is added to the draft until you choose it from the library. On **Images**, tap a card to add it; its pencil opens the name, visibility and **Remove**.

Saved **People** entries group identity photos of the same person. Multiple photos of one person do not request multiple people. State the desired pose, action and clothing in your brief.

## Enhance and brainstorm

![The real Brainstorm panel over existing generated covers](../assets/brainstorm-real.jpg)

For images, open **Brainstorm** and choose **Simple** for general visual concepts or **YouTube** for cover concepts. Set the idea count independently from the image count in the prompt box. For example, five ideas and four images per idea create twenty outputs. The reference-role summary groups identity photos so six photos of one person still count as one person. [Muse Video 2](#muse-video-2) offers a separate choice of three text ideas, not a batch of videos.

Under **How to generate**, **1 image first** (the default) generates only the first requested image and waits for your approval in the gallery before sending the rest. That image counts toward the total and uses the provider's normal price or plan quota. If you stop, change the prompt or settings, or reload the page, the remaining images are not sent. **Generate all** sends the whole batch at once; it is required when one **Nano Banana 3** or **Seedream 5.5** request makes several images or layers.

Use **Enhance** when you want to develop the current idea rather than request a batch of different concepts. It prepares instructions for your selected generation model; review or edit the text before submitting. **Revert** restores the draft from before preparation.

For text models and provider routing, open the account menu. Hosted admins choose **Workspace admin → AI settings**. Members and desktop users choose **AI settings** directly.

The same **Enhance** button works for images and video. In **AI settings → AI Text Model**, **Enhance image prompt** (including gallery edits), **Enhance video prompt** and **Brainstorm** each default to **GPT-6.3 Astra**. All three use **High** reasoning with Astra, even when you select it explicitly.

Choose another model in the dropdown for the feature you want to change. Your saved choices take precedence, and changing the global model alone does not affect these three features. **Prompt variations** follow the global setting (initially **Claude Opus 5.5 / Medium**) unless you choose a model for them. See the [provider table](models.md) for available routes.

Production descriptions are prepared in English even if your draft is Turkish. Requested visible text, names and quoted dialogue keep their intended language. Review the enhanced prompt when exact wording matters.

For YouTube covers, Brainstorm includes camera-facing gaze guidance and distinct outfit plans across ideas unless you request a fixed outfit. These are instructions to a model, not guarantees of anatomy, likeness or click-through rate.

## Edit only a selected part

1. In **Gallery**, open an image and choose **Edit image**.
2. Use **Mask** to draw an outline or **Rectangle** to select a box. Closed masks fill their interior.
3. Use layers for multiple areas. **Shift + draw** adds a layer; select a layer to redraw it or remove it from the layer strip.
4. Describe the change, select the edit model, quality and image count, and optionally enhance the prompt.
5. Add optional reference images with **REF**, and type `@` to insert their labels into the edit prompt.
6. Submit the edit and inspect its new results. Use the source/result comparison slider to check the change.

The result is composited into the final selection; outside pixels remain from the source. Select enough surrounding context for a different silhouette or pose: removing a held object may also require selecting the hand and wrist. The app does not silently expand your selection.

![Real selected-area editor, references and prompt controls](../assets/edit-controls-real.jpg)

The Generate button becomes available for another submission once the job has been accepted; you do not need to keep waiting in a blocked “Generating” state. Results appear in the editor's result strip and as separate gallery items. Keep the current source and selections for another attempt, or inspect a finished result.

![A previously completed edit compared with its source](../assets/comparison-real.jpg)

Use **Edit this result** to continue from a result or return to the source for another attempt. Results are separate gallery items.

## Expand the canvas

In **Edit image**, choose **Expand canvas** to turn an image into another ratio, for example a square cover into 16:9 or a 16:9 thumbnail into a 9:16 Short. Pick the new ratio and where the original should stay (left, centered, right or top/bottom). The preview shows the new canvas: the dashed frame is the original, the blurred areas are what the model paints. A prompt is optional; without one the model continues the scene.

Outside a thin seam (8–32 px) where both sides are blended, the original is not repainted. It is first scaled onto the new canvas, so its pixels can be resampled. The expanded canvas uses between 0.66 and 8.3 megapixels, with each edge at most 3840 px. Expanded results open without the source/result comparison, because the two canvases have different sizes.

## Plan a YouTube thumbnail

1. Open **YT** and find a channel or video. Lookup uses a YouTube Data API key.
2. Analyze the video. Gemini reads the footage; the chosen creative text model prepares the final brief. See [combined key requirements](models.md).
3. Review the episode promise and selected people. Adjust the brief before Brainstorm to redirect the concept.
4. Add identity/object references or earlier channel covers as style examples. Explain a reference's role when it could be ambiguous.
5. Choose idea/image counts, brainstorm and compare the results.
6. Open a result and choose **YouTube** to evaluate the cover in a simulated YouTube feed layout.

Footage analysis accepts published videos with a known duration up to 2.5 hours; active live streams are unsupported. Google/provider access to the video is also required. Review factual analysis before using it.

## Generate video

In the prompt box, switch to video and choose a model first: supported modes, durations, sizes and inputs differ.

| Family | Workflow |
| --- | --- |
| Seedance 2.5 | Text, frames and references. Mark two still images as first and last frame to direct a transition. Edit and Extend require fal.ai (US) or EvoLink (Relaxed). |
| MiniMax H3 Max | Text, frames and references through fal.ai or EvoLink. Extend, Lip Sync and Recast use fal.ai. |
| Gemini Omni 1.2 Flash | Generate from text, frames or references; edit, extend or upscale a source video on fal.ai. |
| MAGI-2 | Use EvoLink for text, first/last frames or reference generation; reference mode also accepts audio alone. |
| Happy Wan | Generate up to 45 seconds with native audio from text, first/last frames or up to 70 references, or edit and extend a source video on fal.ai (**Standard** and **Prime** tiers). |
| [Muse Video 2](#muse-video-2) | Choose one of five modes on fal.ai for a 4–30 second clip at 720p with synchronized audio. |

### Muse Video 2

Select **Video → Muse Video 2**. Video generation uses fal.ai only. Add the fal.ai key under **Provider keys** on desktop; on web the owner sets `FAL_KEY` on the server, never in the browser.

1. **Choose the action**, then add the files for that action. Use **Image to Video** when the image must be the first frame, **Reference to Video** when it just shows who or what to use.
2. **Set the output length** to 4–30 whole seconds (default 5). The output is 720p. Text and Reference default to 16:9. In the other three modes **Auto** chooses the supported ratio closest to the first image or video. You can also choose a fixed ratio.
3. **Write one action and its sound.** Audio is synchronized automatically. Put each spoken line in quotes once and name the speaker. Use `no music` or `no speech` if needed.
4. **Explore or refine.** With Muse selected, **Brainstorm** suggests three text ideas. Choose one to put it in the prompt field and edit it. **Enhance** adapts the current draft to the mode, duration and framing. These optional text requests can cost money, but neither submits a video.
5. Review the files, prompt and estimate, then select **Generate**. fal lists $0.08 per output second ($0.40 for 5 s). Video to Video and Continue Video add $0.08 per processed source second: 5 s in + 5 s out costs an estimated $0.80. Check fal billing for the actual charge.

**Try a prompt** using [Meta’s guidance](https://dev.meta.ai/docs/skills/muse-video-2-guide.md). Attach files before naming them. Tags are case-sensitive and start at 1 separately for each media type, in attachment order.

| Action | What to attach | Example prompt |
| --- | --- | --- |
| Text to Video | Nothing | `A red apple rolls across a sunlit wooden table and taps a cup. The camera follows at table height.` |
| Image to Video | One first frame, nothing else | `The painter slowly turns toward the window and smiles. The camera moves closer.` |
| Reference to Video | Optional images and audio; no video | `Ece from @Image1 enters the café from @Image2. In the voice of @Audio1 she says, "Günaydın."` |
| Video to Video | 1–5 clips, each at least 4 s, total at most 30 s | `Restyle @Video1 as a snowy night. Use the camera movement from @Video2.` |
| Continue Video | One previous clip of at least 4 s | `Continue seamlessly from the previous video. The cyclist rounds the bend and the sea comes into view.` |

The last three modes accept up to 20 optional images and 5 optional audio clips (first 30 s of each). Only **Video to Video** uses `@Video1`. For [Continue Video](https://fal.ai/models/meta/muse-video-2/continue-video/api), fal uses the **last 30 s** of a longer source and returns **only the new clip**. Describe what happens next, or start with `Hard cut to` and the new location. Join the clips yourself if you want one file.

See [Muse Video 2 settings, limits and price examples](models.md#muse-video-2).

### MAGI-2 prompt examples

With MAGI-2 selected, **Enhance** sends your draft and mode-specific instructions to your chosen text model. It asks for a JSON shot plan using [Sand.ai’s text and image caption guides](https://github.com/SandAI-org/MAGI-2-Preview/tree/main/inference/prompt_enhancement/prompts), adapted to the [flagship model](https://sand.ai/blog/magi-2/) and your selected duration, framing and audio setting. Image mode includes the actual first frame and optional last frame; reference mode uses numbered inputs without treating them as frames. Review or edit the result before generating. Enhance is optional.

- **Image to Video:** Attach the closed-umbrella photo as the first frame and the open-umbrella photo as the last. “Keep the camera fixed. The person slowly opens the closed red umbrella until it matches the open umbrella in the last frame. Keep the same person and framing.”
- **Reference to Video:** “Keep the person from Image 1 and match the shape and color of their umbrella. Use only the camera movement from Video 1. Have the person turn the umbrella to the beat of Audio 1.”
- **Reference to Video, audio only:** “In a dark shop window, a red neon sign flashes on each drumbeat in Audio 1.”

The interface validates inputs and shows mode-specific controls. Some reference-video preprocessing also needs fal.ai. Keep the desktop app open during jobs. The hosted version has a durable queue for OpenAI image jobs; other providers use their task histories and polling. A timeout does not prove that a paid request was never accepted. Check the task/result before submitting it again.

[![A real generated video preview](../assets/video-preview.gif)](https://github.com/orkunisitmak/banana-studio/raw/refs/heads/main/docs/assets/video-demo.mp4)

This is an existing MiniMax H3 clip, compressed and muted for documentation. [Download the full 15-second MP4](https://github.com/orkunisitmak/banana-studio/raw/refs/heads/main/docs/assets/video-demo.mp4). In the app player, use the timeline, play/pause, volume and fullscreen controls. It is a historical output, not a new H3 Max test.

## Organize and reuse

Use folders, favorites and search. Save references, people and templates. Details show available prompts, models, dimensions, cost and reference/edit metadata; older records may lack some fields.

The gallery opens in **Original ratios**: whole images and videos at their own proportions. Open **Grid density** and choose **Mosaic** for a composed layout that may crop the edges of a preview. Your choice is remembered on that browser; changing the number of columns switches back to Original ratios. The layout affects previews only, never the saved files.

Open an image to see it uncropped. Scroll/pinch to zoom, drag to pan and double-click to fit. The filmstrip shows nearby items; select one to jump to it, or use the left/right arrows outside text fields. Use the Details toggle or **Shift+B** to hide the details panel. On mobile, swipe left/right to navigate and down on the image to dismiss the viewer. Editing gestures stay dedicated to drawing the selection.

To reuse an open result, choose **Re-create** to restore its prompt and settings in the prompt box, or **Reference** to add it to your current draft. Neither starts a generation. Variations explore alternatives and do submit a new request.

Use multi-select to move or download work together, and filter by images, videos or favorites. The image comparison dialog can compare selected images; an edited image also has its own **Comparison** switch for the source/result slider. Search with the header search control (**⌘K / Ctrl+K**). Save templates to reuse prompts and settings, and keep identity collections in People separately from general references.

Public folder links and multi-user administration belong to the hosted web workspace. Local Mac folders do not get public URLs.

## Review workspace usage

In **Workspace admin → Usage**, choose a date range to see logged spend by category. Expand a member to see requests and costs by model or open their gallery. **Unknown** means no price was logged; **partial** totals include only the known charges. **Provider billing** shows separate account totals for each provider’s own reporting period.

Manage sign-in under **Access**; you cannot remove your own access there. **Settings → Usage history** clears app logs for all dates, not just the selected period. This also resets this month's spending for every limit, so accounts stopped by their limit can generate again. It does not reset provider billing.

## Set a monthly spending limit

Members and desktop users can see this month's estimated spend (calendar month, UTC) in **AI settings**. On desktop you can set a monthly budget there; leave it empty for no limit. In a hosted workspace, admins see their spend and set a default for members under **Workspace admin → Settings → Monthly spending**. They can give an account its own limit or exempt it. Admins are not limited by the default unless they set a limit for their own account.

When the limit is reached, new generations, edits, videos, Enhance and Brainstorm requests stop with a *Spending Limit Reached* message. Queued and running images and videos count from the moment they are accepted, at the price shown in the composer, so several requests sent together cannot pass the limit between them. When one finishes, its recorded cost replaces the held amount; a failed or cancelled one gives it back. If a generation costs more than what is left, it is refused with the amounts in the message.

Some models have no fixed price in advance (GPT Image and token-billed Nano Banana models, and videos whose clip length is unknown). They start while the total is below the limit and are held at the per-model reserve described below, so only the last one can finish slightly past the limit. Enhance and Brainstorm hold nothing; their actual cost is added when they finish.

fal.ai publishes a request's charge after the result, so its images and Seedance videos first appear without a cost. The server reads the actual charge from fal billing a few minutes later and retries for up to about four days. The fal key must be allowed to read billing: on a hosted workspace, set `FAL_ADMIN_KEY` to a key with fal's **BILLING** preset. Without that access these costs stay unknown.

A generation has no recorded cost while that lookup is pending, or when its provider reports none (Nano Banana 3 displays resolution-based token cost previews and uses a $0.50 fallback reserve when billing is omitted). Its usage log keeps an empty cost, but the monthly spending total counts each one at a conservative per-model reserve (erring on the high side, with a $1.00 fallback for unlisted models) rather than treating it as free or pausing immediately. The spending meter and the limit-reached message note how many generations were counted at an estimate, so the limit may be reached slightly early and raising it resumes new requests.

The limit is a guardrail for normal use, not a hard billing cap. It is checked on the server before every paid request, but it adds up Banana Studio's own usage records. The server writes the record for accepted images and videos and for text requests. The app in the browser records only what remains: text sent directly to Google Gemini, including YouTube footage analysis, and a video whose server record could not be saved. A modified client could leave those out. Your provider bills separately, and its invoice can differ from these estimates.

Next: [Desktop](desktop.md) · [Keys](models.md) · [Web deployment](deploy.md) · [Development](development.md) · [Security](../../SECURITY.md)
