# Firebase projects and accounts

Learning OS runs against one of two Firebase projects. They belong to **two different Google accounts**, so both the app's config and the Firebase CLI login have to match the project you mean.

| Alias | Project | Google account | What it is for | Lifetime |
|---|---|---|---|---|
| `own` (also `default`) | `learning-os-ai` | The owner's own account | The real product: sign-in, Firestore, hosting, free Gemini models. Judges use this one. | Permanent |
| `credits` | `fbailogic26vrt-3061` | The hackathon credits account (gcplab.me) | Paid models (`gemini-4-argon`, image generation, higher limits) | Deleted with the account, about Nov 24, 2026 |

> **Nov 25, 2026:** the credits project has expired and the previous web app (`apps/web`) is removed, so `pnpm dev:credits`, `.env.quota.local` and the credits setup below are kept only as history. Everyday work is `pnpm dev` on `learning-os-ai`.

Anything that must survive judging (Dec 10–16) lives in `own`. Use `credits` only to try the paid models and to build demo content before it expires.

## Ways to run the app

| Command | App config | AI calls | Use it for |
|---|---|---|---|
| `pnpm dev` (the new app, `apps/app`, from port 5180) | `apps/app/.env.local` → `learning-os-ai` | Free models on `learning-os-ai`; deep tier (`gemini-4-argon`) on the credits project through a second, AI-only Firebase app (`VITE_QUOTA_FIREBASE_*`) | Everyday work. Your data stays in your own project. |
| `pnpm dev` with `VITE_USE_EMULATORS=true` in `apps/app/.env.local` | Local emulators (start them with `pnpm firebase emulators:start --only auth,firestore`) | Fake / none | Rules and data tests without any real project |

Vite loads `.env.local` in every mode, then `.env.quota.local` on top in `--mode quota`, so the quota file only needs the values that change.

Both env files are git-ignored. Never commit them, and never print the App Check debug token.

## App Check debug token (both projects)

App Check debug mode is one switch for the whole page, so the same debug token is used for every Firebase app on it. Register the token from `VITE_APPCHECK_DEBUG_TOKEN` in **each** project you call:

Firebase console → *project* → App Check → Apps → your web app → ⋮ → Manage debug tokens → Add.

A `403` from `content-firebaseappcheck.googleapis.com/.../projects/<id>` means the token is not registered in project `<id>`.

## One-time setup to run the whole app on the credits project

Sign in to the Firebase console **with the credits account**, open `fbailogic26vrt-3061`, then:

1. **Firestore:** Build → Firestore Database → Create database (production mode, any region).
2. **Authentication:** Build → Authentication → Get started, then enable **Anonymous** (guest), **Google** and **Email link**. `localhost` is in Authorized domains by default.
3. **App Check:** the debug token is already registered there (done Nov 20). Check it is listed.
4. **Rules and indexes** from the CLI, signed in as the credits account (see below):

   ```powershell
   pnpm deploy:rules:credits
   ```

5. (Historical) The previous app ran with `pnpm dev:credits` at `http://localhost:5174`; that script is gone.

Without step 1 and 2, guest sign-in hangs on "Opening your workspace…".

## Firebase CLI with two accounts

Keep your own account as the CLI default and add the credits account beside it. Nothing has to be replaced.

```powershell
npx -y firebase-tools@latest login:add
```

```powershell
npx -y firebase-tools@latest login:list
```

Then either pick the account per command:

```powershell
npx -y firebase-tools@latest deploy --only firestore:rules,firestore:indexes --project credits --account <credits-account-email>
```

or switch the default for this folder while you work on the credits project, and switch back after:

```powershell
npx -y firebase-tools@latest login:use <credits-account-email>
```

```powershell
npx -y firebase-tools@latest login:use <your-own-email>
```

`--project own` / `--project credits` come from `.firebaserc`. A permission error on deploy almost always means the CLI account does not match the project.

## If a new credits account arrives (Sprint 3)

The new project gets a new id. Update:

1. `.firebaserc` → the `credits` alias.
2. `.env.quota.local` → the five `VITE_FIREBASE_*` values from the new web app's config.
3. `apps/app/.env.local` → the five `VITE_QUOTA_FIREBASE_*` values (same config).
4. Register the debug token in the new project, then repeat the one-time setup above.

The full checklist is also on Linear MD-269.
