import sample from "./samples/sample-math-8.json";
import type { PackRepository } from "./repository";

export const SAMPLE_PACK_ID = "sample-math-8";

const flagFor = (workspaceId: string) => `sample-added:${workspaceId}`;

/**
 * Put the bundled sample chapter in a workspace the first time the app opens it. It is added once: a learner who
 * deletes it does not get it back. The sample is checked like any other pack when it is saved.
 */
export async function ensureSamplePack(repo: PackRepository, workspaceId: string): Promise<void> {
  if (await repo.getFlag(flagFor(workspaceId))) return;
  if ((await repo.get(workspaceId, SAMPLE_PACK_ID)) === null) {
    await repo.save(workspaceId, sample, { version: 1, origin: "sample" });
  }
  await repo.setFlag(flagFor(workspaceId));
}
