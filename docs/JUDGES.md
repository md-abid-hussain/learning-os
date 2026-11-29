# A 5-minute tour for judges

This tour shows the one thing the product is built around: hybrid inference. Every AI result runs on your device or in the cloud, the app shows which, and you can run it the other way.

## Before you start (three minutes, once)

**Watch the [demo video](https://www.youtube.com/watch?v=W6cSzFFqgrQ) first** (2:50): it shows every step below on a real machine.

**Open the hosted app:** https://learning-os-ai.web.app in desktop Chrome 158 or later. Or run it yourself: clone the repository, then `pnpm install` and `pnpm dev`, and open http://localhost:5180 (for the cloud half, connect a Firebase project with AI Logic as described in [Setup](SETUP.md)). No account is needed: choose **Continue as guest**. To have something to study at once, choose **Try a sample course** on Home and add one of two real, built courses (Linear equations, the Gettysburg Address). A guest's work stays on this device and is not uploaded.

**The Chrome extension (optional):** download [learning-os-extension.zip](https://github.com/md-abid-hussain/learning-os/releases/latest/download/learning-os-extension.zip), unzip it, and in `chrome://extensions` switch on Developer mode and choose **Load unpacked** ([details](SETUP.md#the-chrome-extension)). It works on the device, so it needs the on-device model below.

### Turn on the on-device model (Gemini Nano 4: Chrome's built-in Gemma 4)

The on-device half needs a laptop or desktop with Chrome 158 or later, about 3 GB of GPU memory and room on disk for the model. The app's front page, **/welcome**, tells you whether your browser can run it and lists these steps if not.

1. Open `chrome://flags` and set:

   | Flag | Setting |
   |---|---|
   | `gemma4-for-built-in-ai` | Enabled |
   | `prompt-api-multimodal-input` | Enabled |
   | `prompt-api-sampling-mode` | Enabled |
   | `decisions-api` | Default |

2. Restart Chrome (the **Relaunch** button at the bottom of the flags page).
3. Open the app, then **Settings** (in the account menu at the top right), then **Device and cloud**, then its **Device** tab. Choose **Set up offline tutoring**: the model downloads once (a few gigabytes; keep the tab open until it says ready).
4. Optional, for speed: start Chrome with the switch `--disable-features=OnDeviceModelForceCpuBackend` so the model uses the GPU.

When the top-bar control says the device is ready, step 3 and the offline step below run on your machine.

**No on-device model?** The tour still works: every step that needs the device says so and shows the cloud instead. On a phone, the app uses the cloud.

## The tour

The first on-device answer after opening the app can take 10 to 20 seconds while the model warms up (the top-bar chip counts up while it works); later answers are faster. Settings, Device and cloud, Device shows the typical first word on your machine and, separately, the first answer after opening the app. Open the course **Linear equations** for the steps below that need a course.

**1. Home and the route control (30 s).** Open the app. On Home, choose **Try a sample course** and add Linear equations or the Gettysburg Address; it appears in the left rail. In the top bar, the route control shows the current state (device ready, cloud, or offline). Open it: **Device and cloud** shows the device status, today's cloud allowance, a preference (Automatic, Prefer this device, Prefer the cloud) and the last calls.

**2. Device and cloud, Compare (90 s).** Open **Settings, Device and cloud, Compare**, keep the default prompt and press **Run both ways**. The same prompt runs on this device and then in the cloud. Each side shows its answer, a chip saying where it ran and why, and a table with first word, whole answer and tokens per second. This is the Kernel using different inference modes for one task.

**3. The route chip in real use (60 s).** Open the course **Tutor** (Ask) and ask a question about the sample course. The tutor starts in **Guide me**, which asks you a question back and gives hints; choose **Explain** for a direct answer. The answer streams with a chip showing where it ran and a one-line reason (hover or focus the chip). Ask a second question: the chip can differ between two messages in the same chat when something changes between them (the device is busy, you set a preference in the route control, or you turn on **Web**).

**4. Run the other way (30 s).** On an answer, use **Run on cloud** (or **Run on this device**, whichever is the other path); the same task runs there and you can compare the two answers. The same action is on each row of **Recent calls** in the route sheet. Running it the other way does not change your saved preference.

**5. Go offline (60 s).** Open DevTools, Network, set **Offline** (or turn on airplane mode). The route control changes to its offline state. Ask the tutor again: with the model ready, the answer still arrives, from the device. Work that needs the cloud, such as building a course, says you are offline and waits in a queue, resuming when you go back online. Without an on-device model (a Chrome without the flags), offline still lets you read, review flashcards and do multiple-choice practice; a question to the tutor says it cannot answer offline, and an explanation waits until you are back online. The app shell itself also opens offline: it is saved in the first ten seconds or so after the first visit, so wait for that and reload once before you switch to Offline (a reload while offline then still opens the app).

**6. A device-only class (60 s).** A guest cannot run a class: first sign in (**Account**, then Google or an email link). Then open **Classroom**, create or open a class you own, and expand **Policy**. Turn on **Keep AI on devices**, save, then open that class's course and ask the tutor something. The chip says it ran on the device because the workspace keeps learner input on the device; if the device is not ready, the task waits instead of going to the cloud. The same panel sets a daily cloud limit per learner and who may share by link.

## What to look for

- Every result says where it ran and why; nothing runs on a path you cannot see.
- The Kernel, not each screen, makes the decision. The policy in step 6 changes behaviour on every screen at once.
- The speed numbers are in the README with their method. Settings, Device and cloud, Benchmark reruns a fixed set of marking, explaining, hint and search tasks on both paths if you want your own numbers (it takes a few minutes and uses the cloud).

## If something does not work

- Cloud arm shows an error: the cloud call needs App Check to accept your browser. Reload and retry; if it keeps failing, tell the team (the app says it could not reach the cloud, and the on-device arm still works).
- The cloud does not answer in the tutor, Learn, Practice marking or hints, or Teach-back (blocked, or no first word within about 20 seconds): with the device model ready, the screen says the cloud did not answer and the device answers instead, with a Device chip. Work only the cloud can do shows its error.
- Sign-in: guests need nothing. To keep work across devices, sign in with Google or an email link from **Account**.
- The on-device model cannot start or is busy with another window (for example two tabs asking at once): the app retries once and, where the task may leave the device, the cloud answers and the route sheet says why; in a device-only class, or offline, it says the model could not start and to try again, and nothing goes to the cloud.
- The device arm says it was skipped: the model is not ready; see Settings, Device and cloud, Device.
- On-device answers are in English only; other languages go to the cloud and the app says so.
