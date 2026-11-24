/**
 * Every product statement on the welcome page lives here so it can be checked against the tracked claims in one place
 * (on-device-offline, privacy-stance, kernel-hybrid, cost-scales-with-content, on-device-languages, spark-no-server).
 * No reviews, no usage numbers: the only figures are device requirements.
 */

export const STEPS = [
  { title: "Paste your syllabus", body: "Paste it, or just say what you need to learn. Learning OS reads it and plans the course." },
  { title: "Get a course", body: "Lessons, cards and practice built from your material. The cloud builds the course once." },
  { title: "Study with a tutor", body: "Ask anything. Answers come from your sources, on your device when it can and in the cloud when it can't." },
] as const;

export const FEATURES = [
  { title: "A tutor that cites", body: "Answers point back to your own material, so you can check them." },
  { title: "Drawn answers", body: "Diagrams, flows and worked steps appear in the answer when a picture explains it faster." },
  { title: "Tutoring offline", body: "On a capable device the tutor runs without a connection and without cloud cost." },
  { title: "Cards and practice", body: "Flashcards and graded practice from the same course, with hints that do not give the answer away." },
  { title: "Talk instead of type", body: "Dictate a question with the mic beside send." },
  { title: "See where it ran", body: "Every answer shows whether it came from your device or the cloud, and the Lab lets you compare them." },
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
