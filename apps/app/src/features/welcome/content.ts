/**
 * Every product statement on the welcome page lives here so it can be checked against the tracked claims in one place
 * (on-device-offline, privacy-stance, kernel-hybrid, cost-scales-with-content, on-device-languages, spark-no-server,
 * any-subject-level, practice-mistakes-become-cards, notes-private). No reviews, no usage numbers: the only figures are
 * device requirements. The screenshots under public/landing are of the real app with the bundled Linear equations sample.
 */

/** The three-line answer to "what is this?", right under the hero. */
export const PILLARS = [
  { title: "Bring anything", body: "A syllabus, a PDF, a photo, a web page or a one-line goal. Any subject, any level." },
  { title: "Get a whole course", body: "Units in order, lessons at three depths, diagrams where they help, practice, flashcards and audio." },
  { title: "Study anywhere", body: "On a capable device the tutor runs without a connection and without cloud cost." },
] as const;

/** How it works: one row per step, each with a screenshot of that screen. */
export const STEPS = [
  {
    title: "Say what you want to learn",
    body: "Type a goal, paste a syllabus, or add links and files. Pick the kind of course and your level, and Learning OS plans the units. Or start from a course another learner already built: its ready units open at once.",
    shot: "new-course",
    alt: "The New course screen: a box for a goal or syllabus, then kind of course, level, diagrams and free pictures, and courses from the catalog.",
  },
  {
    title: "Read lessons written for you",
    body: "Each concept comes at three depths, Simple, Standard and Deep. A diagram is drawn when a picture explains it faster, and you can listen instead of reading.",
    shot: "lesson",
    alt: "A lesson on variables and algebraic expressions, with a diagram labelling the parts of 3a minus 4.",
  },
  {
    title: "Practise until it sticks",
    body: "Questions are checked as you answer, with hints that do not give the answer away. A wrong answer becomes a flashcard that comes back when it is due.",
    shot: "practice",
    alt: "A practice question with four choices, a Check button and the first of two hints.",
  },
  {
    title: "Ask a tutor that cites your material",
    body: "Answers come from your own files first, and from the web when you allow it. Each line points to its source, and the chip under the answer says where it ran.",
    shot: "tutor",
    alt: "A tutor answer comparing expressions and equations in a table, with citations to the learner's file and a Cloud chip.",
  },
] as const;

export const FEATURES = [
  { title: "Ask anything", body: "One box for questions, links and files. It searches your library and the web, and shows each step." },
  { title: "Snap & Solve", body: "Photograph a problem and get worked steps, checked by running the calculation." },
  { title: "Listen", body: "Turn a course into an audio overview, narrated or as two voices." },
  { title: "Teach it back", body: "Explain a concept in your own words and see what you covered and what you missed." },
  { title: "Library", body: "Pages, files, notes and searches in one place. Ask across all of them, with citations." },
  { title: "Notes", body: "Save an answer or a highlight. Your notes are visible only to you." },
  { title: "Classroom", body: "Make a class, share an invite link, set tests and confirm the marks the AI suggests." },
  { title: "Talk instead of type", body: "Dictate a question with the mic beside send." },
] as const;

export const FAQ = [
  {
    q: "Do I need an account?",
    a: "No. Continue as a guest and everything works on this device. Sign in later and your work stays, and follows you to other devices.",
  },
  {
    q: "Which devices can tutor offline?",
    a: "Desktop Chrome 158 or later with the Gemma 4 flag turned on, with about 3 GB of GPU memory recommended and 20 GB of free disk to install the model. Other devices use the cloud automatically.",
  },
  {
    q: "Does it work in other languages?",
    a: "On-device answers are in English only. Requests in other languages are answered by the cloud, and the app says so plainly.",
  },
  {
    q: "Is my study material private?",
    a: "It is not treated as private. Your progress is saved on your device first, then synced to your account. Original files stay on the device you added them from. In a classroom workspace, its teachers can see progress.",
  },
  {
    q: "Why can this run without a server?",
    a: "There is no application server. Learning OS runs on Firebase's free Spark plan, with every AI call going through Firebase AI Logic and protected by App Check.",
  },
  {
    q: "What does the AI cost grow with?",
    a: "The cloud builds each course once and capable devices tutor locally, so the cost grows mainly with the amount of content, not the number of students.",
  },
] as const;
