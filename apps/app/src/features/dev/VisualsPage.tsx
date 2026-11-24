import { VisualBlocks } from "@/visuals/VisualBlocks";

/** Development-only: every advanced block drawn by the real renderer from fixed data (the data a model would return). */
const FIXTURE = {
  v: 1,
  blocks: [
    { type: "plot", title: "A parabola and a sine wave", x: { min: -6, max: 6, label: "x" }, functions: [{ expr: "x^2/6", label: "x²/6" }, { expr: "3*sin(x)" }, { expr: "tan(x)/2" }] },
    {
      type: "geometry",
      title: "A 3-4-5 triangle with its circumcircle",
      objects: [
        { shape: "point", id: "a", x: 0, y: 0 },
        { shape: "point", id: "b", x: 4, y: 0 },
        { shape: "point", id: "c", x: 0, y: 3 },
        { shape: "point", id: "o", x: 2, y: 1.5, label: "O" },
        { shape: "polygon", id: "t", points: ["a", "b", "c"] },
        { shape: "circle", id: "k", center: "o", radius: 2.5 },
        { shape: "segment", id: "s", from: "b", to: "c", label: "hypotenuse" },
        { shape: "angle", id: "an", a: "b", vertex: "a", b: "c" },
      ],
    },
    {
      type: "code",
      title: "Sum of squares",
      language: "javascript",
      source: "// Runs only when you press Run\nconst xs = [1, 2, 3, 4];\nlet total = 0;\nfor (const x of xs) {\n  total += x * x;\n  console.log(\"x =\", x, \"total =\", total);\n}\nconsole.log(\"answer:\", total);",
      highlight: [5],
      runnable: true,
    },
    {
      type: "code",
      title: "Never ends (the time limit stops it)",
      language: "javascript",
      source: "let n = 0;\nwhile (true) { n++; }",
      runnable: true,
    },
    {
      type: "code",
      title: "No network",
      language: "javascript",
      source: "try {\n  const r = await fetch(\"https://example.com\");\n  console.log(\"reached\", r.status);\n} catch (e) {\n  console.log(\"blocked:\", e.name);\n}",
      runnable: true,
    },
  ],
};

export function Component() {
  return (
    <div className="mx-auto flex max-w-[760px] flex-col gap-4 p-6">
      <h1 className="font-display text-h2">Advanced visual blocks</h1>
      <VisualBlocks input={FIXTURE} />
    </div>
  );
}
