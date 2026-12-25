import type { RefObject } from "react";

import { signedOut } from "../base/calls.ts";
import { instanceNow } from "../base/instance-clock.ts";
import { showOtherVersion } from "../base/version-message.ts";
import type { LibraryDatabase } from "../data/database-context.ts";
import { forgetDrafts } from "../data/database-storage.ts";
import type { Copies } from "./copies.ts";
import { deleteItem } from "./delete-api.ts";
import { closeDeletionMessage, tellDeletion } from "./deletion-messages.ts";
import type { Refusal } from "./deletion.ts";
import { createDeletions } from "./deletions.ts";
import type { Deletions, Hidden } from "./deletions.ts";

export interface DrawnLibrary extends Copies {
  readonly reload: () => void;
}

function after(ms: number, run: () => void): () => void {
  const timer = window.setTimeout(run, ms);

  return () => {
    window.clearTimeout(timer);
  };
}

export function deletingOf(hidden: Hidden): ReadonlyArray<number> {
  return [...hidden].flatMap(([id, hiding]) => (hiding === "gone" ? [] : [id])).toReversed();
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
  drawn: () => DrawnLibrary | null,
  hides: () => void,
): Deletions {
  const deletions = createDeletions(
    {
      send: (id, request) => deleteItem(name, id, request),
      instanceNow,
      now: Date.now,
      after,
    },
    {
      signIn: () => signIn.current,
      hides,
      gone: (id) => {
        forgetDrafts(name, id);
        drawn()?.reload();
      },
      kept: (item) => {
        if (item !== null) drawn()?.take(item, "read");

        drawn()?.reload();
      },
      refused: refusedBy(recheck),
      tell: (item, notice) => {
        tellDeletion(deletions, item, notice);
      },
      silence: closeDeletionMessage,
    },
  );

  return deletions;
}
