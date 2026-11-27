# Firebase projects and accounts

Learning OS runs against one of two Firebase projects. They belong to **two different Google accounts**, so both the app's config and the Firebase CLI login have to match the project you mean.

| Alias | Project | Google account | What it is for | Lifetime |
|---|---|---|---|---|
| `own` (also `default`) | `learning-os-ai` | The owner's own account | The real product: sign-in, Firestore, hosting, free Gemini models. Judges use this one. | Permanent |
| `credits` | `fb-ailogic26vrt-3333` | The second hackathon credits account (gcplab.me), from Nov 27, 2026 | Paid models, AI calls only (`VITE_QUOTA_*`) | About four days; the first one (`fbailogic26vrt-3061`) expired Nov 25 |

> **Nov 26, 2026:** the first credits project expired on Nov 25 and a new credits account arrives on Nov 27. The app keeps everything (sign-in, Firestore) on `learning-os-ai` and uses the credits project **only for AI calls**, in development. The previous web app (`apps/web`), `pnpm dev:credits` and `.env.quota.local` are gone.

## Using the new credits account (AI calls only, development)

1. **Web app:** sign in to the Firebase console with the credits account, open its project, then Project settings → General → Your apps → Add app → Web. Copy the config.
2. **AI Logic:** Build → AI Logic → Get started, and pick the Gemini Developer API.
3. **App Check:** register the web app with reCAPTCHA Enterprise, then add **the same debug token** you use for `learning-os-ai` (Apps → ⋮ → Manage debug tokens). It must be registered in **both** projects (see below).
4. **`apps/app/.env.local`:** put the config into the five `VITE_QUOTA_FIREBASE_*` values (`apps/app/.env.example` lists them). Add `VITE_QUOTA_ROUTE_ALL=1` to send every cloud class (fast, smart, tools, deep, speech) to the credits project; leave it empty to send only the deep tier.
5. **Run** `pnpm dev`. The route chip on a cloud result says "credits" and Lab → Usage lists each class's project and model. None of this is in a production build: it is guarded by `import.meta.env.DEV`.
6. **`.firebaserc`:** point the `credits` alias at the new project id (only needed for CLI commands against it).

With `VITE_QUOTA_ROUTE_ALL=1` the credits project is sent the same model names as the main one (Remote Config or the code defaults). If the credits account does not serve one of them, that class fails instead of falling back, so check Lab → Usage → Cloud routes first. If the deep model name is empty, the deep tier still stands in with the smart model on the main project, and the panel says so.

Anything that must survive judging (Dec 10–16) lives in `own`. Use `credits` only to try the paid models and to build demo content before it expires.

## Ways to run the app

| Command | App config | AI calls | Use it for |
|---|---|---|---|
| `pnpm dev` (the new app, `apps/app`, from port 5180) | `apps/app/.env.local` → `learning-os-ai` | Free models on `learning-os-ai`; deep tier (`gemini-4-argon`) on the credits project through a second, AI-only Firebase app (`VITE_QUOTA_FIREBASE_*`), or every cloud class there with `VITE_QUOTA_ROUTE_ALL=1` | Everyday work. Your data stays in your own project. |
| `pnpm dev` with `VITE_USE_EMULATORS=true` in `apps/app/.env.local` | Local emulators (start them with `pnpm firebase emulators:start --only auth,firestore`) | Fake / none | Rules and data tests without any real project |

Both env files are git-ignored. Never commit them, and never print the App Check debug token.

## App Check debug token (both projects)

App Check debug mode is one switch for the whole page, so the same debug token is used for every Firebase app on it. Register the token from `VITE_APPCHECK_DEBUG_TOKEN` in **each** project you call:

Firebase console → *project* → App Check → Apps → your web app → ⋮ → Manage debug tokens → Add.

A `403` from `content-firebaseappcheck.googleapis.com/.../projects/<id>` means the token is not registered in project `<id>`.

## Running the whole app on the credits project (old setup, not used now)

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

The checklist for a new credits account is in "Using the new credits account" above (and on Linear MD-269).
