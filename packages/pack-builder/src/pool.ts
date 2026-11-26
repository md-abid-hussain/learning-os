/**
 * Run `worker` over `items` with at most `limit` in flight. A worker that throws stops new work from starting;
 * the pool waits for the ones already running and then rethrows the first error.
 */
export async function runPool<T>(items: T[], limit: number, worker: (item: T) => Promise<void>, onFirstError?: (error: unknown) => void): Promise<void> {
  let next = 0;
  let failed = false;
  let firstError: unknown;
  const lane = async () => {
    while (!failed && next < items.length) {
      const item = items[next++] as T;
      try {
        await worker(item);
      } catch (error) {
        if (!failed) {
          firstError = error;
          // Lets the caller cancel the calls the other lanes already have in flight.
          onFirstError?.(error);
        }
        failed = true;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, lane));
  if (failed) throw firstError;
}
