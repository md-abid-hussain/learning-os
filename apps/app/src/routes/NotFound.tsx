import { Link } from "react-router";
import { useTitle } from "@/lib/useTitle";

/** One line and a way home, centred in the panel (mockup NotFound). */
export function NotFound() {
  useTitle("Not found");
  return (
    <div className="flex min-h-[60vh] items-center justify-center">
      <div className="mb-20 flex max-w-[400px] flex-col items-center gap-2 text-center">
        <h1 className="text-h3">We couldn't find that page</h1>
        <Link to="/" className="text-small text-ink-2 underline decoration-ink-2/50 underline-offset-[3px] hover:text-ink">
          Go to Home
        </Link>
      </div>
    </div>
  );
}
