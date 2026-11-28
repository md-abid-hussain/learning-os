# Learning OS: rules for every session

Read this before you start. What the product is and how it is built: [README](README.md), [docs/README.md](docs/README.md), [system design](docs/architecture/system-design.md), [decision records](docs/architecture/adr/), [screen specs](docs/design/screen-specs.md), [design system](docs/design/design-system.md).

## Hard rules

- Never deploy to the live Firebase project (`learning-os-ai`): no rules, hosting, indexes or Remote Config. A `--dry-run` compile is fine. Deploys are the owner's.
- Never commit secrets: `apps/app/.env.local`, App Check debug tokens, keys. Never print a real token in a command, a file or a report.
- Never enable billing, add a server (Functions, Storage), or call an AI model outside Firebase AI Logic. Every AI call from a screen goes through the Kernel in `packages/kernel`.
- Never force-push, skip hooks, or commit to `main` directly. Work on your own branch and merge through a pull request.
- Stay inside the paths your brief gives you. A small additive change to a shared contract (`packages/schema`, the Kernel's public types) is allowed when your task needs it: call it out in the pull request. Anything larger is a stop (see "When to stop").
- If you write or change wording that describes the product (README, docs, UI copy that states what the product does), use the `claimkeeper:claims` skill and keep it consistent with the tracked claims. You may not change what a tracked claim means. The claims tool reads the main checkout, so it cannot register places from your branch: list them in the pull request under "Claims to register" (claim id, file, exact wording). That list does not block your merge; the coordinator registers it afterwards.

## Commands

| What | Command |
|---|---|
| Install | `pnpm install` (commit `pnpm-lock.yaml` when dependencies change) |
| Unit tests, all packages | `pnpm test` |
| Types, all packages | `pnpm typecheck` |
| Web build | `pnpm build` |
| Rules tests (Firestore emulator) | `pnpm run test:rules` |

## Build session workflow

You own your task from start to merge. The coordinator session steps in only when you stop and report.

### 1. Build

Write tests with the code. Logic that merges, orders or replays data gets property tests. Pure packages keep the coverage thresholds in their `vitest.config.ts`.

### 2. Gate (green before the review and before merge)

`pnpm install --frozen-lockfile`, `pnpm test`, `pnpm typecheck`, plus `pnpm build` if `apps/app` changed and `pnpm run test:rules` if `firestore.rules`, `tests/rules` or `packages/schema/src/docs.ts` changed.

While GitHub Actions cannot start jobs (account billing, since Nov 28), the owner has asked for CI to run locally: `bash scripts/ci-local.sh` runs every step of `.github/workflows/app.yml` plus the full gate. Run it on the exact merged-with-main commit you will merge, paste its summary into the pull request, and treat `RESULT: PASS` as the passing check in section 4.

### 3. Review only what is risky, once, then fix

Reviews are the most expensive part of a session. Most pull requests do not need one.

**A review is required only when the pull request changes one of these:** `firestore.rules` or the document schemas; sign-in, tokens or App Check handling; sync, merge or replay logic (the learner model, the Firestore transport, the pack store); the Kernel's routing; or the code that grades answers and checks hints. For everything else (screens, components, styling, prompts, documentation, configuration) skip the review: the gate, plus one walk of the changed screens in the browser, is enough. Say in the pull request that no review was needed and why.

When a review is required, do one good one:

- **One review, by one fresh subagent**, covering every row below that applies in a single pass. Not one reviewer per skill, and not in your own context: give it the diff (`git diff origin/main...HEAD`), the design documents that govern the change and the checks below, and not your summary of the code. You wrote the code against your own understanding of it; a reader without that understanding finds what you cannot.
- Tell the reviewer to check the change **against the system design and decision records**, to verify each finding by reading the code, and to sort findings into the two groups below.
- **"Fix before merge" means only:** it loses or corrupts someone's data; it leaks data between people or workspaces, or exposes a secret; the main thing the pull request adds does not work; or it breaks a hard rule or contradicts a decision record.
- **Everything else is a follow-up** (polish, accessibility refinements, rare edge cases, hardening): file it, do not fix it now. A full accessibility pass happens once before submission; in an ordinary pull request, make what you add reachable by keyboard and labelled, and move on.
- Fix the "fix before merge" findings, run the gate, and merge. **No second review**, with one exception: if your fixes changed security rules, sign-in or token handling, or sync and merge logic by more than a few lines, run one more review limited to the diff of those fixes. Never a third.
- If a "fix before merge" finding cannot be fixed with a local change, stop and report (section 5).

What the one review covers, by what the change touches:

| The change touches | The review checks |
|---|---|
| Any code | `code-review` skill at medium effort on the diff |
| `packages/*` logic (schema, kernel, learner model, pack pipeline) | The system design section and decision record for that area; tests for failure paths (offline, partial sync, bad input), not only the happy path |
| `apps/app` screens and components | States and wording against the screen spec. You (not the reviewer) walk the changed screens once in the browser preview and read the console. If you touched `firebase.ts`, env handling or dev-only routes, build for production and confirm no dev-only code, emulator setting or debug token is in the output |
| `firestore.rules`, document schemas | `firebase-security-rules-auditor` once, on the final rules after your fixes (merge needs 4 of 5 or better and no major finding open). Every rule change has an emulator test that fails without it |
| Sign-in, tokens, App Check, anything a stranger can reach | The `security-review` checklist, inside the same review |
| AI calls, prompts, the Pack Builder, agents | Every call goes through the Kernel and Firebase AI Logic; tests use a fake model adapter (structure, not wording); the pull request states what ran against a real model and what did not |
| Product wording | `claimkeeper:claims` skill; no wording may contradict a tracked claim; new places listed under "Claims to register" |

Keeping usage down:

- Keep pull requests small: one feature slice, aiming for under about 1,500 changed lines not counting the lockfile and generated files. Review cost grows with the diff, so split a large task into pull requests you merge one after another.
- Run the gate twice per pull request, before the review and before the merge, not after every edit. While editing, run only the tests of the package you are changing.
- Search with grep and read files yourself; spawn a subagent only for the review.
- Do not end a turn just to say you are waiting. Keep reports to the final one.

### 4. Merge it yourself

Merge when all of these hold:

1. The gate is green on the final commit.
2. Every "fix before merge" finding from the review is fixed.
3. Your branch contains the latest `main`. Merge `origin/main` into it; if `pnpm-lock.yaml` conflicts, take either side, run `pnpm install`, and commit the result. Run the gate again afterwards.
4. The pull request's checks pass and its description says: what changed, what you ran, what you could not verify (for example a real model, a screen reader, a real device), what the review found, and the follow-ups you left.

Then squash-merge: `gh pr merge <number> --squash --match-head-commit <sha>`. Do not delete branches.

After merging: mark the task's Linear issue Done with the pull request link and create one Linear issue per follow-up, in the Learning OS project (team `MD`). If you have no Linear tools, list them in your final report instead.

### 5. When to stop and report instead of merging

- A "fix before merge" finding cannot be fixed with a small, local change, or the gate cannot be made green.
- The fix needs a product or design decision the documents do not settle. Say what the options are and which you recommend.
- You would have to change another session's area, redesign a shared contract, or resolve a conflict with `main` that is not mechanical.
- A tracked claim's meaning would change, or the change makes a published number untrue (capacity, limits, speed).
- Anything needs the live project, the Firebase console, a secret, billing, or the owner's own account.

### 6. Final report

End your last turn with: merged or stopped (and why), the pull request link, what was verified and how, what was not verified, and the follow-ups. Keep it short; the coordinator reads only the start.
