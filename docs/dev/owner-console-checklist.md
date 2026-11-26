# Owner checklist: what only you can do in the console

Everything here is done by the owner, in the Firebase console or with the Firebase CLI signed in as the owner's own Google account, for the project `learning-os-ai`. Sessions never do these steps. Tick each one before the submission closes (Dec 1, 3:30 AM IST); judges use the hosted app from Dec 10 to 16, so nothing below can be left to later.

## 1. Authentication (Build → Authentication → Sign-in method)

- [ ] **Anonymous** enabled (the guest sign-in; without it the app sticks on "Opening your workspace…").
- [ ] **Google** enabled, with a project support email.
- [ ] **Email link (passwordless)** enabled under Email/Password.
- [ ] Settings → Authorized domains lists the hosting domains (`learning-os-ai.web.app`, `learning-os-ai.firebaseapp.com`) and any custom domain.

## 2. Firestore

- [ ] Build → Firestore Database exists (production mode, any region).
- [ ] Deploy the rules and indexes (the rules are tested against the emulator, never deployed by a session):

  ```powershell
  pnpm deploy:rules:own
  ```

## 3. App Check with reCAPTCHA Enterprise

- [ ] Google Cloud console → Security → reCAPTCHA Enterprise: create a **website key** (score based) whose domains are the hosting domains above.
- [ ] Firebase console → Security → App Check → Apps → the web app → register with **reCAPTCHA Enterprise** and that key.
- [ ] Put the key in `apps/app/.env.local` as `VITE_RECAPTCHA_ENTERPRISE_SITE_KEY` **before building**: the production build reads it at build time.
- [ ] App Check → APIs → **Firebase AI Logic**: Enforce. (Unenforced, any site can use your quota; enforced without a registered app, every cloud call returns 403.)
- [ ] For development only: register the debug token your dev browser prints (Apps → ⋮ → Manage debug tokens). Never paste it into a file or a message. It is not used in the production build.

## 4. AI Logic and models

- [ ] Build → AI Logic is set up with the **Gemini Developer API** (Spark plan, no billing).
- [ ] Remote Config is optional: the app has code defaults. If you publish `remoteconfig.template.json`, check the model names in it are ones your project can call (`gemini-3.5-flash-lite`, `gemini-4-hydrogen`).

## 5. Build and deploy hosting

- [ ] From a clean checkout of `main`, with `apps/app/.env.local` filled in and `VITE_USE_EMULATORS` unset:

  ```powershell
  pnpm install --frozen-lockfile
  pnpm build
  ```

- [ ] Preview locally first: `pnpm preview`, open it, continue as guest, go offline in DevTools (Network → Offline) and reload: the app shell must still open.
- [ ] Deploy:

  ```powershell
  npx -y firebase-tools@latest deploy --only hosting --project own
  ```

## 6. After deploying, as a stranger

- [ ] Open https://learning-os-ai.web.app in a clean Chrome profile (no sign-ins), choose **Continue as guest**, and follow [docs/JUDGES.md](../JUDGES.md) literally.
- [ ] Ask the tutor one question and confirm a cloud answer arrives (this proves App Check and AI Logic together).
- [ ] Sign in with Google and with an email link once each, do a practice question, reload on a second browser profile, and confirm the work follows.
