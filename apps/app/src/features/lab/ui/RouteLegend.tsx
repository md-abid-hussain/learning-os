import { Chip } from "@/components/ui/chip";

/**
 * What the two routes mean, in a few words, on every Lab tab: the Lab is where the device and the cloud are compared, so the
 * words "Device" and "Cloud" are defined before any number uses them. The colours are the same as the route chips on answers.
 */
export function RouteLegend() {
  return (
    <ul aria-label="Where AI runs" className="flex flex-wrap gap-x-5 gap-y-2 text-small text-ink-2">
      <li className="flex items-center gap-2">
        <Chip tone="device">Device</Chip>
        Runs here. Private, works offline.
      </li>
      <li className="flex items-center gap-2">
        <Chip tone="cloud">Cloud</Chip>
        Gemini. Larger, needs a connection.
      </li>
    </ul>
  );
}
