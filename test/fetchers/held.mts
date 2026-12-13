import type { Fetcher } from "../../src/core/kernel/fetcher.ts";
import { hostOf } from "./words.mts";

let release = (): void => undefined;

const released = new Promise<void>((resolve) => {
  release = resolve;
});

export const failRefresh = (): void => {
  release();
};

export default {
  matches: (url) => hostOf(url) === "held.test",
  fetch: () =>
    released.then(() => {
      throw new Error("HELDMESSAGE the refresh fails");
    }),
} satisfies Fetcher;
