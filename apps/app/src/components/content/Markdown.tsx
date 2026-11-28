import { memo, type ComponentProps, type ReactNode } from "react";
import ReactMarkdown, { type Components, type Options } from "react-markdown";
import rehypeKatex from "rehype-katex";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import { cn } from "@/lib/utils";
import { keepPunctuationWithMath } from "./keepPunctuation";

/**
 * Markdown with formulas, for pack text and model answers. The pack text format (prompts/pack-builder/common.json) is
 * Markdown with LaTeX between single dollar signs, and no HTML.
 *
 * Safe by construction: raw HTML in the text is never turned into elements (react-markdown shows it as text, and no
 * raw-HTML plugin is added), links keep only safe protocols and open without leaking the page, and images are not
 * loaded (the alt text shows instead), so nothing in a pack can make the browser fetch from elsewhere. Formulas are
 * written as MathML by KaTeX with `trust` off, so macros such as \href and \includegraphics do nothing.
 *
 * It renders text that is still arriving: an unclosed `**`, `$` or code fence is shown as written until it closes,
 * and nothing throws on a half-finished formula.
 */

const REMARK = [remarkGfm, remarkMath];
const REHYPE: Options["rehypePlugins"] = [
  [
    rehypeKatex,
    {
      // MathML needs no stylesheet or fonts, so formulas also work offline with no extra files, and screen readers read them.
      output: "mathml",
      throwOnError: false,
      strict: "ignore",
      trust: false,
      errorColor: "currentColor",
      // A formula cannot be made wider than a few lines of text, or run a macro bomb.
      maxSize: 10,
      maxExpand: 1000,
    },
  ],
  // After the formulas exist: a full stop or comma after one stays on its line.
  keepPunctuationWithMath,
];

type Tag<K extends keyof React.JSX.IntrinsicElements> = Omit<ComponentProps<K>, "node" | "ref">;

const heading = (Tag: "h3" | "h4", className: string) =>
  function Heading({ node: _node, className: extra, ...props }: Tag<"h3"> & { node?: unknown }) {
    return <Tag {...props} className={cn(className, extra)} />;
  };

const COMPONENTS: Components = {
  // The page's h1 is the concept or question title, so headings inside text start at h3.
  h1: heading("h3", "mt-6 mb-2 font-serif text-h3"),
  h2: heading("h3", "mt-6 mb-2 font-serif text-h3"),
  h3: heading("h3", "mt-5 mb-2 font-sans text-body font-semibold"),
  h4: heading("h4", "mt-4 mb-1 font-semibold"),
  h5: heading("h4", "mt-4 mb-1 font-semibold"),
  h6: heading("h4", "mt-4 mb-1 font-semibold"),
  p: ({ node: _node, ...props }) => <p {...props} className="my-3 first:mt-0 last:mb-0" />,
  ul: ({ node: _node, ...props }) => <ul {...props} className="my-3 list-disc space-y-1 pl-6" />,
  ol: ({ node: _node, ...props }) => <ol {...props} className="my-3 list-decimal space-y-1 pl-6" />,
  li: ({ node: _node, ...props }) => <li {...props} className="pl-1" />,
  strong: ({ node: _node, ...props }) => <strong {...props} className="font-semibold" />,
  blockquote: ({ node: _node, ...props }) => <blockquote {...props} className="my-3 border-l-2 border-line pl-4 text-ink-2" />,
  hr: ({ node: _node, ...props }) => <hr {...props} className="my-5 border-line" />,
  code: ({ node: _node, className, ...props }) => <code {...props} className={cn("rounded-sm bg-surface-2 px-1 py-0.5 font-mono text-[0.9em]", className)} />,
  pre: ({ node: _node, ...props }) => <pre {...props} className="my-3 overflow-x-auto rounded-md bg-surface-2 p-3 font-mono text-[0.9em] [&_code]:bg-transparent [&_code]:p-0" />,
  table: ({ node: _node, ...props }) => (
    <div className="my-3 overflow-x-auto">
      <table {...props} className="w-full border-collapse text-left tabular-nums" />
    </div>
  ),
  th: ({ node: _node, ...props }) => <th {...props} className="border-b border-line px-3 py-1.5 font-semibold" />,
  td: ({ node: _node, ...props }) => <td {...props} className="border-b border-line px-3 py-1.5" />,
  a: ({ node: _node, href, children, ...props }) => {
    // A link the safe-protocol filter emptied (javascript:, data:), or a page-internal one, is shown as plain text or kept in the page.
    // Only web, mail and in-page links are links: a protocol-relative (//host), relative or unusual address is shown as text.
    if (!href) return <>{children}</>;
    const external = /^https?:\/\/|^mailto:/i.test(href);
    if (!external && !href.startsWith("#")) return <>{children}</>;
    return (
      <a
        {...props}
        href={href}
        // A numbered source chip names its source for a screen reader: "Source 1: Heart failure overview", not just "1".
        {...(href.startsWith("#source-") && props.title ? { "aria-label": props.title } : {})}
        {...(external ? { target: "_blank", rel: "noopener noreferrer nofollow" } : {})}
        className="text-ink underline decoration-ink-2/50 underline-offset-2 hover:decoration-ink"
      >
        {children}
      </a>
    );
  },
  // A formula KaTeX could not read keeps its source text but not the parser's message in a tooltip.
  span: ({ node: _node, title: _title, ...props }) => <span {...props} />,
  // No image is fetched from a pack: say what it shows instead.
  img: ({ node: _node, alt }) => (alt ? <span className="italic text-ink-2">[{alt}]</span> : null),
};

export interface MarkdownProps {
  children: string;
  className?: string;
  /** Render as one line of inline text (for a short option or label) instead of paragraphs. */
  inline?: boolean;
  /** The language of the text, when it is not the page's. */
  lang?: string;
}

/** Block Markdown, or inline when `inline` is set. Memoised: a streaming answer re-renders once per chunk. */
export const Markdown = memo(function Markdown({ children, className, inline = false, lang }: MarkdownProps): ReactNode {
  const body = (
    <ReactMarkdown
      remarkPlugins={REMARK}
      rehypePlugins={REHYPE}
      components={inline ? { ...COMPONENTS, p: ({ node: _node, children: c }) => <>{c}</> } : COMPONENTS}
      // Link addresses use react-markdown's default filter: http, https, mailto and a few more; never javascript: or data:.
    >
      {children}
    </ReactMarkdown>
  );
  const shared = cn("[&_math]:text-[1.05em] [&_math[display=block]]:my-3 [&_math[display=block]]:overflow-x-auto", className);
  return inline ? (
    <span lang={lang} className={shared}>
      {body}
    </span>
  ) : (
    <div lang={lang} className={cn("break-words font-reading", shared)}>
      {body}
    </div>
  );
});
