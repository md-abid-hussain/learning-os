# How hybrid inference works in Learning OS

Learning OS is one small operating layer under many study tools, not a chatbot with tabs. The full design is in the [system design](architecture/system-design.md) and the [decision records](architecture/adr/).

## One Kernel for every AI call

- **One Kernel.** Every AI call, from every screen, goes through one Kernel built on the Firebase AI Logic SDK (`packages/kernel`). Screens never call a model themselves.
- **Four inference modes.** The Kernel uses all four Firebase AI Logic modes: prefer on-device, only on-device, prefer cloud, and only cloud. It picks one per task from the task, the device, the connection and the workspace policy, and falls back when it must.
- **When the cloud does not answer.** If a cloud call fails, or gives no first word within about 20 seconds, a task the device can do runs once on the device instead, and the screen says so. Work that only the cloud can do (building a course, web research) shows its error instead.
- **When the device does not start.** If the on-device model cannot start a session (twice, one retry in between) or is busy with another window, a task that may move runs once in the cloud and the route sheet says why. A task that may not move (a device-only workspace, offline, or the daily cloud allowance used up) says the model could not start and to try again, and the cloud is not called.
- **The route chip.** Every AI result shows where it ran (this device or the cloud) and why. The top-bar control opens a sheet with the last calls, the speed and the daily cloud allowance, and any call can be run the other way.
- **No server.** The app runs on Firebase's free Spark plan with no application server. App Check is enforced for AI calls.

The Firebase AI Logic adapter is [`apps/app/src/kernel/firebaseAdapter.ts`](../apps/app/src/kernel/firebaseAdapter.ts); routing rules and limits are in [`packages/kernel/src`](../packages/kernel/src).

## What runs where

| Work | Where | Why |
|---|---|---|
| Planning a course, web research, building a unit (brief, lessons, diagrams, practice) | Cloud | Long output, web search, done once per unit |
| Tutor answers from the course, grading written answers, hints, explanations, diagrams on request | Device when ready, otherwise cloud | Short, grounded in the course; free and offline on the device |
| Extension: summarize, ask, explain, quiz | Device (a summary goes to the cloud only when you press **Use the cloud for this**) | The captured page stays in the browser |
| Requests in other languages | Cloud | On-device answers are English only |

Course answers are grounded with search over the course's own passages (BM25 with query expansion and an on-device rerank), and a course outline goes with every tutor prompt.

## Measured numbers

Full method, date and machine: [validation/measured-2026-11-25.md](validation/measured-2026-11-25.md).

- **On-device speed (2026-11-25, Lab Compare, three runs on a Windows laptop with an RTX 4080 GPU):** median 1.3 s to the first word and 1.9 s for the whole answer to a two-sentence explanation.
- **On-device quality (2026-11-25, Lab Benchmark):** 19 of 20 marks within one of a person's marks; 0 of 10 hints gave the answer away.
- **Cloud timings and the share of tasks run on the device could not be measured on the new app that day** because the cloud was blocked by App Check. The last measurements that include them are from 2026-11-23 on the previous app: on the Hybrid Lab, first word 1.2 s on the device and 3.7 s in the cloud for marking; 23% of one profile's tasks over 7 days ran on the device (40 of 177).

## Limits

- On-device answers are produced in English only; requests in other languages are answered by the cloud, and the app says so plainly.
- On-device input is limited to about 9K tokens on the web.
- Study material is not treated as private. Progress is saved on the device first, synced to the learner's account, and visible to the teachers of the workspace; on-device-only handling is a workspace policy option, not the default. Original source files stay on the uploader's device. A guest's work stays on that device and is not uploaded; sign in to keep it across devices. Personal notes and highlights sync to the signed-in learner's own account, including notes made while a class workspace is open.
- On-device tutoring needs a capable desktop Chrome; the numbers above come from one machine. Chrome on phones and tablets uses the cloud.
- Cloud budget limits are advisory and applied by the app, because there is no server.
