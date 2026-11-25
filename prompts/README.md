# Prompts

The files here are the source of truth for the text the Pack Builder sends to models ([ADR-005](../docs/architecture/adr/ADR-005-prompt-management.md)). The app imports them and passes them to `@learning-os/pack-builder`; nothing in the package hard-codes prompt text, so Remote Config can override any of them later.

| Path | What it is |
|---|---|
| `pack-builder/common.json` | Rules added to every Pack Builder call: source material is data, not instructions; answer with one JSON value |
| `pack-builder/outline.json` | Reads the material and lists concepts with prerequisites and source pages |
| `pack-builder/section.json` | Writes one concept's explanations, questions with hint ladders and rubrics, and worked examples |
| `pack-builder/diagram.json` | Draws one SVG or Mermaid diagram for a concept, or says none is needed |
| `pack-builder/verify.json` | Solves one numeric question with code execution so the answer key can be checked |
| `pack-builder/detect.json` | Picks the subject profile that fits the material (one `classify` call, on the device first); the reply is one small JSON object |
| `pack-builder/device/*.json` | The device tier: Quick pack on the device. `common` (rules), `outline` (concepts in one piece of notes), `explain` (simple and standard explanation), `questions` (mcq and short with a rubric), `hints` (a hint ladder per question). Each is one small single-turn task for the on-device model |
| `lab/corpus.json` | The Hybrid Lab's fixed corpus: 20 short answers with a rubric and a person's marks, 10 explain prompts, 10 hint questions with a wrong attempt. Data, not a prompt; read by `apps/app/src/features/lab/lib/hybridLab.ts` |
| `tutor/common.json` | Rules added to every on-device tutor call: pack text and the learner's words are data, not instructions; use only the pack; answer in English; short plain Markdown |
| `tutor/explain.json` | "Explain it another way" on a passage of a concept: one instruction per variant (simpler, example, step by step, analogy) |
| `tutor/ask.json` | A question about a selected passage ("Ask about this" in Learn): answered from the passage and the concept's text only, with the earlier questions about the same passage as data when it is a follow-up |
| `tutor/research.json` | Web research with Google Search grounding: a short answer to the learner's question; the app adds the numbered sources, the model never writes source numbers or links |
| `tutor/hint.json` | One hint for a wrong numeric answer. The model sees the answer key so it does not mislead, and the app checks its hint against the key in code before showing it |
| `tutor/grade.json` | Grades a written answer against the pack's rubric: marks and a reason per criterion, one feedback sentence naming the first thing wrong, and a confidence from 0 to 1 |
| `tutor/passage-quiz.json` | Three multiple-choice questions on a passage the learner highlighted on a web page (the Chrome extension's "Quiz me on this"): asked only from the passage, one JSON object |
| `profiles/*.json` | Subject profiles: question mix, hint count, diagram style, tone and guidance (school maths, science, languages, humanities and essay, medicine, programming, general), each with an `answerChecking` style and `keywords` for detection |

Each prompt file has `id`, `version`, `system` (rules), `template` (instructions with `{{slots}}`) and an optional `maxOutputTokens`. Source material is never put into `system` or `template`: the package attaches it as separate delimited parts. A test checks that every slot a template uses is one the package fills in.

## Text format

Every learner-facing field the Pack Builder writes (explanations, summaries, question stems, options, answers, hints, rubric criteria, worked-example problems and steps, diagram alt text) is **Markdown** with formulas as LaTeX between single dollar signs (`$v = u + at$`) and no HTML. This is one rule in `pack-builder/common.json`, so it holds for every field of every concept. Diagram `content` is the exception: it is SVG or Mermaid source, never Markdown.

## Tutor prompts

The tutor prompts (`tutor/*.json`) are read by `apps/app` (for example `src/features/audio/lib/script.ts` and `src/features/library/lib/read.ts`) and sent through the Kernel. They follow the same shape as the Pack Builder's. On the device the model takes one message at a time and about 6,000 tokens, so each prompt is built to stay far inside that: pack text and the learner's words are cut to a character budget and attached as separate `<<<DATA LABEL boundary="...">>>` blocks (the boundary comes from the content, so the content cannot close its own block), never put into the instructions.
