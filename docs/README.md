# Learning OS documentation

## Using and running it

| Document | What it covers |
|---|---|
| [Setup](SETUP.md) | Run the app, connect Firebase, Chrome flags for the on-device model, the extension, emulators |
| [Features](FEATURES.md) | What the app and the extension do |
| [How it works](HOW-IT-WORKS.md) | The Kernel, inference modes and fallbacks, what runs where, measured numbers, limits |
| [Judges' tour](JUDGES.md) | Five minutes through hybrid inference |
| [Hackathon notes](HACKATHON.md) | Rules checklist, what was built when, tools and third-party code |

## Design and architecture

| Document | What it covers |
|---|---|
| [System design](architecture/system-design.md) | Requirements, constraints, architecture, data model, Kernel routing, security, load estimates, feasibility |
| [Architecture decision records](architecture/adr/) | ADR-001 client-only on Spark · ADR-002 media storage · ADR-003 Kernel routing · ADR-004 event-sourced learner state · ADR-005 prompt management · ADR-006 diagrams as code · ADR-007 web stack · ADR-008 speech input · ADR-009 Realtime Database for live rooms · ADR-010 in-app agents · ADR-011 shared topic catalog |
| [Testing strategy](testing-strategy.md) | Test pyramid, model evaluations, end-to-end journeys, release gates |
| [Design system](design/design-system.md) | Principles, information architecture, tokens, components, AI-state patterns, accessibility |
| [Screen specs](design/screen-specs.md) | Every screen, its states and wording |
| [Measurements](validation/measured-2026-11-25.md) | On-device speed and quality, with method and machine; the [Nov 23 test run](validation/test-run-2026-11-23.md) |
