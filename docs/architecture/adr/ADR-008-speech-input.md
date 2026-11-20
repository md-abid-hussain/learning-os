# ADR-008: Speech input for smart dictation

**Status:** Proposed (needs organiser confirmation)
**Date:** 2026-11-19
**Deciders:** Project owner; hackathon organisers for the rules question

## Context
Smart dictation turns speech into clean, formatted text. It needs (1) a raw transcript and (2) a clean-up pass. The hackathon requires that the app's AI inference runs through Firebase AI Logic. Firebase hybrid inference does not support audio input on-device; audio falls back to the cloud. Browsers and Android provide built-in speech recognition as an input method.

## Decision
Two paths behind one `Dictation` service:
- **Short dictation (default):** the platform's speech input produces the raw transcript; the Kernel cleans it up on-device through Firebase AI Logic, using the pack's vocabulary. Works offline where the platform's recognition does.
- **Long or high-accuracy audio:** the recording is sent to cloud Gemini (audio input) through Firebase AI Logic, which transcribes and cleans in one call.

If organisers say platform speech input doesn't satisfy the rule, switch the default to the cloud path and keep on-device clean-up as the second stage.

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
Option A gives the best experience and the strongest on-device story, with Option B as both the long-audio path and the compliance fallback. Option C is ruled out by the hackathon rules.

## Consequences
- Easier: dictation in every text field through one service.
- Harder: handling platform differences in speech recognition.
- Revisit: if Firebase hybrid inference adds on-device audio input.

## Action Items
1. [ ] Ask in the hackathon Discord whether platform speech input is acceptable for the raw transcript
2. [ ] `Dictation` service with both paths and a Remote Config switch for the default
3. [ ] Clean-up prompt with pack vocabulary injection and command detection (enum output)
