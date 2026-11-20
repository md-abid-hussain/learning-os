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
