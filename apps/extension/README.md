# Learning OS Chrome extension

**Capture a page, summarize it, search it, ask about it, then continue in the app.** Click the toolbar button on a page and press **Capture this page**: the extension reads the page text on that click only. The side panel summarizes the page (**Summarize this page**), searches it, answers questions about it on the device through the Kernel, and each citation scrolls the page to the passage. Captures wait in an **Inbox**; **Continue in the app** opens `/capture/<id>` in the web app, which pulls the page from the extension into the Library.

Highlighting text still works: right-click, then **Explain this**, **Quiz me on this** (three questions) or **Save to library**. Answers open in the side panel and say where they ran. It reuses `packages/kernel` and `packages/schema`, and the web app's Firebase AI Logic adapter and tutor prompts, so every AI call goes through the Kernel.

Permissions: `activeTab`, `contextMenus`, `scripting`, `sidePanel`, `storage`. No host permissions and no content script: the page is read only after a click on it. The manifest pins the extension id (`externally_connectable` lets the app's addresses pull the inbox and saved passages).

## Build and load

To skip the build, download `learning-os-extension.zip` from the [latest release](https://github.com/md-abid-hussain/learning-os/releases/latest): it is the production build for https://learning-os-ai.web.app. Unzip it and load the folder with **Load unpacked**.

```powershell
pnpm install
pnpm --filter @learning-os/extension build:dev   # → apps/extension/dist-dev (App Check debug path, for testing)
pnpm --filter @learning-os/extension build       # → apps/extension/dist (production: no debug token, no App Check)
```

1. Copy `apps/app/.env.local` to `apps/extension/.env.local` and keep only the `VITE_FIREBASE_*` lines and `VITE_APPCHECK_DEBUG_TOKEN` (git-ignored). `VITE_WEB_APP_URL` is where "Open Learning OS" goes (required for the production build).
2. Register the debug token in Firebase console → App Check → your web app → Manage debug tokens (the web app's token already works: the extension uses the same app).
3. In a **separate Chrome profile** with Chrome 158 or later, turn on `chrome://flags/#gemma4-for-built-in-ai`, open `chrome://extensions`, switch on Developer mode, **Load unpacked** → `apps/extension/dist-dev`.
4. Open any page, highlight a sentence, right-click → Explain this. If the model is not on the profile yet, the panel offers "Get the on-device model".

## Continue in the app, on the hosted app

"Continue in the app" opens `/capture/<id>` on the app, and the app then pulls that page from the extension. Two settings tie the two together:

| Setting | Where | Value | What it does |
|---|---|---|---|
| `VITE_WEB_APP_URL` | extension build (`apps/extension/.env.local` or the shell) | **Required** for `pnpm build`, an `https` address, e.g. `https://learning-os-ai.web.app` | Where "Continue in the app" and "Open Learning OS" go. The build adds its origin to the manifest's `externally_connectable.matches`, so the app it opens may pull the inbox. Only the origin is used. |
| `VITE_EXTENSION_ID` | app build (`apps/app/.env.local`) | Default: the id the pinned manifest `key` gives (`fjbdbeblmofcibbiiiohgihaacbecomn`) | The id the app sends its pull messages to. Change it only if you re-key the extension; a test checks the default against the manifest key. |

**The production build fails loudly** (`pnpm --filter @learning-os/extension build`) when `VITE_WEB_APP_URL` or any `VITE_FIREBASE_*` value is missing, when the app address is not `https`, when `VITE_APPCHECK_DEBUG_TOKEN` is set, or when the built manifest's `externally_connectable` would list a local address. A production manifest lists only `learning-os-ai.web.app`, `learning-os-ai.firebaseapp.com`, the test site (`fb-ailogic26vrt-3333.web.app` and `fb-ailogic26vrt-3333.firebaseapp.com`, `TEST_SITE_MATCHES` in `src/origins.ts`) and the `VITE_WEB_APP_URL` origin; `localhost` appears only in the checked-in manifest and in `build:dev`. At runtime the service worker also checks each external message's sender origin against that list.

## Behaviour

- Text stays on the device. If the on-device model cannot answer, the panel asks before sending the passage to the cloud ("Use the cloud for this").
- **Summarize this page** runs on the device. A page longer than one call's share of the device budget (`GROUP_CHARS`, about 4,000 tokens) is summarized in parts, then the parts' summaries are combined. The chip says where it ran and how long it took ("On device, 2.1 s"). If the device cannot do it, the panel asks before sending the page to the cloud.
- **Save to library** keeps the passage in this browser (`chrome.storage.local`). The web app, open in the same Chrome, pulls it into Notes (Personal workspace) when Home or Notes opens (`saved.list`, then `saved.ack`); each passage has a fixed note id, so pulling it twice never doubles it. "Copy note" still works. Signing in inside an extension is not built.
- Page questions (Ask) never use the cloud from the extension (App Check cannot run in one): when the device cannot answer, the panel says so and offers Continue in the app.
- Not built: the Alt+E shortcut from the design (it needs the `scripting` permission to read a selection), sign-in, and a cloud-synced library.
