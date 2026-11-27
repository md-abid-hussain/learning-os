# ADR-008: Speech input for smart dictation

**Status:** Accepted (2026-11-20)
**Date:** 2026-11-19
**Deciders:** Project owner

## Context
Smart dictation turns speech into clean, formatted text. It needs (1) a raw transcript and (2) a clean-up pass. The hackathon requires that the app's AI inference runs through Firebase AI Logic. Firebase hybrid inference does not support audio input on-device; audio falls back to the cloud. Browsers and Android provide built-in speech recognition as an input method.

## Decision
One `Dictation` service:
- **Short dictation (default):** the recording is transcribed by cloud Gemini through Firebase AI Logic; the Kernel cleans it up on-device through Firebase AI Logic, using the pack's vocabulary. Dictation therefore needs a connection.
- **Long recordings:** cloud Gemini (audio input) transcribes and cleans in one call.
- **Optional, off by default:** the platform's speech input can supply the raw words, which would let short dictation work offline. It stays off behind a Remote Config switch unless the hackathon organisers confirm that it is allowed.

## Options Considered

### Option A: Platform speech input + on-device clean-up
| Dimension | Assessment |
|-----------|------------|
| Complexity | Low |
| Cost | Zero |
| Scalability | Per-device, no server load |
| Team familiarity | High |

**Pros:** Instant, free, streaming; the AI step that adds value is on-device via the SDK.
**Cons:** Recognition quality and offline support vary by platform; rules interpretation needs confirming.

### Option B: Cloud Gemini audio transcription only
| Dimension | Assessment |
|-----------|------------|
| Complexity | Low |
| Cost | Free tier, counts against rate limits |
| Scalability | Limited by cloud quota |
| Team familiarity | High |

**Pros:** Clearly within the rules; strong accuracy with technical terms.
**Cons:** Needs network; slower; not streaming.

### Option C: Bundle a separate on-device speech model
| Dimension | Assessment |
|-----------|------------|
| Complexity | High |
| Cost | Large download |
| Scalability | n/a |
| Team familiarity | Low |

**Pros:** Fully offline and consistent.
**Cons:** A model outside Firebase AI Logic, which the rules exclude.

## Trade-off Analysis
Option A gives the best experience and works offline, but it depends on how the organisers read the rule that all AI inference goes through Firebase AI Logic. Option B is clearly within that rule, so it is the default for a judged submission; the valuable AI step, the clean-up, still runs on-device. Option A is kept as a switch. Option C is ruled out by the hackathon rules.

## Consequences
- Easier: dictation in every text field through one service.
- Harder: short dictation doesn't work offline by default, so the field needs a clear offline state.
- Revisit: if Firebase hybrid inference adds on-device audio input.

## Action Items
1. [ ] Optional: ask in the hackathon Discord whether platform speech input is acceptable for the raw transcript
2. [ ] `Dictation` service with cloud transcription as the default and a Remote Config switch, off by default, for platform speech input
3. [ ] Clean-up prompt with pack vocabulary injection and command detection (enum output)

## Amendment (2026-11-28): live words in the box, never sent by the mic
**Why:** the owner's guest test (agent rework plan, C2): nothing appeared in the box while speaking, and the mic sent the question by itself.

**Tried first: the Live API.** Firebase AI Logic's `getLiveGenerativeModel` with `inputAudioTranscription` (`@firebase/ai` 3.1.0). The socket is refused with close code 1008, "Firebase App Check token is invalid". The SDK's Live socket URL carries only the API key and no App Check token, and App Check is enforced on AI Logic for this project. Turning enforcement off would weaken every call, so the Live API is not used.

**Decision:**
- **Live pieces.** While recording, a second recorder on the same microphone cuts the speech into pieces of about 4 s. Each piece is a whole audio file.
- **Through the Kernel.** Each piece is transcribed through the Kernel as task kind `live.transcribe`: cloud only, interactive, on the fast cloud model, never queued, and traced like any other call.
- **In order, into the box.** Words go into the box in order as pieces come back. In practice they appear about 3 s after each piece is spoken.
- **On stop.** The live text is tidied by the usual clean-up step (device first) and stays in the box to edit.
- **Fallback.** If any piece failed, or live pieces couldn't run (offline, device-only), the whole recording is transcribed with `transcribe` instead, as before. The result still fills the box.
- **The mic never submits.** The learner sends with Ask or Enter. `MicButton` takes a `field` (the box's value and setter) and writes into it. Screens that only add words to an answer (Practice, Teach-back) keep `onText`.

**Consequences:**
- About one cloud call per 4 s of speech while recording.
- Offline, it behaves exactly as before: the recording waits in the queue.
- A word cut at a piece boundary can be garbled in the live text. The tidy on stop usually repairs it.
