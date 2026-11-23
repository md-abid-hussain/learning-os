import { Chip } from "@/components/ui/chip";
import { Reveal } from "@/components/fx";
import { useTitle } from "@/lib/useTitle";

interface StubPageProps {
  title: string;
  /** One line on what the screen will do, from docs/redesign/product-spec.md. */
  blurb: string;
  /** The work package that replaces this stub (docs/redesign/build-plan.md §3). */
  owner: string;
}

/** Placeholder for a route whose screen has not landed. A screen package deletes its stub's use of this and renders the real screen. */
export function StubPage({ title, blurb, owner }: StubPageProps) {
  useTitle(title);
  return (
    <Reveal className="max-w-[720px] pt-6">
      <Chip tone="outline" className="mb-5">Coming in {owner}</Chip>
      <h1 className="font-serif text-h2 text-ink">{title}</h1>
      <p className="mt-4 text-body text-ink-2">{blurb}</p>
    </Reveal>
  );
}
