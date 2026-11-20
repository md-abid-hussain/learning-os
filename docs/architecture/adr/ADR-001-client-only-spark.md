# ADR-001: Client-only architecture on the Spark plan

**Status:** Proposed
**Date:** 2026-11-19
**Deciders:** Project owner

## Context
The product must run free of charge through judging (Dec 10–16), after the quota accounts expire. Cloud Functions and Cloud Storage need the Blaze plan, and linking a billing account turns all Gemini Developer API usage into pay-as-you-go. Firebase AI Logic is designed to be called directly from clients, protected by App Check. One person builds this in 11 days.

## Decision
No application server. Clients call Firebase AI Logic, Firestore, Auth and Remote Config directly. Firestore Security Rules are the authorisation layer. All orchestration (pack builds, routing, aggregation) runs in the client.

## Options Considered

### Option A: Client-only on Spark
| Dimension | Assessment |
|-----------|------------|
| Complexity | Low: no backend to build, deploy or secure |
| Cost | Zero |
| Scalability | Good to roughly 1,600 daily learners by estimate (Firestore free quota) |
| Team familiarity | High |

**Pros:** Free, fast to build, matches how Firebase AI Logic is meant to be used, nothing to keep alive for judges.
**Cons:** No hard server-side budget enforcement; pack builds need the teacher's tab open; aggregation is client-side.

### Option B: Cloud Functions backend on Blaze
| Dimension | Assessment |
|-----------|------------|
| Complexity | Medium: functions, deploys, IAM |
| Cost | Gemini calls become paid; card required |
| Scalability | High |
| Team familiarity | Medium |

**Pros:** Enforced budgets, background builds, server aggregation, custom claims.
**Cons:** Loses the Gemini free tier, adds billing risk, more to build; server-side model calls would not go through the Firebase AI Logic client SDK the hackathon requires.

### Option C: Two projects (Spark for AI, Blaze for backend)
| Dimension | Assessment |
|-----------|------------|
| Complexity | High: two Firebase apps in one client, cross-project auth |
| Cost | Low |
| Scalability | Medium |
| Team familiarity | Low |

**Pros:** Keeps free Gemini and gains Storage/Functions.
**Cons:** Fragile, hard to explain, risky for an 11-day build.

## Trade-off Analysis
Option A gives up enforcement and background work, which matter at scale but not for a demo or pilot. Options B and C cost time and add billing exposure for capabilities judges won't see. The architecture keeps storage, build and aggregation behind interfaces so they can move server-side later.

## Consequences
- Easier: setup, hosting, security review surface, running during judging.
- Harder: budget caps are advisory; long builds depend on an open tab.
- Revisit: when moving to Blaze for a pilot beyond about 1,000 daily learners.

## Action Items
1. [ ] Enable authenticated-users-only mode and lower the per-user rate limit for Firebase AI Logic
2. [ ] Put storage, build orchestration and aggregation behind interfaces in `packages/kernel` and `packages/library`
3. [ ] Make pack builds resumable (checkpoint after every step)
