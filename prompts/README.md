# Prompts

The files here are the source of truth for the text the Pack Builder sends to models ([ADR-005](../docs/architecture/adr/ADR-005-prompt-management.md)). The app imports them and passes them to `@learning-os/pack-builder`; nothing in the package hard-codes prompt text, so Remote Config can override any of them later.

| Path | What it is |
|---|---|
| `pack-builder/common.json` | Rules added to every Pack Builder call: source material is data, not instructions; answer with one JSON value |
| `pack-builder/outline.json` | Reads the material and lists concepts with prerequisites and source pages |
| `pack-builder/section.json` | Writes one concept's explanations, questions with hint ladders and rubrics, and worked examples |
| `pack-builder/diagram.json` | Draws one SVG or Mermaid diagram for a concept, or says none is needed |
| `pack-builder/verify.json` | Solves one numeric question with code execution so the answer key can be checked |
| `profiles/*.json` | Subject profiles: question mix, hint count, diagram style, tone and guidance (school maths, medicine, programming) |

Each prompt file has `id`, `version`, `system` (rules), `template` (instructions with `{{slots}}`) and an optional `maxOutputTokens`. Source material is never put into `system` or `template`: the package attaches it as separate delimited parts. A test checks that every slot a template uses is one the package fills in.
