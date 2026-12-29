import { isRedditLink } from "../../../core/contract/links.ts";
import type { SaveItemInput } from "../../../core/contract/save-wire.ts";
import type { SuppliedPage } from "../../../core/contract/supplied-page.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { whileOpen } from "../../../core/library-hold/restore-hold.ts";
import type { Closed } from "../../../core/library-hold/restore-hold.ts";
import type { Budgeted } from "../../access/core/agent-token-budget.ts";
import type { Caller } from "../../access/core/caller.ts";
import { admitted } from "./admission.ts";
import { pageLinkRefusal, savePage } from "./page-save.ts";
import type { PageSaveResult } from "./page-save.ts";
import type { Invalid } from "./paste-outcome.ts";
import { saveItem } from "./save-link.ts";
import type { SaveResult } from "./save-link.ts";
import { saveThread } from "./thread-paste.ts";
import type { ThreadPasteResult } from "./thread-paste.ts";
import type { ContentPolicy } from "./thread-requirements.ts";

interface Supplied extends Readonly<Pick<SaveItemInput, "content" | "digest">> {
  readonly policy: ContentPolicy;
  readonly page?: SuppliedPage | undefined;
}

type Pasted = ThreadPasteResult | PageSaveResult | SaveResult;

const ONE_OF_TWO = "a link takes content or a page, not both";

const ONE_X_TEXT = "an X post takes one JSON text of the post and its replies";

const REDDIT_LINK_ONLY = "a Reddit link takes no page and no content; send the link alone";

function redditRefusal(
  absoluteUrl: string,
  { content, page }: Readonly<Pick<Supplied, "content" | "page">>,
): Invalid<"content" | "page"> | null {
  if ((content === undefined && page === undefined) || !isRedditLink(absoluteUrl)) return null;

  return {
    kind: "invalid",
    field: page === undefined ? "content" : "page",
    reason: REDDIT_LINK_ONLY,
    code: "unsupported-reddit",
  };
}

function savedBy(
  ports: Ports,
  absoluteUrl: string,
  caller: Caller,
  { digest, content, page, policy }: Readonly<Supplied>,
): Promise<Pasted> {
  const refused = redditRefusal(absoluteUrl, { content, page });

  if (refused !== null) return Promise.resolve(refused);

  if (page !== undefined) {
    return content === undefined
      ? savePage(ports, absoluteUrl, digest, page, caller, policy)
      : Promise.resolve({ kind: "invalid", field: "page", reason: ONE_OF_TWO });
  }

  if (content === undefined) return saveItem(ports, absoluteUrl, digest, "refresh", caller);

  if (typeof content !== "string") {
    return Promise.resolve({ kind: "invalid", field: "content", reason: ONE_X_TEXT });
  }

  return saveThread(ports, absoluteUrl, { digest, content, policy, caller });
}

export function pasteLink(ports: Ports, absoluteUrl: string): Promise<SaveResult | Closed> {
  return whileOpen(() => saveItem(ports, absoluteUrl, undefined, "refresh", { kind: "owner" }));
}

export function paste(
  ports: Ports,
  absoluteUrl: string,
  caller: Caller,
  supplied: Readonly<Supplied>,
): Promise<Budgeted<Pasted> | Closed> {
  const long = supplied.page === undefined ? null : pageLinkRefusal(absoluteUrl);

  if (long !== null) return Promise.resolve(long);

  return admitted(ports, caller, [absoluteUrl], () =>
    savedBy(ports, absoluteUrl, caller, supplied),
  );
}
