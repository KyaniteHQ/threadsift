import { MESSAGES, partsOf } from "../web/src/base/messages.ts";

export const shownTexts = (): ReadonlyArray<string> =>
  MESSAGES.shown().map((message) => {
    const { before, title, after } = partsOf(message);

    return `${before}${title ?? ""}${after}`;
  });

export function closeMessages(): void {
  for (const { key } of MESSAGES.shown()) MESSAGES.close(key);
}
