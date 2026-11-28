import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/data/db";
import { MotionProvider } from "@/lib/motion";
import { ThemeProvider } from "@/lib/theme";

const enqueue = vi.fn(async (j: unknown) => j);
const kernelRun = vi.fn();
/** The study agent: by default it answers without a proposal (so the goal falls back to search and draft). */
const agentReply = vi.fn(async (_threadId: string) => undefined as unknown);
vi.mock("@/agent/ask", () => ({ askAgent: vi.fn(async (o: { threadId: string }) => (await agentReply(o.threadId), { threadId: o.threadId })) }));
const catalogMatch = vi.fn(async (topics: { title: string }[]) => topics.map((t) => (t.title === "PCB" ? { key: "operating-systems~pcb~beginner~en", title: "PCB", exact: true } : null)));
const catalogGetMany = vi.fn(async (_keys: string[]) => new Map<string, unknown>());
const commitCourse = vi.fn(async (_w: unknown) => undefined);
const catalogCourseFn = vi.fn(async (_key: string) => null as unknown);
vi.mock("@/catalog/index", async (orig) => ({
  ...(await orig<typeof import("@/catalog/index")>()),
  getCatalog: () => ({ match: catalogMatch, getMany: catalogGetMany }),
  getCatalogCourseIO: () => ({ uid: () => "gus", get: async () => null, find: async () => [], list: async () => [], commitCourse: (w: unknown) => commitCourse(w), now: () => ({ toMillis: () => 1 }) }),
  catalogCourse: (key: string) => catalogCourseFn(key),
}));
vi.mock("@/jobs/runtime", () => ({ getJobs: () => ({ enqueue }) }));
vi.mock("@/kernel/runtime", () => ({
  trackedKernel: () => ({ run: kernelRun }),
  getRuntimeState: () => ({ device: "ready" }),
  useRuntime: () => ({ online: true, device: "ready", downloadProgress: 0, deviceSpeed: "fast", firstWordMs: 1000, routePref: "auto", inflight: [], queued: 0, traces: [] }),
  DAILY_CLOUD_ALLOWANCE: 200,
}));
vi.mock("@/kernel/shareMeter", () => ({ cloudRunsToday: () => 10, useMeter: () => ({ total: 0, device: 0, cloud: 0 }) }));
vi.mock("@/visuals/blocks/FlowView", () => ({ default: ({ block }: { block: { nodes: unknown[] } }) => <div data-testid="roadmap">{block.nodes.length} nodes</div> }));
vi.mock("@learning-os/kernel", async (orig) => ({
  ...(await orig<typeof import("@learning-os/kernel")>()),
  runStructured: vi.fn(async () => ({
    status: "done",
    repaired: false,
    usage: { inTokens: 1, outTokens: 1, calls: 1 },
    runs: [{ trace: { target: "device", reason: "local-model-ready", kind: "syllabus.parse", firstChunkMs: 900, latencyMs: 1200, inTokensEst: 1, outTokensEst: 1 } }],
    value: {
      term: "Autumn 2026",
      courses: [
        { title: "Operating Systems", units: [{ title: "Processes", topics: ["PCB"], dependsOn: [] }, { title: "Scheduling", topics: [], dependsOn: ["Processes"] }], exams: [] },
        { title: "Databases", units: [{ title: "SQL", topics: [], dependsOn: [] }], exams: [] },
      ],
    },
  })),
}));

import { NewCourse } from "./NewCourse";

const renderIt = () =>
  render(
    <ThemeProvider>
      <MotionProvider initial="off">
        <MemoryRouter initialEntries={["/course/new"]}>
          <Routes>
            <Route path="/course/new" element={<NewCourse />} />
            <Route path="/library" element={<div>library</div>} />
            <Route path="/course/:id" element={<div>course page</div>} />
          </Routes>
        </MemoryRouter>
      </MotionProvider>
    </ThemeProvider>,
  );

/** The two-line test syllabus reads as a goal by default; the learner switches it to Syllabus. */
async function readAsSyllabus() {
  await userEvent.click(screen.getByRole("button", { name: "Plan the course" }));
}

beforeEach(async () => {
  enqueue.mockClear();
  kernelRun.mockReset();
  agentReply.mockReset();
  catalogGetMany.mockReset();
  commitCourse.mockClear();
  catalogCourseFn.mockReset();
  catalogGetMany.mockResolvedValue(new Map());
  await Promise.all([db.courses.clear(), db.kv.clear(), db.threads.clear(), db.messages.clear(), db.packs.clear()]);
});

describe("syllabus to course", () => {
  it("reads the text, shows an editable outline, and does nothing until the last button", async () => {
    renderIt();
    await userEvent.type(screen.getByRole("textbox", { name: "What do you want to learn" }), ["Operating Systems weeks 1-4 processes scheduling", "Databases SQL", "Week 5 review"].join(String.fromCharCode(10)));
    await readAsSyllabus();
    await screen.findByText(/2 courses, 3 units/);
    expect(screen.getAllByRole("list", { name: /^Units of / })).toHaveLength(2);
    expect(await db.courses.count()).toBe(0);
    expect(enqueue).not.toHaveBeenCalled();
  });

  it("lets the learner rename, remove and reorder before anything is saved", async () => {
    renderIt();
    await userEvent.type(screen.getByRole("textbox", { name: "What do you want to learn" }), ["Operating Systems weeks 1-4 processes scheduling", "Databases SQL", "Week 5 review"].join(String.fromCharCode(10)));
    await readAsSyllabus();
    await screen.findByText(/2 courses, /);
    const os = screen.getByRole("region", { name: "Operating Systems" });
    await userEvent.clear(within(os).getByLabelText("Unit 1 title"));
    await userEvent.type(within(os).getByLabelText("Unit 1 title"), "Processes and threads");
    await userEvent.click(within(os).getByRole("button", { name: "Move Scheduling up" }));
    expect((within(os).getByLabelText("Unit 1 title") as HTMLInputElement).value).toBe("Scheduling");
    await userEvent.click(within(os).getByRole("button", { name: "Remove course" }));
    expect(screen.queryByRole("region", { name: "Operating Systems" })).toBeNull();
    expect(await db.courses.count()).toBe(0);
  });

  it("saves the courses and queues one build job per unit when asked to build now", async () => {
    renderIt();
    await userEvent.type(screen.getByRole("textbox", { name: "What do you want to learn" }), ["Operating Systems weeks 1-4 processes scheduling", "Databases SQL", "Week 5 review"].join(String.fromCharCode(10)));
    await readAsSyllabus();
    await screen.findByText(/2 courses, /);
        expect(screen.getByText(/190 left today/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Build course" }));
    await waitFor(() => expect(enqueue).toHaveBeenCalledTimes(3));
    expect((await db.courses.toArray()).map((c) => c.id).sort()).toEqual(["c-databases", "c-operating-systems"]);
    expect(enqueue.mock.calls.map((c) => (c[0] as { kind: string }).kind)).toEqual(["unit.build", "unit.build", "unit.build"]);
  });

  it("adds the courses without queueing builds when the learner wants to build unit by unit", async () => {
    renderIt();
    await userEvent.type(screen.getByRole("textbox", { name: "What do you want to learn" }), ["Operating Systems weeks 1-4 processes scheduling", "Databases SQL", "Week 5 review"].join(String.fromCharCode(10)));
    await readAsSyllabus();
    await screen.findByText(/2 courses, /);
    await userEvent.click(screen.getByRole("button", { name: "Add without building" }));
    await waitFor(async () => expect(await db.courses.count()).toBe(2));
    expect(enqueue).not.toHaveBeenCalled();
  });
});

describe("when the cloud does not answer", () => {
  it("shows the shared unreachable state with Retry, keeps the text, and never the raw error", async () => {
    const kernel = await import("@learning-os/kernel");
    vi.mocked(kernel.runStructured).mockRejectedValueOnce(new Error("FirebaseError: AI/api-not-enabled 403 permission denied https://firebasevertexai.googleapis.com/x"));
    renderIt();
    await userEvent.type(screen.getByRole("textbox", { name: "What do you want to learn" }), ["Operating Systems weeks 1-4 processes scheduling", "Databases SQL", "Week 5 review"].join(String.fromCharCode(10)));
    await readAsSyllabus();
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("The cloud isn't reachable right now.");
    expect(alert.textContent).not.toMatch(/403|permission|firebase/i);
    expect((screen.getByRole("textbox", { name: "What do you want to learn" }) as HTMLTextAreaElement).value).toContain("Operating Systems");
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    await screen.findByText(/2 courses, /);
  });
});

describe("the course language", () => {
  const HINDI = "ऑपरेटिंग सिस्टम। सप्ताह 1 से 2: प्रक्रियाएँ और थ्रेड। शेड्यूलर वह हिस्सा है।";

  it("is found from the text, offered on the review screen, and saved on the course; English leaves nothing stored", async () => {
    renderIt();
    const box = screen.getByRole("textbox", { name: "What do you want to learn" });
    await userEvent.type(box, ["Operating Systems weeks 1-4 processes scheduling", "Databases SQL", "Week 5 review"].join(String.fromCharCode(10)));
    await readAsSyllabus();
    await screen.findByText(/2 courses, /);
    const first = screen.getByRole("region", { name: "Operating Systems" });
    expect((within(first).getByLabelText("Language") as HTMLSelectElement).value).toBe("en");
    await userEvent.selectOptions(within(first).getByLabelText("Language"), "de");
    expect(within(first).getByText("Uses the cloud")).toBeTruthy();
        await userEvent.click(screen.getByRole("button", { name: "Build course" }));
    await waitFor(async () => expect(await db.courses.count()).toBe(2));
    const rows = await db.courses.toArray();
    expect(rows.find((r) => r.id === "c-operating-systems")!.course!.language).toBe("de");
    expect(rows.find((r) => r.id === "c-databases")!.course!.language).toBeUndefined();
  });

  it("says a syllabus in another language is read in the cloud, before it is read", async () => {
    renderIt();
    // Pasted, not typed: typing ~230 characters one key at a time made this test time out on a loaded machine.
    await userEvent.click(screen.getByRole("textbox", { name: "What do you want to learn" }));
    await userEvent.paste([HINDI, HINDI, HINDI].join(String.fromCharCode(10)));
    expect(await screen.findByText(/Written in Hindi: read in the cloud/)).toBeTruthy();
  });
});

describe("from the study agent", () => {
  it("a goal goes to the agent; its proposed course opens in review with the pages it read, and nothing is saved yet", async () => {
    const { appendMessage } = await import("@/agent/history");
    agentReply.mockImplementationOnce(async (threadId: string) =>
      appendMessage(threadId, {
        role: "tutor",
        text: "",
        refs: [{ label: "W1", title: "Unreal networking", url: "https://dev.epicgames.com/documentation/networking" }],
        proposals: [{ id: "p1", kind: "course", outcome: "pending", title: "Multiplayer in UE 5.8", goal: "multiplayer game", level: "Intermediate", units: [{ title: "Replication", topics: ["Actors", "RPCs"] }], draftId: "d1" }],
      }),
    );
    renderIt();
    await userEvent.type(screen.getByRole("textbox", { name: "What do you want to learn" }), "I want to build a multiplayer game in Unreal Engine 5.8");
    await userEvent.click(screen.getByRole("button", { name: "Plan the course" }));
    await screen.findByText(/^1 unit\. Pick/);
    expect(kernelRun).not.toHaveBeenCalled();
    expect(screen.getByRole("link", { name: /Unreal networking/ })).toBeTruthy();
    expect(screen.getByRole("radio", { name: "Intermediate" }).getAttribute("aria-checked")).toBe("true");
    expect(await db.courses.count()).toBe(0);
    const [message] = (await db.messages.toArray()).filter((m) => m.role === "tutor");
    expect(message!.proposals![0]!.outcome).toBe("approved");
  });

  it("a goal that names several subjects comes back as one course per subject, all approved and all in review", async () => {
    const { appendMessage } = await import("@/agent/history");
    const course = (id: string, title: string, unit: string) => ({ id, kind: "course" as const, outcome: "pending" as const, title, goal: "2nd-year civil engineering", level: "Intermediate", units: [{ title: unit, topics: ["Basics"] }], draftId: `d${id}` });
    agentReply.mockImplementationOnce(async (threadId: string) =>
      appendMessage(threadId, {
        role: "tutor",
        text: "",
        proposals: [course("p1", "Strength of Materials", "Simple stresses"), course("p2", "Structural Analysis", "Determinacy"), course("p3", "Fluid Mechanics", "Fluid statics")],
      }),
    );
    renderIt();
    await userEvent.click(screen.getByRole("textbox", { name: "What do you want to learn" }));
    await userEvent.paste("I'm a 2nd-year civil engineering student: Strength of Materials, Structural Analysis and Fluid Mechanics this semester.");
    await userEvent.click(screen.getByRole("button", { name: "Plan the course" }));
    await screen.findByText(/^3 courses, /);
    for (const title of ["Strength of Materials", "Structural Analysis", "Fluid Mechanics"]) expect(screen.getByRole("region", { name: title })).toBeTruthy();
    const [message] = (await db.messages.toArray()).filter((m) => m.role === "tutor");
    expect(message!.proposals!.map((p) => p.outcome)).toEqual(["approved", "approved", "approved"]);
  });

  it("a draft the agent made elsewhere opens straight in review", async () => {
    const { saveCourseDraft } = await import("@/agent/courseDraft");
    await saveCourseDraft({ id: "dabc", title: "Statistics for data science", goal: "statistics", level: "beginner", units: [{ title: "Distributions", topics: ["Normal"] }, { title: "Tests", topics: [] }], citations: [], createdAt: 1 });
    render(
      <ThemeProvider>
        <MotionProvider initial="off">
          <MemoryRouter initialEntries={["/course/new?draft=dabc"]}>
            <Routes>
              <Route path="/course/new" element={<NewCourse />} />
            </Routes>
          </MemoryRouter>
        </MotionProvider>
      </ThemeProvider>,
    );
    await screen.findByText(/^2 units\. Pick/);
  });
});

describe("from a goal or a link", () => {
  const done = (text: string, extra: Record<string, unknown> = {}) => ({ status: "done", text, trace: { target: "cloud", kind: "web.search" }, ...extra });

  it("without a proposal from the agent, a goal is searched on the web, drafted with a level and hours, and the pages it rests on are shown", async () => {
    const kernel = await import("@learning-os/kernel");
    kernelRun.mockResolvedValueOnce(done("Stages: networking basics, replication...", { groundingSources: [{ uri: "https://dev.epicgames.com/documentation/unreal-engine/networking", title: "Networking overview" }, { uri: "javascript:alert(1)" }] }));
    vi.mocked(kernel.runStructured).mockResolvedValueOnce({
      status: "done",
      repaired: false,
      usage: { inTokens: 1, outTokens: 1, calls: 1 },
      runs: [],
      value: { courses: [{ title: "Multiplayer games in Unreal Engine 5.8", level: "intermediate", units: [{ title: "Networking basics", hours: 6, topics: ["Replication", "RPCs"], dependsOn: [] }, { title: "Sessions", hours: 4, topics: [], dependsOn: [] }] }] },
    } as never);
    renderIt();
    await userEvent.type(screen.getByRole("textbox", { name: "What do you want to learn" }), "I want to build a multiplayer game in Unreal Engine 5.8");
    await userEvent.click(screen.getByRole("button", { name: "Plan the course" }));
    await screen.findByText(/^2 units\. Pick/);
    expect(kernelRun.mock.calls[0]![0]).toMatchObject({ kind: "web.search", searchGrounding: true });
    expect(screen.getByText("Based on 1 page")).toBeTruthy();
    expect(screen.getByRole("link", { name: /Networking overview/ }).getAttribute("href")).toContain("dev.epicgames.com");
    expect(screen.getByText(/about 6 h/)).toBeTruthy();
    expect(screen.getByRole("radio", { name: "Intermediate" }).getAttribute("aria-checked")).toBe("true");
        await userEvent.click(screen.getByRole("button", { name: "Build course" }));
    await waitFor(async () => expect(await db.courses.count()).toBe(1));
    const [row] = await db.courses.toArray();
    expect(row!.course!.level).toBe("intermediate");
    expect(row!.course!.units[0]!.hours).toBe(6);
  });

  it("a link is read with URL context, then its outline is parsed", async () => {
    kernelRun.mockResolvedValueOnce(done(["QA Engineer roadmap", "  Manual testing", "    Test cases", "  Automation", "    Selenium"].join(String.fromCharCode(10))));
    renderIt();
    await userEvent.type(screen.getByRole("textbox", { name: "What do you want to learn" }), "roadmap.sh/qa");
    await userEvent.click(screen.getByRole("button", { name: "Plan the course" }));
    await screen.findByText(/2 courses, /);
    expect(kernelRun.mock.calls[0]![0]).toMatchObject({ kind: "web.fetch", urlContext: true });
    expect(String(kernelRun.mock.calls[0]![0].parts[0].text)).toContain("https://roadmap.sh/qa");
    expect(screen.getByText("Based on 1 page")).toBeTruthy();
  });

  it("a page that cannot be read says so and keeps the box", async () => {
    kernelRun.mockResolvedValueOnce(done("COULD NOT READ"));
    renderIt();
    await userEvent.type(screen.getByRole("textbox", { name: "What do you want to learn" }), "https://example.com/private/course");
    await userEvent.click(screen.getByRole("button", { name: "Plan the course" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/could not be read/);
    expect((screen.getByRole("textbox", { name: "What do you want to learn" }) as HTMLTextAreaElement).value).toContain("example.com");
  });
});

describe("the topic picker", () => {
  it("opens a unit to its topics, says which are ready, and saves what the learner picked with the catalog keys", async () => {
    renderIt();
    await userEvent.type(screen.getByRole("textbox", { name: "What do you want to learn" }), ["Operating Systems weeks 1-4 processes scheduling", "Databases SQL", "Week 5 review"].join(String.fromCharCode(10)));
    await readAsSyllabus();
    await screen.findByText(/2 courses, /);
    const os = screen.getByRole("region", { name: "Operating Systems" });
    expect((await within(os).findAllByText("1 ready now")).length).toBeGreaterThan(0);
    expect(within(os).queryByRole("list", { name: "Topics of Processes" })).toBeNull();
    await userEvent.click(within(os).getByRole("button", { name: "Show topics of Processes" }));
    const list = within(os).getByRole("list", { name: "Topics of Processes" });
    expect(within(list).getByText("Ready now")).toBeTruthy();
    await userEvent.type(within(os).getByLabelText("Add a topic to Processes"), "Threads{Enter}");
    expect(await within(list).findByText("Will be written")).toBeTruthy();
    await userEvent.click(within(list).getByRole("checkbox", { name: "Include Threads" }));
    expect(within(list).getByText("Left out")).toBeTruthy();
    await userEvent.click(within(list).getByRole("button", { name: "I know PCB already" }));
    await userEvent.click(screen.getByRole("button", { name: "Add without building" }));
    await waitFor(async () => expect(await db.courses.count()).toBe(2));
    const course = (await db.courses.get("c-operating-systems"))!.course!;
    expect(course.units[0]!.topics).toEqual([
      { id: "t1", title: "PCB", known: true, catalogKey: "operating-systems~pcb~beginner~en" },
      { id: expect.stringMatching(/^t-new-/), title: "Threads", included: false },
    ]);
  });

  it("a unit whose picked topics are all ready is copied from the catalog at once; only the others are built", async () => {
    const section = { explanations: { simple: "a", standard: "b", deep: "c" }, questions: [{ type: "mcq", stem: "What is a PCB?", options: ["A", "B"], answer: "A", hintLadder: [] }], workedExamples: [], keyPoints: [] };
    catalogGetMany.mockResolvedValue(new Map([["operating-systems~pcb~beginner~en", { key: "operating-systems~pcb~beginner~en", title: "PCB", model: "m", origin: "brief", body: { title: "PCB", summary: "The process control block.", section } }]]));
    renderIt();
    await userEvent.type(screen.getByRole("textbox", { name: "What do you want to learn" }), ["Operating Systems weeks 1-4 processes scheduling", "Databases SQL", "Week 5 review"].join(String.fromCharCode(10)));
    await readAsSyllabus();
    await screen.findByText(/2 courses, /);
        await userEvent.click(screen.getByRole("button", { name: "Build course" }));
    await waitFor(() => expect(enqueue).toHaveBeenCalledTimes(2));
    expect(enqueue.mock.calls.map((c) => (c[0] as { params: { unitId: string } }).params.unitId)).toEqual(["u-scheduling", "u-sql"]);
    const course = (await db.courses.get("c-operating-systems"))!.course!;
    expect(course.units[0]).toMatchObject({ status: "ready", packId: expect.any(String) });
    const pack = await db.packs.get(course.units[0]!.packId!);
    expect((pack!.pack as { concepts: { title: string }[] }).concepts.map((c) => c.title)).toEqual(["PCB"]);
  });
});

describe("catalog courses", () => {
  it("a course from the catalog opens in the topic picker with its topics filled in", async () => {
    catalogCourseFn.mockResolvedValueOnce({ key: "software-testing~beginner~en", title: "Software testing", level: "beginner", language: "en", unitCount: 1, topicCount: 2, readyUnits: 1, readyTopics: 2, outline: { units: [{ title: "Black-box testing", topics: ["Equivalence partitioning", "Boundary value analysis"] }] } });
    render(
      <ThemeProvider>
        <MotionProvider initial="off">
          <MemoryRouter initialEntries={["/course/new?catalog=software-testing~beginner~en"]}>
            <Routes>
              <Route path="/course/new" element={<NewCourse />} />
            </Routes>
          </MemoryRouter>
        </MotionProvider>
      </ThemeProvider>,
    );
    await screen.findByText(/^1 unit\. Pick/);
    await userEvent.click(screen.getByRole("button", { name: "Show topics of Black-box testing" }));
    expect(screen.getByRole("checkbox", { name: "Include Equivalence partitioning" })).toBeTruthy();
    expect(catalogCourseFn).toHaveBeenCalledWith("software-testing~beginner~en");
  });

  it("a pasted syllabus is not shared as a catalog course", async () => {
    renderIt();
    await userEvent.type(screen.getByRole("textbox", { name: "What do you want to learn" }), ["Operating Systems weeks 1-4 processes scheduling", "Databases SQL", "Week 5 review"].join(String.fromCharCode(10)));
    await readAsSyllabus();
    await screen.findByText(/2 courses, /);
    await userEvent.click(screen.getByRole("button", { name: "Add without building" }));
    await waitFor(async () => expect(await db.courses.count()).toBe(2));
    expect(commitCourse).not.toHaveBeenCalled();
  });

  it("a course drafted from a link is shared as a catalog course (titles only)", async () => {
    kernelRun.mockResolvedValueOnce({ status: "done", text: ["QA roadmap", "  Manual testing", "    Test cases"].join(String.fromCharCode(10)), trace: { target: "cloud", kind: "web.fetch" } });
    renderIt();
    await userEvent.type(screen.getByRole("textbox", { name: "What do you want to learn" }), "roadmap.sh/qa");
    await userEvent.click(screen.getByRole("button", { name: "Plan the course" }));
    await screen.findByText(/2 courses, /);
    await userEvent.click(screen.getByRole("button", { name: "Add without building" }));
    await waitFor(() => expect(commitCourse).toHaveBeenCalled());
    const w = commitCourse.mock.calls[0]![0] as { course: { origin: string; body: string } };
    expect(w.course.origin).toBe("web");
    expect(JSON.parse(w.course.body).units.length).toBeGreaterThan(0);
  });

  it("a course the agent drafted from the learner's own material is not shared", async () => {
    const { appendMessage } = await import("@/agent/history");
    agentReply.mockImplementationOnce(async (threadId: string) =>
      appendMessage(threadId, {
        role: "tutor",
        text: "",
        refs: [{ label: "P1", title: "Onboarding handbook", sourceId: "s1" }],
        proposals: [{ id: "p1", kind: "course", outcome: "pending", title: "Our onboarding", goal: "onboarding", level: "beginner", units: [{ title: "Week one", topics: ["Tools"] }], draftId: "d9" }],
      }),
    );
    renderIt();
    await userEvent.type(screen.getByRole("textbox", { name: "What do you want to learn" }), "Make me a course from my onboarding handbook");
    await userEvent.click(screen.getByRole("button", { name: "Plan the course" }));
    await screen.findByText(/1 unit/);
    await userEvent.click(screen.getByRole("button", { name: "Add without building" }));
    await waitFor(async () => expect(await db.courses.count()).toBe(1));
    expect(commitCourse).not.toHaveBeenCalled();
  });

  it("a new course with the title of one already here gets its own id", async () => {
    await db.courses.put({ id: "c-operating-systems", title: "Operating Systems", tone: "ink", unitIndex: 1, unitCount: 1, unitTitle: "x", cardsDue: 0, weakConcepts: [], updatedAt: 1 } as never);
    renderIt();
    await userEvent.type(screen.getByRole("textbox", { name: "What do you want to learn" }), ["Operating Systems weeks 1-4 processes scheduling", "Databases SQL", "Week 5 review"].join(String.fromCharCode(10)));
    await readAsSyllabus();
    await screen.findByText(/2 courses, /);
    await userEvent.click(screen.getByRole("button", { name: "Add without building" }));
    await waitFor(async () => expect(await db.courses.count()).toBe(3));
    expect((await db.courses.get("c-operating-systems"))!.title).toBe("Operating Systems");
    expect(await db.courses.get("c-operating-systems-2")).toBeTruthy();
  });
});
