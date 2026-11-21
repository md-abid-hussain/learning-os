import type { TaskKind } from "@learning-os/kernel";
import { cloudReasonLabel } from "@/components/ai/ShareMeter";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { COST_ASSUMPTION, formatMicros } from "./costModel";
import { MIN_TIMED_ANSWERS, type Speed, type UsageStats } from "./usageStats";

const KIND_LABEL: Partial<Record<TaskKind, string>> = {
  explain: "Explanations",
  grade: "Grading written answers",
  "grade.ink": "Reading handwriting",
  hint: "Hints",
  quiz: "Quizzes",
  plan: "Daily plans",
  classify: "Sorting",
  cleanup: "Tidying text",
  transcribe: "Turning speech into text",
  speak: "Audio lessons: voice",
  "audio.script": "Audio lessons: script",
  teachback: "Checking explanations",
  solve: "Worked solutions",
  chat: "Chat",
  research: "Research",
  "pack.outline": "Pack builds",
  "pack.section": "Pack builds",
  "pack.diagram": "Pack builds",
  "pack.verify": "Pack builds",
  "pack.quick": "Pack builds",
  agent: "Assistant",
};

export const kindLabel = (kind: TaskKind) => KIND_LABEL[kind] ?? kind;

/** Task kinds shown under the one name a person knows them by, so five pack-build kinds read as one row. */
export function byFeature(kinds: UsageStats["kinds"]): { label: string; device: number; cloud: number }[] {
  const rows = new Map<string, { device: number; cloud: number }>();
  for (const { kind, device, cloud } of kinds) {
    const row = rows.get(kindLabel(kind)) ?? { device: 0, cloud: 0 };
    rows.set(kindLabel(kind), { device: row.device + device, cloud: row.cloud + cloud });
  }
  return [...rows].map(([label, sums]) => ({ label, ...sums })).sort((a, b) => b.device + b.cloud - (a.device + a.cloud) || a.label.localeCompare(b.label));
}

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

function SpeedCell({ speed }: { speed: Speed }) {
  if (speed.p50 === null) return <span className="text-muted-foreground">{speed.n === 0 ? "–" : `Not enough answers yet (${speed.n} of ${MIN_TIMED_ANSWERS})`}</span>;
  return (
    <span className="tabular-nums">
      {seconds(speed.p50)}
      <span className="block text-caption text-muted-foreground">slowest 10%: {seconds(speed.p90 ?? speed.p50)}</span>
    </span>
  );
}

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <Card className="gap-1 py-4">
      <CardContent className="space-y-1 px-5">
        <p className="text-caption text-muted-foreground">{label}</p>
        <p className="font-display text-title-l font-semibold tabular-nums">{value}</p>
        {note && <p className="text-caption text-muted-foreground">{note}</p>}
      </CardContent>
    </Card>
  );
}

/**
 * The Usage figures for one set of runs: where AI work ran, why some used the cloud, how fast answers came, and the
 * estimated cloud cost the device kept off the bill. Money is shown only where `showMoney` is set (owners and admins).
 */
export function UsageReport({ stats, showMoney }: { stats: UsageStats; showMoney: boolean }) {
  if (stats.total === 0) {
    return <p className="text-body text-muted-foreground">Nothing has run in this period yet. Figures appear here as AI answers are made.</p>;
  }
  const percent = Math.round((stats.share ?? 0) * 100);
  const features = byFeature(stats.kinds);
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 @min-[560px]/stage:grid-cols-3">
        <Stat label="AI tasks run on this device" value={`${percent}%`} note={`${stats.device} of ${stats.total} tasks`} />
        <Stat label="Cloud tasks" value={String(stats.cloud)} note={stats.cloud === 0 ? "Everything stayed on the device" : undefined} />
        {showMoney ? (
          <Stat
            label="Estimated cloud cost avoided [est.]"
            value={formatMicros(stats.avoidedMicros)}
            note={`If the ${stats.device} on-device tasks had run in the cloud`}
          />
        ) : (
          <Stat label="Tokens handled on this device" value={stats.deviceTokens.toLocaleString()} note="Input and output, estimated by the Kernel" />
        )}
      </div>

      <Card className="gap-3 py-5">
        <CardContent className="space-y-3 px-5">
          <h2 className="font-display text-title-s font-semibold">Measured speed</h2>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Time</TableHead>
                <TableHead>On this device</TableHead>
                <TableHead>Cloud</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableRow>
                <TableCell>To the first word</TableCell>
                <TableCell><SpeedCell speed={stats.firstWord.device} /></TableCell>
                <TableCell><SpeedCell speed={stats.firstWord.cloud} /></TableCell>
              </TableRow>
              <TableRow>
                <TableCell>To the whole answer</TableCell>
                <TableCell><SpeedCell speed={stats.whole.device} /></TableCell>
                <TableCell><SpeedCell speed={stats.whole.cloud} /></TableCell>
              </TableRow>
            </TableBody>
          </Table>
          <p className="text-caption text-muted-foreground">
            Measured on this device from the time of asking, median of timed answers. Device speed depends on the hardware, and the first answer after the page opens can be slower.
          </p>
        </CardContent>
      </Card>

      <Card className="gap-3 py-5">
        <CardContent className="space-y-3 px-5">
          <h2 className="font-display text-title-s font-semibold">By feature</h2>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Feature</TableHead>
                <TableHead className="text-right">On this device</TableHead>
                <TableHead className="text-right">Cloud</TableHead>
                <TableHead className="text-right">Share on device</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {features.map((row) => (
                <TableRow key={row.label}>
                  <TableCell>{row.label}</TableCell>
                  <TableCell className="text-right tabular-nums">{row.device}</TableCell>
                  <TableCell className="text-right tabular-nums">{row.cloud}</TableCell>
                  <TableCell className="text-right tabular-nums">{Math.round((row.device / (row.device + row.cloud)) * 100)}%</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {stats.cloud > 0 && (
        <Card className="gap-3 py-5">
          <CardContent className="space-y-4 px-5">
            <div className="space-y-1">
              <h2 className="font-display text-title-s font-semibold">Why tasks used the cloud</h2>
              <ul className="space-y-0.5 text-body text-muted-foreground">
                {stats.cloudReasons.map(({ reason, count }) => (
                  <li key={reason} className="tabular-nums">
                    {count} · {cloudReasonLabel(reason)}
                  </li>
                ))}
              </ul>
            </div>
            <div className="space-y-1">
              <h3 className="text-caption font-medium">Started on the device, finished in the cloud</h3>
              {stats.escalations.length === 0 ? (
                <p className="text-body text-muted-foreground">None. No task needed a second opinion.</p>
              ) : (
                <ul className="space-y-0.5 text-body text-muted-foreground">
                  {stats.escalations.map(({ reason, count }) => (
                    <li key={reason} className="tabular-nums">
                      {count} · {cloudReasonLabel(reason)}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      <p className="text-caption text-muted-foreground">
        Counts are the Kernel's record of each finished AI task on this device.
        {showMoney && ` ${COST_ASSUMPTION}`}
        {stats.estimatedRuns > 0 && ` ${stats.estimatedRuns} of the on-device tasks have token counts the Kernel estimated.`}
      </p>
    </div>
  );
}
