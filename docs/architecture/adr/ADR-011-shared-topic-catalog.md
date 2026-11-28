# ADR-011: A shared topic catalog in Firestore, written once and reused by everyone

**Status:** Accepted
**Date:** 2026-11-27
**Deciders:** Project owner (decision D2 in the [agent rework plan](../../redesign/2026-11-27-agent-rework-plan.md))

## Context
Every learner who adds "Software testing" or "Algebra" builds the same units again: about 15 cloud calls a unit, minutes of waiting, and the same text each time (complaint C6). The owner asked that learners pick the topics they want, that only what is missing is written, and that what is written is stored and reused. There is no server ([ADR-001](ADR-001-client-only-spark.md)): whatever is shared has to be written by the learner's own device, guarded by Firestore security rules alone, and the owner tests and demos as a guest, so guests have to be able to both read and add.

## Decision
- **The unit of reuse is the topic** (one concept: its explanations, questions, worked examples, key points and diagram, in the Pack Builder's section format), not the unit or the course. A unit's pack is assembled on the device from topic blocks, some from the catalog and some newly written, so including or excluding topics works.
- **`catalog/{key}`** holds one topic. The key is `subjectKey~titleKey~level~language`: the subject and the topic title normalised (case, accents, punctuation and spacing ignored; a title with no Latin letters gets a hash), a level (`beginner`, `intermediate`, `advanced`) and a language code. The topic's JSON is one string field (`body`, at most 200,000 characters; 10 to 40 KB expected), so the rules can bound its size.
- **`catalogIndex/{subjectKey}`** lists every key of a subject with its title, so the topic picker learns what is "Ready now" with one read. **`catalogQuota/{uid}`** counts a person's topics for the current UTC day. **`catalog/{key}/reports/{uid}`** is a report button: one report per person per topic.
- **Rules:**
  - Any signed-in user, guests included, reads a topic or an index **by key**; nobody lists the catalog.
  - A topic is **created once and never updated or deleted** by a client. On create the rules check the schema, the key against the document's own fields, the size, `builtBy == request.auth.uid` and server time.
  - The same batch must add **exactly one** index entry (its real title, in its own subject) and raise the publisher's daily count by **exactly one**, up to **200 a day**. Each of the three writes checks the others with `getAfter`, so an index cannot list a topic that does not exist, a count cannot be bumped or reset without a new topic, and two topics cannot share one count. The index and the count are never deleted.
  - Every rule has an emulator test (`tests/rules/catalog.rules.test.ts`) that fails without it.
- **Privacy** (claim `privacy-stance`: original source files stay on the uploader's device): only topics written from a course outline, a study brief or the web are published. `origin` records which, and the rules refuse any other value. A topic built from the learner's own files or library sources is never published: the device decides this before it writes, and the published body carries only the concept's own title, summary, section and diagram.
- **Readers do not trust entries.** The device validates every entry with the schema (`CatalogEntryDocSchema`, then the Pack Builder's section schema and diagram sanitiser on the body) and checks the key before it uses it; anything that fails is treated as missing and written as before.
- **Matching** is by exact key first. Fuzzy matching (the agent's `search_catalog` maps "Black-box testing" onto "Black box testing techniques") comes later and may be cut.
- **Catalog courses** (added Nov 28): `catalogCourses/{subjectKey~level~language}` holds a course outline others can start from: its units and their topic titles, no content. It is created once and never changed, together with one more on the publisher's daily course count (`catalogCourseQuota/{uid}`, 20 a day). Any signed-in user reads it, and searches by subject or by one word of its title (`words`), at most 50 a query. "N of M units ready" is worked out on the device: a unit is ready when every topic is in the topic catalog now. Only outlines from the web (a goal researched online, a public page) are published; a syllabus the learner pasted or uploaded is not. "Use and pick topics" opens it in New course's topic picker (`/course/new?catalog=<key>`).
- **Who may publish:** any signed-in user, including guests (D2, option a). Signing up is not required.

## Options Considered

### Option A: Topic documents with an index and a daily count (chosen)
| Dimension | Assessment |
|-----------|------------|
| Complexity | Medium: three collections whose rules check each other in one batch |
| Cost | Free tier. A new course costs one index read per subject; a built unit reads one document per ready topic instead of about 15 cloud calls; publishing a topic is 3 writes |
| Scalability | An index takes up to 2,500 topics per subject; with long or non-Latin titles the 1 MiB document limit is reached sooner, and then that subject takes no more topics (a follow-up shards the index). A hot subject's index takes about one write a second |
| Team familiarity | High: the same patterns as the pack store's rules |

**Pros:** works with no server; include and exclude per topic; one read shows what is ready; abuse is bounded per person and every entry is immutable and attributable.
**Cons:** a determined attacker can create many anonymous accounts, each with its own daily cap (App Check and the report button are the defences); a wrong topic stays until the owner removes it in the console.

### Option B: Share whole unit packs
| Dimension | Assessment |
|-----------|------------|
| Complexity | Low |
| Cost | Same reads, fewer writes |
| Scalability | Fine |
| Team familiarity | High |

**Pros:** simplest. **Cons:** reuse only when two people pick exactly the same topics for a unit, so excluding or adding one topic means a full rebuild. Rejected: it does not deliver C6.

### Option C: Publishing only for signed-up accounts (D2, option b)
**Pros:** harder to abuse. **Cons:** guest builds, which is how the owner tests and demos, would never be shared. Rejected by the owner.

## Trade-off Analysis
Reuse per topic is what makes the topic picker honest ("Ready now" or "Will be written") and what saves cloud calls. Without a server, the rules have to carry every guarantee, so each write is tied to the others in its batch. The remaining risk is abuse through many anonymous accounts, which a client-only design cannot rule out; it is bounded by the per-person daily cap, immutability, size limits, App Check and reports.

## Consequences
- **Capacity** (claim `firestore-limits-capacity`): the catalog adds reads and writes when someone creates a course or builds a unit, not in daily study, so the per-learner estimate for a study day in [system-design §4.1](../system-design.md) stands. A building day costs more: 3 writes and 1 read per newly written topic (about 120 writes for a 40-topic course), and one read per reused topic. Abuse through many anonymous accounts is bounded per account (200 topics, 600 writes a day), not per project. A topic read replaces about 15 cloud calls for the unit it belongs to. Stored topics count against the 1 GiB: at about 40 KB each, 1,000 topics are about 40 MB.
- The rules and indexes have to be deployed before the catalog works on a project; until then lookups find nothing and builds run as before.
- Removing a bad topic is a console step for the owner: remove its index entry too. Reports are read there too.
- The key is permanent once published: the first writer of a key wins, and an entry that fails the device's checks blocks its key until the owner removes it.
- The topic picker, the builder's catalog provider and the agent's `search_catalog` tool all read through `apps/app/src/catalog/`.

## Action Items
1. [x] Schemas in `packages/schema` (`docs.ts`: catalog documents and keys; `course.ts`: `included`, `known` and `catalogKey` on unit topics).
2. [x] Rules and emulator tests; security-rules audit.
3. [x] Client store in `apps/app/src/catalog/` (lookup, publish, report).
4. [ ] Topic picker shows "Ready now" or "Will be written".
5. [ ] The builder looks topics up before writing and publishes shareable ones after.
6. [ ] The agent's `search_catalog` for fuzzy matches (may be cut).
