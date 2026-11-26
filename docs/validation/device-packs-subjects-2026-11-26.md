# Device quick packs from the subject syllabi, 2026-11-26

On-device Gemma only; no cloud call was made (every step of the device builder sets `privacy: "device-only"`, so the router cannot send it to the cloud). Source text: the "Syllabus" block of each file in [subjects/](subjects/). Pack files and two screenshots are in [device-packs/](device-packs/).

## How it was run, and what is not reachable

- The app has **no screen that builds a quick pack on the device**. The "Add your own notes, then Build pack" flow lived in the old web app, which was removed at cutover; nothing in `apps/app` calls `buildDevicePack` any more (`loadDevicePrompts` is defined and unused). I called the builder directly from a temporary dev-only module (not committed) with the app's own Kernel and prompts, then loaded each pack into the app's database and opened it in Learn and Practice in the shared dev Chrome (own tab, closed afterwards).
- The device tier writes **multiple-choice and short-answer questions only**: no diagrams, no numeric questions with a code check, no worked examples. So "diagrams draw" and "numeric answers with units" cannot be judged from device packs: they stay for the cloud build tomorrow.
- Law was built as the non-maths subject. Art history was not (law answers the same question).

## Results

| Subject | Build time | Concepts | Questions (multiple choice / short) | Left out (flagged) |
|---|---|---|---|---|
| Circuit analysis | 164 s | 8 | 13 (7 / 6) | 7: six written questions with no marking guide, one multiple choice whose answer was not an option |
| Structural analysis (run 2) | 196 s (run 1: 200 s) | 8 | 20 (7 / 13) | 6: four with no marking guide, two with the answer not an option |
| Cardiovascular physiology (run 2) | 114 s (run 1: 173 s) | 8 | 19 (6 / 13) | 2 (answer not an option) |
| Contract law | 164 s (first try failed with Chrome's `kErrorUnknown`; the retry worked) | 8 | 23 (8 / 15) | 0 |

Each build is about 24 to 25 on-device model runs, 2 to 3.5 minutes. The first physiology build had 0 flags and 23 questions; builds differ run to run.

## Checks

- **Maths and units render.** In Learn and Practice, formulas render as KaTeX/MathML with subscripts (V<sub>th</sub>, R<sub>th</sub>, I<sub>N</sub>), `\frac`, `\times`, `\text{…}` and `dV/dx = -w`; no raw dollar signs, no raw backslashes, no control characters, no KaTeX error on circuits, structures and law ([circuit Learn](device-packs/render-circuit-learn.jpg)). The LaTeX repair from #174/#186 held: no lost backslashes in any of the packs. Units such as kN·m and Ω were not produced: the device tier did not write any worked number with a unit (see below).
- **Diagrams.** Not applicable to the device tier (none are written).
- **Questions and answer keys.** Every multiple-choice answer is one of its options (the builder drops the rest, flagged). The questions are comprehension-level; see the quality issues below.
- **Hint leaks.** None: no hint contains its question's answer in any pack (the builder also drops leaking hints). Some questions end up with fewer than three hints (0 to 3 questions per pack).
- **Build time.** Above.

## Bugs found and fixed here

1. **Formulas written without dollar signs** (physiology, first build): an answer and its options read `MAP = DBP + \frac{1}{3} \times \text{Pulse Pressure}`, which a learner would see as raw backslashes. `wrapBareLatex` (new, `packages/pack-builder/src/latex.ts`) wraps each formula-looking run of a text that has LaTeX commands and no `$` at all, keeping the sentence's own full stop outside; applied to explanations, stems, answers, options and hints. Unit-tested.
2. **A degenerate run of control characters** (physiology, second build, concept "Haemodynamics Fundamentals"): the model wrote `\u0005\u0005\u0005…` inside a formula, so Learn showed a KaTeX error, a raw `\frac`, a stray `$` and control characters. The device schemas now refuse any text with control characters, so the Kernel's one repair attempt asks again, and a concept whose repair also fails is skipped and flagged instead of shipping garbage. Unit-tested. (The saved physiology2 pack is the "before": [pack](device-packs/physiology2.json). A rebuild with the fix was not run.)

## Content-quality issues that need the cloud model (for credits day)

- **Meta questions.** Many stems ask about the notes, not the subject: "Which of the following is mentioned in relation to consideration in the notes?" (14 of 23 law stems, 2 to 6 per science pack). The cloud build should write real problems.
- **Worked numbers never asked.** The syllabi's worked examples (maximum power 9 W; τ = RC = 10 ms with 2 kΩ and 5 µF) are not turned into questions, so units and prefixes are untested. Check them on the cloud build.
- **Garbled or invented terms.** A circuit concept was titled "Th open Equivalent" (Thévenin); a structural stem said "statelessly determinate"; a structural question asked "which equation determines the reactions" with options that are not equations.
- **Answer keys that restate the question.** Several short-answer keys say "the relation is …" without a value or a clear criterion; some physiology keys are vague ("ventricular cells and pacemaker cells have different action potentials").
- **Few hints.** A fraction of questions have fewer than three hints after the leak filter.
- **No diagrams, worked examples or numeric checks** on the device tier by design: verify the cloud tier draws the circuit sketch, SFD/BMD and step-response curve from the syllabus checklists.

## Product note

The device quick-pack path is engine-only today. If it is meant to ship, it needs a screen ("Add your own notes" then "Build pack") that calls `buildDevicePack`, with the tier decision (`routePackBuild`) wired in. That is a feature past tomorrow's freeze; recorded here so it is a decision, not a surprise.
