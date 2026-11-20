# Learning OS: Testing Strategy

**Date:** 2026-11-19 · **Related:** [System design](architecture/system-design.md)

Goal: with one builder and 11 days, spend test effort where a bug would break the demo, corrupt study data, or leak data across workspaces. Model output is non-deterministic, so logic is tested with fake models and model quality is measured separately as evaluations.

## 1. Pyramid for this project

```
          /  E2E (Playwright): 6 journeys            \     slow, run before each deploy
        /  Integration: rules, sync, pack pipeline     \   emulator + fake models
      /  Unit: kernel, schemas, learner model, utilities \ fast, run on every save
   ───────────────────────────────────────────────────────
   Evaluations (separate track): grading, handwriting, pack quality → Hybrid Lab
```

## 2. What to test, by area

| Area | Type | What | Target |
|---|---|---|---|
| Kernel router | Unit, table-driven | Every routing rule × environment (online/offline, model ready/not, policy, budget, size, needs) | 100% of rule table rows |
| Kernel queue and limiter | Unit with fake timers | Backoff on 429/503, resume after reload, idempotency, single-runner lock | ≥ 90% lines |
| Pack schema | Unit | Valid/invalid packs, version migration, stable IDs across versions | ≥ 95% lines |
| Learner model | Unit + property tests | Reducer correctness; replay is deterministic; merging two devices' events in any arrival order gives the same state | ≥ 95% lines |
| Chunking and checksums | Unit | Split/reassemble round-trip, 900 KB bound, corrupted chunk detected | 100% branches |
| SVG/Markdown sanitising | Unit | Scripts, event handlers, external refs stripped; valid diagrams preserved | Known-attack corpus passes |
| Firestore Security Rules | Integration (emulator, `@firebase/rules-unit-testing`) | Role × collection × operation matrix; invite join; cross-workspace denial; teacher can read summaries but not notes or raw events | 100% of matrix |
| Sync | Integration (emulator) | Offline writes flush once; second device converges; pack version swap | Key paths |
| Pack Builder pipeline | Integration with fake model adapter (recorded fixtures) | Step checkpointing, resume, schema repair retry, failed section flagged | Key paths |
| Remote Config handling | Unit | Invalid fetched value falls back to bundled default | 100% of keys validated |
| UI components | Component tests (Vitest + Testing Library) | States of AI components: streaming, queued, fallback, error; keyboard use | Core components |
| Accessibility | Automated (axe in Playwright) + manual keyboard and screen-reader pass | No critical violations on the 8 main screens | 0 critical |
| End-to-end | Playwright, fake model adapter, emulator | The six journeys in §4 | All green before deploy |
| Real on-device model | Manual checklist on real hardware | Nano cannot run in CI | Before each milestone |
| Performance | Lighthouse + manual | PWA installable, shell loads offline, first on-device word within 3 s warm | Budgets met |

## 3. Handling non-deterministic model output

1. **Ports and adapters.** The Kernel talks to a `ModelAdapter` interface. Tests use a `FakeModelAdapter` returning recorded fixtures, so logic tests are deterministic and need no network or model.
2. **Contract checks, not exact strings.** Assertions are on structure (schema-valid JSON, score within range, hint doesn't contain the final answer), never on wording.
3. **Evaluations as a separate track (the Hybrid Lab).** A fixed, labelled corpus is run through the real models in the browser:

| Evaluation | Metric | Pass threshold |
|---|---|---|
| On-device rubric grading vs cloud | Agreement within 1 mark | ≥ 80% |
| Handwriting reading | Steps read correctly | ≥ 85% |
| Hint ladder | Hints that reveal the final answer | 0% |
| Pack generation | Schema-valid on first attempt; teacher-rated usable questions | ≥ 90%; ≥ 80% |
| Dictation clean-up | Meaning preserved (cloud judge) | ≥ 95% |
| Routing | Calls that ran where the rule table says | 100% |

Results are saved as JSON and charted in the README. Thresholds that fail change the product (for example, send low-confidence grades to the cloud), not the test.

## 4. End-to-end journeys

1. **Teacher builds and publishes a pack** from a sample PDF, and a learner in the batch receives it.
2. **Learner studies offline:** go offline, explain, practise, get graded, review flashcards; go online; events sync; teacher dashboard updates.
3. **Snap & Solve:** photo → hints → worked solution; the mistake becomes a flashcard.
4. **Two devices:** study on both while offline, reconnect, states converge.
5. **Join by invite:** new user joins a workspace as learner and cannot open another workspace's pack by URL.
6. **No local model:** the same study flow completes through the cloud path, with the correct badges.

## 5. Example test cases

```ts
// Kernel routing: table-driven
test.each([
  [{ needs: ['tools.search'] }, { online: false }, { target: 'cloud', queued: true }],
  [{ privacy: 'device-only' },  { device: 'unavailable' }, { error: 'NEEDS_LOCAL_MODEL' }],
  [{ kind: 'explain' },         { online: false, device: 'ready' }, { target: 'device', mode: 'ONLY_ON_DEVICE' }],
  [{ kind: 'explain' },         { online: true,  device: 'ready' }, { target: 'device', mode: 'PREFER_ON_DEVICE' }],
  [{ kind: 'grade', tokens: 12000 }, { device: 'ready' }, { target: 'cloud' }],
])('route(%o, %o) → %o', (task, env, expected) => { /* ... */ });

// Learner model: merge is order-independent
fc.assert(fc.property(fc.array(eventArb), fc.array(eventArb), (a, b) =>
  deepEqual(replay(merge(a, b)), replay(merge(b, a)))));

// Rules: a teacher of workspace A cannot read workspace B
await assertFails(getDoc(doc(teacherA, 'workspaces/B/packs/p1')));
// Rules: a teacher reads progress summaries but not a learner's notes
await assertSucceeds(getDoc(doc(teacherA, 'workspaces/A/progress/u1_p1')));
await assertFails(getDoc(doc(teacherA, 'users/u1/notes/n1')));
```

## 6. Manual checklist on real hardware (before each milestone)

- Local model downloads with progress and survives a browser restart
- Airplane mode: explain, grade, hints all return with an "on-device" badge
- Image input: photo of a printed question, and a handwritten page
- Installed PWA opens offline and syncs on reconnect
- Light and dark themes; phone, tablet and desktop widths
- Keyboard-only pass through study and pack review

## 7. Release gates

| Gate | Checks |
|---|---|
| Every commit | Typecheck, lint, unit tests |
| Before merge to main | Rules tests, integration tests |
| Before deploy | E2E journeys, axe scan, secret scan |
| Before submission | Manual hardware checklist, Hybrid Lab run, fresh-clone setup from the README |

## 8. Deliberately not tested

- Exact model wording, and Firebase or SDK internals
- Visual regression snapshots (too costly for the timeline; replaced by a manual theme and breakpoint pass)
- Load testing (free-quota headroom is calculated in the system design instead)
- Android UI automation (manual on device if the Android app ships)

## 9. Gaps and risks

- CI cannot run the real on-device model, so regressions in Nano behaviour are caught only by the manual checklist and the Hybrid Lab.
- Fake-model fixtures can drift from real output; refresh them whenever prompts change.
- Free-tier rate limits make cloud evaluations slow; keep the corpus small (≈ 40 answers, 15 handwritten pages, 3 source documents).
