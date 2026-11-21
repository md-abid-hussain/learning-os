# ADR-002: Store pack media as Firestore chunks

**Status:** Proposed
**Date:** 2026-11-19
**Deciders:** Project owner

## Context
Packs contain text, diagrams and audio lessons, and must sync to every member's device. Cloud Storage for Firebase requires the Blaze plan. Firestore documents are limited to 1 MiB, and the free quota is 1 GiB stored, 50K reads and 20K writes per day.

## Decision
Store all pack content, including media, as chunk documents under `packs/{pid}/versions/{v}/chunks/{c}`, each at most 900 KB. Diagrams are SVG text. Audio is encoded to Opus in the browser and stored as Firestore `Bytes`. Original source files are not uploaded: they stay on the uploader's device (OPFS), and only extracted outlines and metadata go to Firestore. Access goes through a `MediaStore` interface.

## Amendment (2026-11-21, MD-299): audio lessons sit beside the versions
A published version never changes, and audio lessons are made after a pack is published, so audio is **not** stored under `versions/{v}/chunks`. Each lesson is a document at `packs/{pid}/audio/{aid}` (concept, mode, transcript lines with start times, duration, size, checksum) with its audio as chunk documents at `packs/{pid}/audio/{aid}/chunks/{c}`: Opus in an Ogg file, each chunk at most 800 KB (the limit stays 900 KB), at most 8 chunks (about 40 minutes at the 24 kbit/s the app uses; a lesson is capped at 30 minutes). Staff create and delete lessons and chunks in one batch; a lesson is never edited; whoever can read the pack reads them. Text and diagram chunks are unchanged. Spike S5 measured about 0.9 MB for 5 minutes, so the "about 8 minutes at 32 kbps" estimate here is replaced by that figure.

## Options Considered

### Option A: Firestore chunks
| Dimension | Assessment |
|-----------|------------|
| Complexity | Medium: chunking, reassembly, checksums |
| Cost | Zero within free quota |
| Scalability | ~500 packs with audio in 1 GiB |
| Team familiarity | High |

**Pros:** Stays on Spark; same rules and offline model as the rest of the data; atomic versions.
**Cons:** Not built for binaries; each audio lesson costs 2–3 document reads; original files don't sync across devices.

### Option B: Cloud Storage on Blaze
| Dimension | Assessment |
|-----------|------------|
| Complexity | Low |
| Cost | Free tier exists, but Blaze makes Gemini calls paid |
| Scalability | High |
| Team familiarity | High |

**Pros:** Right tool for media; resumable uploads; CDN.
**Cons:** Requires billing; changes the Gemini cost model.

### Option C: Static media in Firebase Hosting
| Dimension | Assessment |
|-----------|------------|
| Complexity | Low |
| Cost | Zero |
| Scalability | Only for pre-built demo content |
| Team familiarity | High |

**Pros:** Simple for the three demo packs.
**Cons:** User-generated packs can't use it.

## Trade-off Analysis
Option A is slightly awkward but keeps the entire product free and uniform. Option C can supplement it for bundled demo packs so first load is instant. Option B is the right long-term answer once on Blaze, and the interface makes the swap contained.

## Consequences
- Easier: one sync path, one security model, no billing.
- Harder: audio size discipline (mono Opus ~32 kbps, lessons capped at ~8 minutes); teacher's source files live on one device.
- Revisit: on Blaze, or when packs need video.

## Action Items
1. [ ] Implement `MediaStore` with a Firestore-chunk backend and checksum verification
2. [ ] Spike S5: TTS output to Opus in the browser (WebCodecs or MediaRecorder)
3. [ ] Bundle demo-pack media in Hosting as a fast path
