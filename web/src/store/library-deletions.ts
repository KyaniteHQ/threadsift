import type { RefObject } from "react";

import { signedOut } from "../base/calls.ts";
import { instanceNow } from "../base/instance-clock.ts";
import { showOtherVersion } from "../base/version-message.ts";
import type { LibraryDatabase } from "../data/database-context.ts";
import { deleteItem } from "./delete-api.ts";
import { closeDeletionMessage, tellDeletion } from "./deletion-messages.ts";
import type { Refusal } from "./deletion.ts";
import { createDeletions } from "./deletions.ts";
import type { Deletions } from "./deletions.ts";
import type { LibraryItems } from "./library-items.ts";

function after(ms: number, run: () => void): () => void {
  const timer = window.setTimeout(run, ms);

  return () => {
    window.clearTimeout(timer);
  };
}

function refusedBy(recheck: () => void) {
  return (refusal: Refusal): void => {
    switch (refusal) {
      case "signed-out":
        signedOut();
        break;
      case "signed-in-again":
      case "library-changed":
        recheck();
        break;
      case "no-route":
        showOtherVersion();
        break;
      case "refused":
        break;
      default:
        refusal satisfies never;
    }
  };
}

export function libraryDeletions(
  { name, recheck }: Pick<LibraryDatabase, "name" | "recheck">,
  signIn: Readonly<RefObject<string | null>>,
  items: Pick<LibraryItems, "keep" | "reload">,
): Deletions {
  const deletions = createDeletions(
    {
      send: async (id, request) => {
        const askedAt = performance.now();
        const answer = await deleteItem(name, id, request);

        if ("item" in answer) items.keep(answer.item, askedAt);

        return answer;
      },
      instanceNow,
      now: Date.now,
      after,
    },
    {
      signIn: () => signIn.current,
      gone: items.reload,
      kept: items.reload,
      refused: refusedBy(recheck),
      tell: (item, notice) => {
        tellDeletion(deletions, item, notice);
      },
      silence: closeDeletionMessage,
    },
  );

  return deletions;
}
