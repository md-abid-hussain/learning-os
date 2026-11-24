import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createUpdater } from "./updater";

type Options = { onNeedRefresh: () => void; onNeedReload: () => void };

/** A fake of the library's register function: captures its options and the activate call. */
function fakeRegister() {
  let options!: Options;
  const activate = vi.fn(async () => {});
  const register = (o: Options) => {
    options = o;
    return activate;
  };
  return { register, activate, options: () => options };
}

describe("update flow in one tab", () => {
  const reload = vi.fn();
  beforeEach(() => {
    reload.mockReset();
    vi.stubGlobal("window", { location: { reload } });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("does not reload a tab that never pressed Reload", async () => {
    const fake = fakeRegister();
    const prompt = vi.fn();
    const apply = createUpdater(fake.register, prompt);
    fake.options().onNeedReload(); // the controller changed but this tab never pressed Reload
    expect(reload).not.toHaveBeenCalled();
    expect(prompt).toHaveBeenCalledTimes(1);
  });

  it("click first: activates the worker, then reloads when it takes control", async () => {
    const fake = fakeRegister();
    const apply = createUpdater(fake.register, vi.fn());
    await apply();
    expect(fake.activate).toHaveBeenCalledWith(true);
    expect(reload).not.toHaveBeenCalled();
    fake.options().onNeedReload();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("another tab activated it: no reload, prompt again, and Reload then reloads at once without waiting for the library", async () => {
    const fake = fakeRegister();
    const prompt = vi.fn();
    const apply = createUpdater(fake.register, prompt);
    fake.options().onNeedReload();
    expect(reload).not.toHaveBeenCalled();
    expect(prompt).toHaveBeenCalledTimes(1);
    await apply();
    expect(reload).toHaveBeenCalledTimes(1);
    expect(fake.activate).not.toHaveBeenCalled();
  });

  it("a tab that reloaded for the other tab's update does not reload on its own for a later version", async () => {
    const fake = fakeRegister();
    const apply = createUpdater(fake.register, vi.fn());
    fake.options().onNeedReload();
    await apply(); // reloads at once; the page is replaced, so this updater is gone
    reload.mockReset();
    fake.options().onNeedReload(); // a later controller change in the same (old) page
    expect(reload).not.toHaveBeenCalled();
  });
});
