# Validation spikes: results log

Spike definitions are in [system design §9](../architecture/system-design.md#9-validation-spikes-before-building-on-an-assumption).

| ID | Question | Status | Result |
|---|---|---|---|
| S0 | Does the dev PC run the local model in Chrome? | **Passed, speed open** (2026-11-20) | Text and image prompts both answer correctly on-device in desktop Chrome. Answers are slower than expected for this hardware; a GPU check is needed. |
| S1 | On-device rubric grading quality | Not started | |
| S2 | Handwriting reading | Not started | |
| S3 | SDK + App Check in installed PWA and extension | **Extension: partly passed, on-device answer and cloud call not yet seen** (2026-11-23); installed PWA not started | Details below |
| S4 | Real free-tier rate limits | Not started | |
| S5 | TTS audio encoding and chunking in the browser | Encoding and chunking pass; the speech model itself not yet run | Details below (2026-11-21) |
| S6 | Membership rules and invites | Not started | |

## S0 details (2026-11-19)

| Check | Requirement | This PC | Result |
|---|---|---|---|
| OS | Windows 10/11 | Windows 11 Home, build 26200 | Pass |
| Chrome | 158 or later | 158.0.8127.36 | Pass |
| RAM | 16 GB (CPU path) | 31.6 GB | Pass |
| GPU memory | About 3 GB recommended | NVIDIA RTX 4080 Laptop, 12 GB | Pass |
| CPU | 4+ cores | Intel i9-14900HX, 24 cores | Pass |
| Free disk | About 20 GB | 913 GB on C: | Pass |
| Model downloaded | Present | `v3Nano` (base 2025.06.30.1229), GPU build, 4.07 GB, component 2025.8.8.1141, downloaded 2026-09-12 | Pass |
| Chrome flags | Multimodal Prompt API flag; "Gemma 4 for Built-in AI" for Nano 4 | Enabled (read from Chrome's settings file): Gemma 4 for built-in AI, multimodal input, sampling mode, tool use, decisions API | Pass |
| Prompt API present | `LanguageModel` exists in a normal page | Yes (run by the user in the DevTools console) | Pass |
| Availability | `available` | First reported `downloadable` for text and image; `LanguageModel.create()` then downloaded the model | Pass |
| Live text prompt | A text prompt answers | Correct two-sentence answer in English. Took 1,645,807 ms (about 27 minutes), almost all of it the first download | Pass |
| Live image prompt | An image prompt answers | Read `2x + 6 = 14` from a rendered image and solved it correctly (x = 4) with full working and a check. 31,167 ms for a long answer | Pass |
| Warm speed (CPU) | First word within 3 s (target revised from 1.5 s on 2026-11-20) | Two streaming runs: first word at 2,850 ms and 2,935 ms; 412 and 453 characters in 11.3 s and 12.2 s (about 40 characters per second). Both ran on the CPU | Meets the revised target, narrowly |
| Warm speed (GPU) | First word within 3 s | Not measured: Chrome has not yet run the model on the NVIDIA GPU | Open |

Notes:
- The model downloaded before the test was `v3Nano` (GPU build, 4.07 GB). Firebase staff said in the hackathon Discord that this is acceptable when accessed through the Firebase AI Logic SDK, and that enabling "Gemma 4 for Built-in AI" in `chrome://flags` provides the newer model.
- After the test, Chrome's data folder also holds a CPU build of `v3Nano` (`nano_v3_cpu_component`, 2.73 GB, fetched 2026-11-19 23:55) and the Gemma 4 component (`gemma4_component` 2026.11.3.1140, 2.36 GB). Which of them answered the prompt is not known.
- Cause of the CPU build found in `chrome://gpu`: Chrome's command line includes the feature `OnDeviceModelForceCpuBackend`, switched on by one of the enabled flags. It is not the "Gemma 4 for Built-in AI" flag alone: with that flag set back to Default (confirmed in Chrome's settings file on 2026-11-20), speed was unchanged and Chrome still requests `nano_v3_cpu_component`. The remaining suspects are the three extra flags (decisions API, sampling mode, tool use), or Chrome keeping the CPU build once chosen. Windows graphics settings are not the cause.
- Chrome's own benchmark does see the NVIDIA GPU: its settings record performance class 6, GPU `10de:27e0` (RTX 4080) and 11,995 MB of video memory. So a GPU run should be possible with clean flags.
- The older GPU build of `v3Nano` (4.07 GB) has been removed from disk; only the CPU build (2.73 GB) and the Gemma 4 component remain. A GPU run will need a fresh download.
- `chrome://gpu` also shows Intel UHD as Chrome's active rendering GPU, while WebGPU lists the NVIDIA RTX 4080 as an available discrete adapter.
- The image answer came back as Markdown with LaTeX (`$$...$$`), so the app needs Markdown and formula rendering for on-device output.
- Roughly 7 s for one sentence and 31 s for a long answer were measured with the model forced onto the CPU. Next: reset all flags, enable only the multimodal input flag, relaunch, confirm `OnDeviceModelForceCpuBackend` is gone from `chrome://gpu`, and measure again.
- Design consequence: many learners' devices will run the model on a CPU slower than this i9, so CPU speed is the realistic baseline. The Kernel should measure each device's on-device speed at onboarding and send interactive tasks to the cloud when the device is too slow.
- Chrome warns when no output language is given. Supported output languages are `de`, `en`, `es`, `fr`, `ja`, so the Kernel must always pass an output language, and Hindi or other languages go to the cloud.
- Requirements are Chrome's published hardware guidance for built-in AI, recalled from the Chrome docs; the hackathon docs only state Chrome 139+ on desktop.

### S0 note: sampling mode and the two Chrome flags (2026-11-20)

- The Gemma 4 preview in Chrome decodes faster only for sessions created with `samplingMode: "most-predictable"`. The app now asks for it on every on-device task (the Kernel's default; a task can ask for "balanced"), passed through the Firebase AI Logic SDK's on-device create options, which the SDK hands to `LanguageModel.create` unchanged. If a session cannot be created with it, the adapter retries once without it and stops asking for the rest of the page.
- Two Chrome flags are involved: `chrome://flags/#gemma4-for-built-in-ai` (selects the Gemma 4 model) and `chrome://flags/#on-device-model-speculative-decoding` (the speed-up; Chrome 156 or later). Both are the owner's to set; the app cannot.
- The Gemma 4 component `2026.11.3.1140` is installed on the dev PC.
- Still open: whether the model runs on the CPU or the NVIDIA GPU (see the Warm speed rows above). The Kernel lab now has a sampling toggle and a tokens-per-second column to compare the two modes.

### S0 note: speed on the NVIDIA GPU, straight against the Prompt API (2026-11-20)

Measured on the dev PC with the on-device model on the NVIDIA GPU (Chrome 158, Gemma 4 flag on), without the Firebase SDK:

| Case | Result |
|---|---|
| New session, model already loaded | Create about 1.2 s; first word about 3.8 s; a 120-word answer complete in about 5.4 s (then about 350 characters a second) |
| Cold (first session after Chrome starts) | Create 10.8 s; first word 6.6 s |
| Same session, second and third prompt | First word 1.7 to 2.0 s |
| Cloned session | First word 4.2 s: a clone does not keep the warmth (the clone itself takes 1 ms) |
| `samplingMode: "most-predictable"` | Honoured (identical output each run); no speed-up measured here |
| For comparison | Cloud fast model: first word 2.3 s (2.6 s total) in the Kernel lab. CPU: first word about 2.9 s at about 40 characters a second |

What follows:
- About 3.8 s to the first word is the floor through the SDK on this PC, because the SDK creates a new session for every request and offers no way to keep one. Sessions are not pooled around the SDK: every AI call stays on Firebase AI Logic.
- The warm-up matters only for keeping the model loaded (it avoids the 10.8 s and 6.6 s cold costs).
- A warm first word near 3.8 s counts as a normal device: `FIRST_TOKEN_TARGET_MS` (3 s) and the 5 s slow cut-off are unchanged for now, and the Kernel's tests pin that 3.8 s classifies as fast. The 3 s target is a tracked claim; the owner is deciding whether to change it.
- "Most predictable" stays the default for on-device tasks for consistency of grading and hints, not for speed.
- Because structured tasks (grading, quick-pack steps) arrive all at once after about 4 to 5 s, they show a status line at once and, for the quick pack, step progress.

Confirmed from Chrome's own `chrome://on-device-internals` (Chrome 158.0.8127.37, 2026-11-20):
- Each Prompt API session logs "Loading model [gemma4_gpu_high_tier_model] on backend [GPU]" (GPU weight cache disabled, GPU program cache enabled), so the model answering is Gemma 4 on the NVIDIA GPU. The Event Logs tab is the way to prove which model answered; it also prints each session's sampling parameters (default: top-K 64, temperature 1.00; most predictable: top-K 1, temperature 0).
- Installed: `gemma4_component` 2026.11.3.1140 (model folder 3,339 MiB). Listed but not installed: `gemma4_4b_component` and `gemma4_12b_component`. `nano_v3_gpu_component` (4.0 GB) began downloading once the CPU forcing was removed. Performance class VeryHigh; possible capabilities Image and Audio.
- The log's timestamps show where the wait is: about 3 to 4 s between "Starting on-device session" and "Executing model" for every new session, then about 3 s to generate 120 words; prompts on an existing session execute at once. The first session after start also loads the model (about 16 s from session start to execution).
- The GPU came from launching Chrome with `--disable-features=OnDeviceModelForceCpuBackend`. The flag that forces the CPU is `chrome://flags/#decisions-api`: Chrome's own description says it forces the Gemma 4 CPU backend to work around GPU scoring issues, for all built-in AI APIs. **To test the app on the GPU: enable the Gemma 4 flag (`#gemma4-for-built-in-ai`) and leave the Decisions API flag at Default.**

## S3 details: Firebase AI Logic in a Chrome extension (2026-11-23, MD-255 / MD-306)

Run in Chrome 158 with the extension from `apps/extension` loaded unpacked (Manifest V3, side panel page, built with Vite, `firebase` 13.4 with the hybrid `firebase/ai` SDK and App Check). The panel page opens as `chrome-extension://<id>/sidepanel.html`.

| Check | Result |
|---|---|
| SDK bundles and starts in an extension page | **Pass.** `initializeApp`, `initializeAppCheck`, `getAI` and `getGenerativeModel` run with no console error and no CSP violation (default MV3 CSP, no `unsafe-eval`, no inline script). The bundle is one 560 kB file |
| `LanguageModel` (Prompt API) in the extension page | **Pass.** It is present and `availability()` answers (`downloadable`, then `downloading`). No manifest permission is needed |
| SDK on-device path starts | **Pass.** The panel's "Get the on-device model" button calls the SDK's `initializeDeviceModel`; its progress callback ran and reported 7%, 16%, 20%, 26% within 40 s, so the SDK drives Chrome's download from an extension page |
| Answer produced on the device through the SDK | **Not seen yet.** No profile finished the model download: Chrome windows used for this were closed by other sessions mid-download. To do: open a profile that has the model, highlight text, Explain this, and read "On this device" in the chip |
| App Check, debug token, in the extension | **The request is made and reaches Google; the answer was 403.** The SDK calls `content-firebaseappcheck.googleapis.com/.../exchangeDebugToken` from the extension page (cross-origin from a `chrome-extension://` origin works, no `host_permissions` needed). It returned 403 `PERMISSION_DENIED`. The same 403 comes from a plain request outside any browser, with or without a localhost `Origin`, so the cause is the token or key, not the extension: the debug token in `.env.local` is not registered for the `learning-os-ai` web app (the notes in `docs/dev/firebase-projects.md` describe this 403). Owner: register it, then rerun "Use the cloud for this" |
| App Check in production | **Does not work in an extension, by design.** reCAPTCHA Enterprise loads a script from google.com, which Manifest V3 forbids in extension pages, and it needs a web origin. A production build therefore has no App Check, and cloud calls will be rejected wherever App Check is enforced. On-device answers do not call the network, so they still work |

Options for the cloud path in a shipped extension, in order of effort:
1. **On-device only in the extension** (what is built): the cloud is a button the learner presses, and it fails with the App Check error until one of the options below is done.
2. **Custom App Check provider:** a `CustomProvider` that gets a token another way (for example from the web app through `externally_connectable` messaging, so the extension borrows the signed-in web app's attestation). Needs the web app to expose it.
3. **Open the web app** for cloud work and pass the passage in a link or the clipboard.

Sign-in: `signInWithPopup` and `signInWithRedirect` do not work in extension pages. The route is `chrome.identity.launchWebAuthFlow` with a Google OAuth client tied to the extension's id (a `key` in the manifest pins the id), then `signInWithCredential`. That needs a new OAuth client in the Google Cloud console, which is the owner's. So "Save to library" keeps the passage in the browser and offers a note to copy into the web app, and this is the follow-up.

## S5 details (2026-11-21)

Question: can speech be compressed and chunked in the browser, so a 5-minute lesson fits in 3 chunks or fewer and plays offline? Run in Chrome (the app's own dev server) with `canEncodeOpus`, `encodeSpeech`, `buildOggOpus` and `splitAudio` from `apps/web/src/audio`, on a 60-second synthetic speech-like signal (24 kHz mono, 16-bit, as the speech model returns it). No speech model was called: the Spark project's access to the speech model is not confirmed (see below).

| Check | Requirement | Result |
|---|---|---|
| Opus encoder in the browser | `AudioEncoder` supports Opus at 24 kHz | Pass: WebCodecs `AudioEncoder` (Opus, voice, 20 ms frames) |
| Size | 5 minutes in 3 chunks or fewer of 900 KB | Pass: 60 s became 181,954 bytes (24.3 kbit/s), so 5 minutes is about 0.9 MB: 2 chunks of at most 800 KB. 30 minutes would be 8 chunks, the limit the schema sets |
| Speed | Not a bottleneck | Pass: 60 s encoded in 0.4 s |
| Container and playback | Plays in an `<audio>` element | Pass: the hand-written Ogg Opus file loads (`canPlayType` "probably"), reports 60.02 s, seeks and plays at 1.5x with no error. Page checksums and sequence verified by the file reader in the tests |
| Chunks | Reassemble to the same bytes | Pass: tests split and rejoin any file (property test), find a missing, swapped or damaged piece, and check the 900 KB document limit; the emulator tests publish a 3-chunk lesson and download it with the real rules |
| Offline | Plays with the network off | Pass by design and by test: the file is kept in IndexedDB (`learning-os-audio`) and played from a local blob URL; not tested on a real device with the network off |
| Speech model on the free tier | `gemini-3.8-flash-tts` through Firebase AI Logic on Spark | Not verified: the build session had no access to the live project. The app says so plainly when the model refuses |

Notes: the speech model's unary reply is a WAV and a streamed one is raw L16 at 24 kHz; both are read. Where each transcript line starts is estimated (the model gives no timestamps): exact at the start of every stretch of script, by share of words inside a stretch.

## S-W: Prompt API in workers (checked 2026-11-24, Chrome 156.0.8078.100 in the Claude desktop browser pane)

Question (architecture.md section 3.2): is `LanguageModel` available inside a worker?

- **Dedicated worker: no.** A worker created from a Blob read `typeof LanguageModel` as `"undefined"` (and `self.ai` as `"undefined"`), while the same page read `typeof LanguageModel` as `"function"`.
- Shared worker and extension service worker: **not tested** (the pane cannot load an extension; a shared worker is not used by the design).
- **Consequence, unchanged:** device model calls run only in a window (the leader tab). The CPU worker (`apps/app/src/workers`) does parsing, chunking and layout only. The model on this device was reported `unavailable` by `LanguageModel.availability()`, so no on-device inference was run in this check; the result is about the global's presence, not about inference.
