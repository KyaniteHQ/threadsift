import { vi } from "vitest";

export async function withSteppedClock(
  work: (step: (milliseconds: number) => Promise<void>) => Promise<void>,
): Promise<void> {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });

  const timeout = vi.spyOn(AbortSignal, "timeout").mockImplementation((milliseconds) => {
    const controller = new AbortController();

    setTimeout(() => {
      controller.abort(new DOMException("The time is over.", "TimeoutError"));
    }, milliseconds);

    return controller.signal;
  });

  try {
    await work(async (milliseconds) => {
      await vi.advanceTimersByTimeAsync(milliseconds);
    });
  } finally {
    timeout.mockRestore();
    vi.useRealTimers();
  }
}
