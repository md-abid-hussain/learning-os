import { defineConfig } from "vitest/config";

// All files share one Firestore emulator, so they must not run at the same time.
export default defineConfig({ test: { fileParallelism: false, testTimeout: 30000, hookTimeout: 60000 } });
