import { useState } from "react";
import type { CloudNeed, SamplingMode, Task, Trace } from "@learning-os/kernel";
import { getKernel, useRuntime } from "@/ai/runtime";
import { useKernelRun } from "@/ai/useKernelRun";
import { REASON_SHORT } from "@/components/ai/labels";
import { RunBadge, RunHint } from "@/components/ai/RunBadge";
import { StreamText } from "@/components/ai/StreamText";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Field, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { Page, PageHead } from "@/pages/Page";
import { seconds } from "@/components/ai/labels";
import { useTitle } from "@/lib/useTitle";

/** Decoding speed after the first word, from the Kernel's own estimate of output tokens. */
function tokensPerSecond(trace: Trace): string {
  if (trace.firstChunkMs === null || trace.latencyMs <= trace.firstChunkMs) return "n/a";
  return (trace.outTokensEst / ((trace.latencyMs - trace.firstChunkMs) / 1000)).toFixed(1);
}

type Mode = "auto" | "device-only" | "cloud";

const MODES: { value: Mode; label: string }[] = [
  { value: "auto", label: "Let the Kernel decide" },
  { value: "device-only", label: "Keep on this device" },
  { value: "cloud", label: "Force the cloud" },
];

/**
 * Developer-only route: send one prompt through the Kernel and see where it ran and why. It is not a customer
 * screen (the Hybrid Lab for judges is a separate, later screen), so it carries no design-spec copy.
 */
export function KernelLab() {
  useTitle("Kernel lab");
  const runtime = useRuntime();
  const { state, run, stop } = useKernelRun();
  const [prompt, setPrompt] = useState("Explain osmosis in two sentences.");
  const [mode, setMode] = useState<Mode>("auto");
  const [sampling, setSampling] = useState<SamplingMode>("most-predictable");

  const task = (): Task => {
    const needs: CloudNeed[] | undefined = mode === "cloud" ? ["long-output"] : undefined;
    return { kind: "probe", parts: [{ type: "text", text: prompt }], privacy: mode === "device-only" ? "device-only" : "any", needs, sampling };
  };
  const planned = getKernel()?.plan(task());
  const busy = state.status === "preparing" || state.status === "streaming";

  return (
    <Page>
      <PageHead title="Kernel lab" sub="Developer only. Send one prompt through the scheduler and see where it ran and why." />

      <Card className="py-0">
        <CardContent className="space-y-4 p-5">
          <Field>
            <FieldLabel htmlFor="lab-prompt">Prompt</FieldLabel>
            <Textarea id="lab-prompt" value={prompt} onChange={(event) => setPrompt(event.target.value)} className="min-h-24" />
          </Field>

          <FieldSet>
            <FieldLegend variant="label">Routing</FieldLegend>
            <RadioGroup value={mode} onValueChange={(value) => setMode(value as Mode)} className="flex flex-wrap gap-x-6 gap-y-2">
              {MODES.map(({ value, label }) => (
                <div key={value} className="flex items-center gap-2 pointer-coarse:min-h-11">
                  <RadioGroupItem value={value} id={`lab-mode-${value}`} />
                  <label htmlFor={`lab-mode-${value}`} className="text-body">
                    {label}
                  </label>
                </div>
              ))}
            </RadioGroup>
          </FieldSet>

          <FieldSet>
            <FieldLegend variant="label">On-device sampling</FieldLegend>
            <RadioGroup value={sampling} onValueChange={(value) => setSampling(value as SamplingMode)} className="flex flex-wrap gap-x-6 gap-y-2">
              {(["most-predictable", "balanced"] as const).map((value) => (
                <div key={value} className="flex items-center gap-2 pointer-coarse:min-h-11">
                  <RadioGroupItem value={value} id={`lab-sampling-${value}`} />
                  <label htmlFor={`lab-sampling-${value}`} className="text-body">
                    {value === "most-predictable" ? "Most predictable" : "Balanced"}
                  </label>
                </div>
              ))}
            </RadioGroup>
          </FieldSet>

          <div className="flex flex-wrap items-center gap-3">
            <Button onClick={() => void run(task())} disabled={busy || !prompt.trim()} className="pointer-coarse:h-11">
              Run
            </Button>
            {planned && planned.action === "run" && <RunHint target={planned.target} />}
            {planned && (
              <span className="font-mono text-caption text-muted-foreground">
                plan: {planned.action === "run" ? `${planned.target} · ${planned.mode} · ${planned.reason}` : `${planned.action} · ${planned.reason}`}
              </span>
            )}
          </div>
        </CardContent>
      </Card>

      <section aria-labelledby="lab-answer" className="space-y-2">
        <h2 id="lab-answer" className="font-display text-title-s font-semibold">
          Answer
        </h2>
        {state.status === "idle" ? (
          <p className="text-body text-muted-foreground">Nothing has run yet. Run a prompt to see its answer here.</p>
        ) : (
          <StreamText state={state} onStop={stop} onRetry={() => void run(task())} />
        )}
      </section>

      <section aria-labelledby="lab-traces" className="space-y-2">
        <h2 id="lab-traces" className="font-display text-title-s font-semibold">
          Recent traces
        </h2>
        {runtime.traces.length === 0 ? (
          <p className="text-body text-muted-foreground">Each run adds a row showing where it ran, why, and how long it took.</p>
        ) : (
          <div className="overflow-x-auto rounded-lg border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Ran on</TableHead>
                  <TableHead>Mode</TableHead>
                  <TableHead>Reason</TableHead>
                  <TableHead>Sampling</TableHead>
                  <TableHead className="text-right">First word</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                  <TableHead className="text-right">Tokens out</TableHead>
                  <TableHead className="text-right">Tokens/s</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {runtime.traces.map((trace) => (
                  <TableRow key={trace.taskId}>
                    <TableCell>
                      <RunBadge target={trace.target} fellBack={trace.fellBack} reason={REASON_SHORT[trace.reason]} trace={trace} />
                    </TableCell>
                    <TableCell className="font-mono text-caption">{trace.mode}</TableCell>
                    <TableCell className="font-mono text-caption">{trace.reason}</TableCell>
                    <TableCell className="font-mono text-caption">{trace.target === "device" ? (trace.sampling ?? "n/a") : "n/a"}</TableCell>
                    <TableCell className="text-right font-mono text-caption tabular-nums">{seconds(trace.firstChunkMs)}</TableCell>
                    <TableCell className="text-right font-mono text-caption tabular-nums">{seconds(trace.latencyMs)}</TableCell>
                    <TableCell className="text-right font-mono text-caption tabular-nums">~{trace.outTokensEst}</TableCell>
                    <TableCell className="text-right font-mono text-caption tabular-nums">{tokensPerSecond(trace)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </section>
    </Page>
  );
}
