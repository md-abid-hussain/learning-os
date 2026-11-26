# "Draw this" on the on-device model: pass rate and failure shapes (2026-11-26)

**Question.** The tutor's "Draw this" (kind `diagram`, a flow schema) failed twice on the device in QA's Gemma 4 walk ("That could not be drawn" after about 30 s and 60 s). How often does the on-device model's first answer pass the flow schema, and which failure shapes are there? (MD-442, PRs #237 and this follow-up.)

**Method.** Chrome 158 on the shared dev profile, my own tab, the browser left running. For ten varied topics I took the exact task the app builds (`visualTask("diagram", answer, question)`: system prompt, user text, `responseConstraint` JSON schema with patterns stripped by `lightSchema`) and ran it once each on `LanguageModel` (one session per run, no repair round, no cloud). Each output was parsed with the raw `VisualEnvelopeSchema` ("before") and with `VisualAnswerSchema`, which tidies the flow first ("after"). Single runs per topic, so the numbers are indicative: the model's output varies from run to run.

Topics: a loop (nitrogen cycle), linear steps (completing the square), a hierarchy (classification), a comparison (TCP vs UDP), a timeline (French Revolution), a 9-step cycle (Krebs), a biology process (protein synthesis), a circuit, a legal process (civil lawsuit), an art movement sequence.

## Results

| Prompt wording | Runs that returned JSON | Valid as written (before) | Valid after tidying | Device errors |
|---|---|---|---|---|
| Wording merged in #237 (loops use radial; leave out link) | 10 | 2 of 10 | 9 of 10 | 0 (two runs hit "unable to create a session" and were re-run) |
| Current wording (adds: ids in lowercase, dag for stages, tree for a hierarchy, radial only when the last step leads back) | 9 | 3 of 9 | 9 of 9 | 1 ("unable to create a session", not re-run) |

Time per run was 2 to 27 s, median about 7 to 9 s here (QA saw about 30 s per try on a busier machine). Without tidying, a refused answer costs a repair round of the same length, then a cloud call.

The current wording also stopped the model from choosing `radial` for linear processes (it did so for legal, art and the quadratic steps with the first wording); with it, loops written as `dag` are turned into `radial` by the tidy step.

## Failure shapes (as written, before tidying)

| Shape | Seen | Handled by `tidyFlows` |
|---|---|---|
| Ids not matching `[a-z0-9_-]` (`A`, `N1`, `Step 1`) | almost every run | yes: folded to the allowed characters in nodes and edges |
| A cycle in a `tree` or `dag` layout | loops, the Krebs cycle, protein synthesis | yes: the flow becomes `radial` |
| `link.unitId` set to made-up ids | most nodes in the first runs | yes: `link` is dropped |
| An extra key (`extra`, `color`, `weight`) in a block, node or edge | 1 | yes: only the known keys are kept |
| A node `kind` outside the list (`process`) | not seen, same family | yes: read as `step` |
| An unknown `layout` | not seen, same family | yes: the default |
| More than one block (2 or 3) when one was asked for | 3 | yes: the first is kept |
| An arrow to or from a node that was never drawn (a truncated id) | 2 | yes: the arrow is left out |
| Two ids that collapse into one after lowercasing (`A` and `a`) | 1 (the 9-step Krebs cycle, 26 letters used as ids) | **no**: which node an arrow means is unknown, so it stays refused and goes to the repair round |
| Garbled JSON inside a field (a node id that swallowed a fragment of the next node) | 1 | partly: the answer parses, the damaged node keeps a junk id and its arrows are dropped, so it draws a diagram with a node missing a neighbour |

Fixtures for each shape are in `apps/app/src/features/tutor/lib/fixtures/` and are exercised in `tutor.test.ts`.

## Limits and what is still open

- Ten topics, one run each: a ceiling on the pass rate of about 90% after tidying is not a promise. Expect an occasional refusal (duplicate ids, a model that does not answer in JSON); the repair round and cloud escalation are unchanged for those.
- Only the flow kind was measured. Other kinds (`table`, `steps`, `cards`, `quiz`, `chart`, `plot`, `geometry`, `sim`) go through the same repair path and have not been measured on the device.
- Device model timing on this machine is not QA's: re-measure on the target hardware.
- The tidy step is not a sanitiser: it only normalises shape. The shared schema still refuses markup in any text, size over the caps, and anything else outside the flow block.

## The other visual kinds (same method, 2026-11-26, later)

Two topics each for table, steps, cards, quiz, chart, plot, geometry and sim (16 runs), the app's exact task per kind on `LanguageModel` in the shared dev Chrome, one run each, scored before and after the shared tidy step. Four runs hit device errors from the shared model being busy ("unable to create a session", "kErrorUnknown") and were re-run.

| Kind | Valid as written | After tidying | What failed as written |
|---|---|---|---|
| table | 1 of 2 | 1 of 2 | a row with 1 cell instead of 3, and an extra key |
| steps | 2 of 2 | 2 of 2 | none |
| cards | 2 of 2 | 2 of 2 | none |
| quiz | 2 of 2 | 2 of 2 | none |
| chart | 0 of 2 | 2 of 2 | a line chart over month names (x must be numbers); a pie written as one series per slice (one series is required); junk keys on the envelope |
| plot | 2 of 2 | 2 of 2 | none |
| geometry | 0 of 2 | 2 of 2 | point ids written as `A`, `B`; extra blocks |
| sim | 1 of 2 (0 of 2 before the schema fix) | 1 of 2 | see below |
| **all** | **10 of 16** | **14 of 16** | |

**Simulations never ran on the device.** The schema sent for `sim` has `params` as a record of numbers, which JSON Schema writes with `propertyNames` and `additionalProperties`; Chrome's on-device model refuses such a response constraint ("NotSupportedError: The request is invalid"), so the call failed before the model started (both topics, in 0.2 and 1.0 s). The device is now sent `params` as an object whose properties are the parameter names of the simulations, each a number (the schema the answer is checked against is unchanged). With that, both runs returned JSON: one valid, one with parameters that were not numbers (the model wrote ranges as objects).

**Tidied now (safe):** a line, area or scatter chart whose x values are categories becomes a bar chart (same data); a pie with several one-point series becomes one series whose points are labelled by the series names; point ids in geometry are folded to the allowed characters in the objects and in every reference to them; only the first block is kept (also for flows).

**Left refused (not safe to guess):** a table row with missing cells (the data is not there), a simulation whose parameters are not numbers, duplicate ids after folding. They go to the repair round and the cloud as before.

Fixtures for each shape are in `apps/app/src/features/tutor/lib/fixtures/` (`device-chart-*`, `device-geometry-*`, `device-sim-bad-params`, `device-table-ragged-row`), with tests in `tutor.test.ts`. The model's output varies run to run and each cell is one run, so treat "14 of 16" as indicative.
