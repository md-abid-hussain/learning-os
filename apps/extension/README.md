# Learning OS Chrome extension

Highlight text on any page, right-click, and choose **Explain this**, **Quiz me on this** (three questions) or **Save to library**. The answer opens in Chrome's side panel and says where it ran. It reuses `packages/kernel` and `packages/schema`, and the web app's Firebase AI Logic adapter and tutor prompts (`apps/web/src/ai`), so every AI call goes through the Kernel on Firebase AI Logic.

Permissions: `activeTab`, `contextMenus`, `sidePanel`, `storage`. No host permissions, no content script: Chrome hands the service worker the highlighted text when the learner clicks the menu.

## Build and load

```powershell
pnpm install
pnpm --filter @learning-os/extension build:dev   # → apps/extension/dist-dev (App Check debug path, for testing)
pnpm --filter @learning-os/extension build       # → apps/extension/dist (production: no debug token, no App Check)
```

1. Copy `apps/web/.env.local` to `apps/extension/.env.local` and keep only the `VITE_FIREBASE_*` lines and `VITE_APPCHECK_DEBUG_TOKEN` (git-ignored). `VITE_WEB_APP_URL` is where "Open Learning OS" goes.
2. Register the debug token in Firebase console → App Check → your web app → Manage debug tokens (the web app's token already works: the extension uses the same app).
3. In a **separate Chrome profile** with Chrome 158 or later, turn on `chrome://flags/#gemma4-for-built-in-ai`, open `chrome://extensions`, switch on Developer mode, **Load unpacked** → `apps/extension/dist-dev`.
4. Open any page, highlight a sentence, right-click → Explain this. If the model is not on the profile yet, the panel offers "Get the on-device model".

## Behaviour

- Text stays on the device. If the on-device model cannot answer, the panel asks before sending the passage to the cloud ("Use the cloud for this").
- **Save to library** keeps the passage in this browser (`chrome.storage.local`) and offers a ready note to copy into the web app's Notes. Signing in inside an extension is not built (see `docs/validation/spikes.md`, S3).
- Not built: the Alt+E shortcut from the design (it needs the `scripting` permission to read a selection), sign-in, and a cloud-synced library.
