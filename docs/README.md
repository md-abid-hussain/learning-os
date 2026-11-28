# Learning OS documentation

## Using and running it

| Document | What it covers |
|---|---|
| [Setup](SETUP.md) | Run the app, connect Firebase, Chrome flags for the on-device model, the extension, emulators |
| [Features](FEATURES.md) | What the app and the extension do |
| [How it works](HOW-IT-WORKS.md) | The Kernel, inference modes and fallbacks, what runs where, measured numbers, limits |
| [Judges' tour](JUDGES.md) | Five minutes through hybrid inference in the hosted app |
| [Hackathon notes](HACKATHON.md) | Rules checklist, what was built when, tools and third-party code |
| [Firebase projects](dev/firebase-projects.md) | Which project is which, and the owner's console checklist |

## Design and architecture

| Document | What it covers |
|---|---|
| [System design](architecture/system-design.md) | Requirements, constraints, architecture, data model, Kernel routing, security, load estimates, feasibility, validation spikes |
| [Architecture decision records](architecture/adr/) | ADR-001 client-only on Spark · ADR-002 media storage · ADR-003 Kernel routing · ADR-004 event-sourced learner state · ADR-005 prompt management · ADR-006 diagrams as code · ADR-007 web stack · ADR-008 speech input · ADR-009 Realtime Database for live rooms · ADR-010 in-app agents |
| [Testing strategy](testing-strategy.md) | Test pyramid, model evaluations, end-to-end journeys, release gates |
| [Design foundations and design system](design/design-system.md) | Principles, information architecture, tokens, components, AI-state patterns, accessibility |
| [Screen specs](design/screen-specs.md) | Every screen, its states and wording |
| [Feature map](../design/feature-map.html) | Personas, journeys, features, build order, credits |
| [Redesign (Nov 23)](redesign/review.md) | Review of the first app, product spec, design direction and the build plan for `apps/app`; screen mockups in [redesign/mockups](redesign/mockups/README.md) |
| [Validation](validation/) | Measured numbers, device and subject evaluations, UX audits with screenshots |
| [Plan](../PLAN.md) | Product thesis, business model, schedule, submission checklist |
