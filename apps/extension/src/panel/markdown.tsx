import type { Options } from "react-markdown";
import rehypeKatex from "rehype-katex";
import remarkMath from "remark-math";

/**
 * How the panel shows model output, which is untrusted: no remote images (a request to a stranger) and no links (a click
 * would navigate the panel). Formulas come as LaTeX between dollar signs (prompts/tutor/common.json, the same as the app)
 * and are written as MathML by KaTeX, like the app: no stylesheet or fonts, so it works offline, and `trust` is off, so
 * macros such as \href do nothing. A half-finished formula while the answer streams in shows as written.
 */
export const SAFE_MARKDOWN = {
  disallowedElements: ["img"],
  components: { a: ({ children }: { children?: React.ReactNode }) => <>{children}</> },
  remarkPlugins: [remarkMath],
  rehypePlugins: [[rehypeKatex, { output: "mathml", throwOnError: false, strict: "ignore", trust: false, errorColor: "currentColor", maxSize: 10, maxExpand: 1000 }]],
} satisfies Options;
