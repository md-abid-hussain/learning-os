import { z } from "zod";
import { KernelError, runStructured, type Kernel, type Task, type Trace } from "@learning-os/kernel";
import { applyProposal, type ProposedDay, type WeekDay } from "./week";

const ReplySchema = z.object({
  days: z
    .array(z.object({ tags: z.array(z.string().trim().min(1).max(80)).max(6), rest: z.boolean() }))
    .length(7),
});

/** The cloud rearrange. The learner asked for the cloud, so the Kernel does not start it on the device. */
export function rearrangeTask(days: readonly WeekDay[], minutes: number): Task {
  const lines = days.map((day) => `${day.label}: ${day.rest ? "Rest day" : day.tags.map((tag) => tag.label).join(", ") || "Nothing due"}`).join("\n");
  return {
    kind: "plan",
    needs: ["learner-chose-cloud"],
    system:
      "Rearrange this learner's next 7 days. Keep the same order of days. Keep a rest day as a rest day. Use only the topics already in the week, spread so each working day is about the minutes given. Return only JSON: {\"days\":[{\"tags\":[\"short topic\"],\"rest\":false}] } with exactly 7 days.",
    parts: [{ type: "text", text: `Minutes on a working day: ${minutes}\n${lines}` }],
    maxOutputTokens: 400,
  };
}

export type RearrangeResult =
  | { status: "proposal"; days: WeekDay[]; trace: Trace }
  | { status: "queued"; jobId: string }
  | { status: "allowance" }
  | { status: "failed" };

export async function askRearrange(kernel: Kernel, days: readonly WeekDay[], minutes: number): Promise<RearrangeResult> {
  try {
    const result = await runStructured(kernel, rearrangeTask(days, minutes), ReplySchema);
    if (result.status === "queued") return { status: "queued", jobId: result.jobId };
    const proposal: ProposedDay[] = result.value.days;
    const trace = result.runs.at(-1)?.trace;
    if (!trace) return { status: "failed" };
    return { status: "proposal", days: applyProposal(days, proposal), trace };
  } catch (error) {
    if (error instanceof KernelError && error.code === "CLOUD_LIMIT_REACHED") return { status: "allowance" };
    return { status: "failed" };
  }
}

/** A queued rearrange's text, checked with the same schema, then laid onto these days. Null when it is not that JSON. */
export function proposalFromText(days: readonly WeekDay[], text: string): WeekDay[] | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  const checked = ReplySchema.safeParse(parsed);
  if (!checked.success) return null;
  return applyProposal(days, checked.data.days);
}
