import {
  RELAY_PRESENCE_MS,
  RELAY_RESULT_MS,
  relayRequest,
  replyTo,
} from "../../../src/core/contract/reddit-relay-contract.ts";
import type {
  Posted,
  RedditConnectState,
} from "../../../src/core/contract/reddit-relay-contract.ts";

export type ExtensionAnswer = RedditConnectState | "missing" | "unconfirmed";

export function askExtension(): Promise<ExtensionAnswer> {
  const id = crypto.randomUUID();

  return new Promise((resolve) => {
    const listening = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;

    const finish = (answer: ExtensionAnswer): void => {
      clearTimeout(timer);
      listening.abort();
      resolve(answer);
    };

    const wait = (ms: number, otherwise: ExtensionAnswer): void => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        finish(otherwise);
      }, ms);
    };

    wait(RELAY_PRESENCE_MS, "missing");

    window.addEventListener(
      "message",
      ({ source, origin, data }: Readonly<Posted>) => {
        const reply = source === window && origin === location.origin ? replyTo(data, id) : null;

        if (reply?.kind === "working") wait(RELAY_RESULT_MS, "unconfirmed");

        if (reply?.kind === "state") finish(reply.state);
      },
      { signal: listening.signal },
    );

    window.postMessage(relayRequest(id), location.origin);
  });
}
