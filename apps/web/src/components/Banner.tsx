import { CircleAlert, Info, TriangleAlert } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";

const TONES = { info: Info, warning: TriangleAlert, neutral: CircleAlert } as const;

/** A page-level banner: tone, a title, and one line of text. Shown only where an action is blocked or something needs saying. */
export function Banner({ tone, title, text }: { tone: keyof typeof TONES; title: string; text?: string }) {
  const Icon = TONES[tone];
  return (
    <div className="px-4 pt-4 min-[600px]:px-6">
      <Alert variant={tone} role="status" className="mx-auto max-w-[960px]">
        <Icon aria-hidden />
        <AlertTitle className="line-clamp-none font-semibold">{title}</AlertTitle>
        {text && <AlertDescription className="text-foreground">{text}</AlertDescription>}
      </Alert>
    </div>
  );
}
