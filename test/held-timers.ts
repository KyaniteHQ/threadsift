import { onTestFinished, vi } from "vitest";

export function heldTimers(): () => void {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  onTestFinished(() => {
    vi.useRealTimers();
  });

  return () => {
    vi.runAllTimers();
    vi.useRealTimers();
  };
}
