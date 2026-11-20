# ADR-010: In-app agents run on the Kernel, with no agent framework

**Status:** Proposed
**Date:** 2026-11-20
**Deciders:** Project owner

## Context
Several features need a model to do more than answer once: the Pack Builder reads material, writes sections in parallel and checks answer keys with code; the Research feature searches and saves; a voice viva asks questions and records scores. The product runs on Firebase's free plan with no application server ([ADR-001](ADR-001-client-only-spark.md)), and every AI call goes through one Kernel built on the Firebase AI Logic SDK ([ADR-003](ADR-003-kernel-routing.md)). Function calling, code execution and search grounding exist only in the cloud models; the on-device model has no tools and no chat history. Learner and teacher material can contain text that tries to give the model instructions.

## Decision
- **No external agent framework.** The code that loops over model turns is a small function in the Kernel package (`runAgent`), built on Firebase AI Logic function calling. Every turn is a Kernel call, so it is routed, paced, retried and traced like any other call.
- **The agent runner is bounded.** The caller gives a system text, an allowlist of local tools (name, description, parameter schema, async handler), and limits: maximum steps, maximum tokens and an abort signal. A tool the model asks for that is not on the allowlist is refused and the refusal goes back to the model. A handler that throws returns its error to the model as the tool result. Every step is traced and reported through a callback.
- **No model output is executed.** The only code that runs is the handlers the caller wrote. The model's own code runs only in Google's code-execution sandbox, and its result comes back as data.
- **Agent turns run in the cloud.** Function calling does not exist on the device, so the router sends agent turns to the cloud and rejects them while offline instead of queueing a half-finished conversation.
- **The Pack Builder is a fixed pipeline, not a free loop.** Its steps (read, outline, sections in parallel, diagrams, answer checks, assemble) are written in code, are saved after each step, and resume after a closed tab. Only the answer check uses a tool (code execution).
- **On-device work is single-step "skills".** The on-device model has no tools and no chat, so explain, hint, grade, quiz and clean-up are one request with structured output, validated with a schema and repaired once.
- **Prompts are data** in the repository's `prompts/` folder ([ADR-005](ADR-005-prompt-management.md)). Source material is always passed as delimited data, never as instructions.

| Agent | Runs | Shape | Tools | Status |
|---|---|---|---|---|
| Pack Builder | Cloud (smart or deep) | Fixed pipeline, parallel sections | Code execution; search grounding later | Built (`packages/pack-builder`) |
| Tutor skills (explain, hint, grade, quiz, clean-up) | Device first | Single step, structured output | None | Not built |
| Solver | Device first, cloud for hard problems | Single step; cloud with code execution | Code execution | Not built |
| Planner | Device | Single step over inputs computed by `packages/learner-model` | None | Not built |
| Research | Cloud | Tool loop | Search grounding, save to library after the learner confirms | Not built |
| Command router | Device | Single-step classification into one app command | None; the app runs the command | Not built |
| Voice viva | Cloud, Live API | Live session with function calls | Next question, record score | Not built |
| Lab judge | Cloud | Single step per item | None | Not built |

## Options Considered

### Option A: A small agent runner in the Kernel
| Dimension | Assessment |
|-----------|------------|
| Complexity | Low: one function and its tests |
| Cost | Free tier |
| Scalability | Each new agent is a prompt and a list of tools |
| Team familiarity | High: plain TypeScript |

**Pros:** Same routing, pacing, retry and traces as every other call; no server; works with the hybrid SDK; easy to test with a fake model; the allowlist and limits are visible in one place.
**Cons:** We write and maintain the loop; no ready-made memory or planning features.

### Option B: An agent framework (for example Genkit, LangChain or the ADK)
| Dimension | Assessment |
|-----------|------------|
| Complexity | Medium: another abstraction over the SDK |
| Cost | Free tier, but most frameworks assume a server |
| Scalability | Good for large agent graphs |
| Team familiarity | Low |

**Pros:** Ready-made tool loops, tracing and state.
**Cons:** Calls would bypass the Kernel, so the traces, the offline queue and the device-first routing would not apply; most run on a server, which this product does not have; a bigger bundle and another dependency to keep current.

### Option C: A free-running agent loop for the Pack Builder
| Dimension | Assessment |
|-----------|------------|
| Complexity | Medium: the model chooses the next step |
| Cost | Unpredictable: more calls, more tokens |
| Scalability | Hard to bound; hard to resume |
| Team familiarity | Medium |

**Pros:** Flexible; may recover from odd material on its own.
**Cons:** A fixed pipeline gives the same steps every time, a predictable number of calls, a checkpoint after each step and a clear report of what ran; the quality problems we expect are in the content of a step, not in choosing steps.

## Trade-off Analysis
The product's reason for one Kernel is that every call is routed, bounded and visible. A framework would give that up for features we do not need yet. A free loop for the Pack Builder would trade predictability and resumability, which a teacher waiting on a build needs, for flexibility the pipeline does not lack. Option A keeps the loop small and puts the safety rules (allowlist, limits, no execution of model output) where every agent inherits them.

## Consequences
- Easier: adding the Research agent and the voice viva, since they reuse the runner and its limits; testing agents with a fake model.
- Harder: agents work only online, so offline features must be single-step skills on the device; the runner needs to follow the SDK's function-calling API as it changes.
- Revisit: if the on-device model gains tools or chat, some cloud agents could move to the device; if the product gets a server, long builds could run there.

## Action Items
1. [x] `runAgent` in `packages/kernel`: allowlist, limits, step callback, tests with a fake model
2. [x] Pack Builder pipeline in `packages/pack-builder`, with checkpoint and resume
3. [ ] Research agent on the runner, with "save to library" confirmed by the learner
4. [ ] Voice viva on the Live API, with the same allowlist rules for its function calls
5. [ ] Tutor skills as single-step structured-output tasks on the device
