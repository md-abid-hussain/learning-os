import type { Pack } from "@learning-os/schema";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { useUnitStart } from "../lib/useUnitStart";
import { packBase } from "../lib/paths";

/** "Start" or "Continue" for one unit: the same target as on Home (the unit's next step). Until progress is read it says "Open" and goes to the overview. */
export function UnitStartButton({ pack }: { pack: Pack }) {
  const start = useUnitStart(pack);
  return (
    <Button asChild>
      <Link to={start?.to ?? packBase(pack.id)}>{start?.label ?? "Open"}</Link>
    </Button>
  );
}
