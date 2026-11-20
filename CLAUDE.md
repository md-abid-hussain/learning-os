# Learning OS: rules for every session

Read this before you start. What the product is and how it is built: [PLAN.md](PLAN.md), [docs/README.md](docs/README.md), [system design](docs/architecture/system-design.md), [decision records](docs/architecture/adr/), [screen specs](docs/design/screen-specs.md), [design system](docs/design/design-system.md).

## Hard rules

- Never deploy to the live Firebase project (`learning-os-ai`): no rules, hosting, indexes or Remote Config. A `--dry-run` compile is fine. Deploys are the owner's.
- Never commit secrets: `apps/web/.env.local`, App Check debug tokens, keys. Never print a real token in a command, a file or a report.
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

### 2. Gate (must be green before every review and before merge)

`pnpm install --frozen-lockfile`, `pnpm test`, `pnpm typecheck`, plus `pnpm build` if `apps/web` changed and `pnpm run test:rules` if `firestore.rules`, `tests/rules` or `packages/schema/src/docs.ts` changed.

### 3. Review and fix, at most 3 cycles

One cycle is: review, fix every "fix before merge" finding, run the gate again.

- **The review runs in a fresh subagent, not in your own context.** Give it the diff (`git diff origin/main...HEAD`), the design documents that govern the change, and the checks below. Do not give it your summary of what the code does. You wrote the code against your own understanding of it; a reader without that understanding finds what you cannot.
- Tell the reviewer to check the change **against the system design and decision records**, not only for internal bugs, and to verify each finding by reading the code before keeping it.
- A finding is "fix before merge" when a user, a teacher or another package can hit it, when it breaks a hard rule, or when it contradicts the design. Everything else is a follow-up.
- Stop reviewing when a cycle returns no "fix before merge" finding.
- The third cycle is the last review. If it returns "fix before merge" findings and you fix every one with small, local changes and the gate is green, merge: there is no fourth review. Say in the pull request that the cycle 3 fixes were not re-reviewed and list them. Stop and report only if a cycle 3 finding cannot be fixed, or its fix is a redesign rather than a local change.

Which reviews to run, by what the change touches (run every row that applies):

| The change touches | Reviews to run each cycle |
|---|---|
| Any code | `code-review` skill at high effort on the diff |
| `packages/*` logic (schema, kernel, learner model, pack pipeline) | Check against the system design section and decision record for that area. Confirm tests cover failure paths (offline, partial sync, bad input), not only the happy path |
| `apps/web` screens and components | `design:accessibility-review` on the changed screens. Compare states and wording with the screen spec. Walk the changed screens in the browser preview in emulator mode and read the console. Build for production and confirm no dev-only code, emulator setting or debug token is in the output |
| `firestore.rules`, document schemas | `firebase-security-rules-auditor` on the final rules (re-run after every fix; merge needs 4 of 5 or better and no major finding open) and the `security-review` skill. Every rule change has an emulator test that fails without it |
| Sign-in, tokens, App Check, anything a stranger can reach | `security-review` skill |
| AI calls, prompts, the Pack Builder, agents | Confirm every call goes through the Kernel and Firebase AI Logic, read the `firebase-ai-logic-basics` skill for the API you use, test with a fake model adapter (structure, not wording), and state what was run against a real model and what was not |
| Product wording | `claimkeeper:claims` skill; no wording may contradict a tracked claim; new places listed under "Claims to register" |

### 4. Merge it yourself

Merge when all of these hold:

1. The gate is green on the final commit.
2. The last review cycle returned no "fix before merge" finding.
3. Your branch contains the latest `main`. Merge `origin/main` into it; if `pnpm-lock.yaml` conflicts, take either side, run `pnpm install`, and commit the result. Run the gate again afterwards.
4. The pull request's checks pass and its description says: what changed, what you ran, what you could not verify (for example a real model, a screen reader, a real device), the review cycles and what each found, and the follow-ups you left.

Then squash-merge: `gh pr merge <number> --squash --match-head-commit <sha>`. Do not delete branches.

After merging: mark the task's Linear issue Done with the pull request link and create one Linear issue per follow-up, in the Learning OS project (team `MD`). If you have no Linear tools, list them in your final report instead.

### 5. When to stop and report instead of merging

- A cycle 3 finding cannot be fixed with a small, local change, or the gate cannot be made green.
- The fix needs a product or design decision the documents do not settle. Say what the options are and which you recommend.
- You would have to change another session's area, redesign a shared contract, or resolve a conflict with `main` that is not mechanical.
- A tracked claim's meaning would change, or the change makes a published number untrue (capacity, limits, speed).
- Anything needs the live project, the Firebase console, a secret, billing, or the owner's own account.

### 6. Final report

End your last turn with: merged or stopped (and why), the pull request link, what was verified and how, what was not verified, and the follow-ups. Keep it short; the coordinator reads only the start.
