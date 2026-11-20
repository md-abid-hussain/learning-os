import { Link } from "react-router";
import { Compass, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia } from "@/components/ui/empty";
import { useTitle } from "@/lib/useTitle";
import { Page } from "./Page";

/**
 * "Not found" and "No access". The design names these states but has no board for them, so the copy here is
 * new and short; it should be reviewed with the next design pass.
 */
export function NotFound({ home }: { home: string }) {
  useTitle("Page not found");
  return (
    <Page>
      <Empty className="rounded-lg border bg-card">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Compass aria-hidden />
          </EmptyMedia>
          <h1 tabIndex={-1} className="font-display text-title-m font-semibold outline-none">
            We can't find that page
          </h1>
          <EmptyDescription>It may have moved, or the link may be incomplete.</EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button asChild className="pointer-coarse:h-11">
            <Link to={home}>Go to your workspace</Link>
          </Button>
        </EmptyContent>
      </Empty>
    </Page>
  );
}

export function NoAccess({ home }: { home: string }) {
  useTitle("No access");
  return (
    <Page>
      <Empty className="rounded-lg border bg-card">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Lock aria-hidden />
          </EmptyMedia>
          <h1 tabIndex={-1} className="font-display text-title-m font-semibold outline-none">
            You don't have access to this
          </h1>
          <EmptyDescription>It isn't part of your role in this workspace, or you're no longer a member. Ask a workspace owner or admin if you think it should be.</EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button asChild className="pointer-coarse:h-11">
            <Link to={home}>Go to your workspace</Link>
          </Button>
        </EmptyContent>
      </Empty>
    </Page>
  );
}

/** A route the specs name whose screen is built in a later wave. Navigation to it works; the screen is a stub. */
export function NotBuilt({ title, wave }: { title: string; wave: string }) {
  useTitle(title);
  return (
    <Page>
      <header className="space-y-1">
        <h1 tabIndex={-1} className="font-display text-title-l font-semibold outline-none">
          {title}
        </h1>
        <p className="text-body text-muted-foreground">This screen is built in {wave}.</p>
      </header>
    </Page>
  );
}
