# ADR-003: A Kernel routes every AI call

**Status:** Proposed
**Date:** 2026-11-19
**Deciders:** Project owner

## Context
The Firebase AI Logic SDK offers four inference modes and falls back automatically in the two "prefer" modes. The product also needs things the SDK doesn't decide: workspace privacy policy, per-platform token budgets and chunking, cloud budgets, queueing while offline, and a trace of where each call ran. Judges score how effectively hybrid inference is used.

## Decision
All apps call one service, `kernel.run(task)` / `kernel.stream(task)`. The Kernel applies an ordered rule table (system design §2.3) to pick a target and an SDK mode, then delegates to a pre-built model instance. It records a trace for every call. In the light-task case it uses `PREFER_ON_DEVICE` so the SDK's own fallback still applies.

## Options Considered

### Option A: Kernel with explicit rule table over SDK modes
| Dimension | Assessment |
|-----------|------------|
| Complexity | Medium |
| Cost | n/a |
| Scalability | New task kinds are one table entry |
| Team familiarity | High |

**Pros:** One place for policy, budgets, chunking, queueing and traces; testable without a model; makes hybrid behaviour visible.
**Cons:** More code than calling the SDK directly; must be kept in sync with SDK capabilities.

### Option B: Each feature picks an SDK mode itself
| Dimension | Assessment |
|-----------|------------|
| Complexity | Low at first, high later |
| Cost | n/a |
| Scalability | Poor: logic duplicated in 14 apps |
| Team familiarity | High |

**Pros:** Fastest start.
**Cons:** No shared traces, budgets or offline queue; inconsistent behaviour.

### Option C: `PREFER_ON_DEVICE` everywhere
| Dimension | Assessment |
|-----------|------------|
| Complexity | Lowest |
| Cost | Unpredictable cloud use |
| Scalability | n/a |
| Team familiarity | High |

**Pros:** Trivial.
**Cons:** Tools and chat don't fall back automatically; no privacy classes; weak hybrid story.

## Trade-off Analysis
Option A costs about a day and pays back in every app, in the cost meter and in the Hybrid Lab. Options B and C would undercut the Technological Implementation score, and the cost meter depends on traces.

## Consequences
- Easier: adding apps, measuring savings, changing policy through Remote Config.
- Harder: Kernel must track SDK and platform limits (web ~9K tokens, Android 4K).
- Revisit: when the SDK adds on-device chat or tools, relax rule 1.

## Action Items
1. [ ] Implement the router as a pure function `route(task, env) → decision` with table-driven tests
2. [ ] Model adapters behind an interface (real SDK, fake for tests)
3. [ ] Trace schema and `usage` aggregation

## Addendum: runtime start switches
Where each kind of task starts (device or cloud) can be switched at runtime, over the table in `packages/kernel/src/policy.ts`. Layers, strongest first: a developer's choice in this browser (Device page, developer panel; kept in `localStorage`), Remote Config (`start_overrides`, a JSON object of kind to `device` or `cloud`), then the table. Remote Config also carries the cloud model names (`model_cloud_*`). Every value is validated and a bad or missing one falls back to the layer below, finally to the code default.

Hard limits hold in every layer, and again in the router: a kind marked `staysOnDevice` is never sent to the cloud; a kind the device cannot do (chat, agent, research, the PDF pack steps, diagrams, numeric checks) is never sent to the device; a task's own needs (a PDF, tools) still force the cloud; a device-only workspace or task stays on the device; and offline, or with the cloud allowance used up, a kind switched to the cloud runs on the device. The same holds when a cloud call fails for good (sign-in or App Check refused, quota, a server error, the network, still busy after the retries): a task the Kernel itself sent to the cloud, that the device could run offline, runs once on the device, with the trace showing `reason: cloud-failed`, the planned target (cloud) and the failure class (`cloudError`), and the caller told through `onWait` (`fallback`). It never applies to a kind the device cannot do, a task whose needs force the cloud, a device-only task, a move the learner asked for (`escalation`), or a run that already showed text, and a failing device run is not tried again. For that reason a slow device sends interactive work to the cloud as `ONLY_IN_CLOUD`: the SDK's own silent fallback to the device (`PREFER_IN_CLOUD`) could leave the learner waiting most of a minute with no progress text, and the Kernel's fallback answers at once and says so. A cloud call that the Kernel could answer on the device instead is also bounded: no first word within 20 s counts as a cloud failure (`cloudError: timeout`), and its retry allowance is one more try waiting at most 4 s, so the fallback comes while the learner is still there. Cloud-only tasks keep the full retry allowance and no timer. A switch to the cloud is a preference, not a need, so it never queues. A cloud kind switched to the device takes the ordinary on-device limits and does not move to the cloud on its own, so a switch tests the device honestly. Traces record who switched a kind (`startOverride`). The template is `remoteconfig.template.json`; only the owner deploys it.

## Addendum: a device that will not start (2026-11-26)
Chrome's Prompt API can refuse to start a model session ("The device is unable to create a session to run the model"), usually because another tab or window is using the model. The Kernel waits 1.5 s and tries the device once more (only before any text has reached the person). If it fails again, the task may move to the cloud on the same terms as `escalated-no-first-word`: the kind must be one that may move for a missing first word, the workspace and the task must not be device-only, the person must be online, and the cloud allowance must not be used up. The trace then says `escalated-device-start` and the screen says "The model on this device could not start, so the cloud answered." Where it may not move, the person gets one plain sentence ("The model on this device could not start. Try again in a moment.") and the cloud is not called. A device that fails to start is never retried more than once, and a device run that fails any other way is untouched.

A switch to "Device" for a kind that already starts on the device is not an override (it changes nothing about where the task starts and is dropped by `resolveStarts`), but it is a pin: `Env.pinnedToDevice` carries those kinds, and the slow-device rule (rule 6) does not send a pinned kind to the cloud, the same as the Route sheet's "device" choice. Before this, setting Teach-back to Device on a device measured as slow still said "Checked in the cloud: this device has been slow to answer". Hard limits are unchanged.

## Addendum: cloud thinking cap
A task that writes long text from material it is given (the audio scripts) sets `thinking: "low"` and a larger `cloudMaxOutputTokens`. The Kernel passes `thinking` to the adapter on every run that can reach the cloud (not `ONLY_ON_DEVICE`), the adapter sends it as the model's thinking level, and the on-device model ignores it. Reason: the cloud model's thinking counts against the output limit, and a whole-unit overview script used all of it before the first word (`MAX_TOKENS`). Only `low` is offered: the current model rejects `minimal`.

## Addendum: which device-first kinds move for a missing first word
A device-first kind moves to the cloud when the device gives no first word in time (30 s, three times that for a structured answer) if its `escalatesOn` lists `no-first-word`: explanations, hints, quizzes, grading, teach-back, the tutor, visuals, flashcards, the course draft from a syllabus (`syllabus.parse`) and the others on the default list. It does not for kinds that must wait on the device or are skipped when it is busy: the optional source digest, search re-ranking, the omnibar intent, chat summaries, Home suggestions and the device-only kinds. A device-only task or workspace never moves.
