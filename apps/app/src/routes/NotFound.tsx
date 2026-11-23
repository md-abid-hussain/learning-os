import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { useTitle } from "@/lib/useTitle";

export function NotFound() {
  useTitle("Not found");
  return (
    <div className="max-w-[720px] pt-6">
      <h1 className="font-serif text-h2">We couldn't find that page</h1>
      <p className="mt-3 text-ink-2">The link may be old. Home has everything you were working on.</p>
      <Button asChild className="mt-6"><Link to="/">Go to Home</Link></Button>
    </div>
  );
}
