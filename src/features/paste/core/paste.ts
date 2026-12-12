import type { Digest } from "../../../core/contract/digest-schema.ts";
import type { SuppliedPage } from "../../../core/contract/supplied-page.ts";
import type { ThreadAnswers } from "../../../core/contract/thread-answers.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import type { Closed } from "../../../core/kernel/restore-hold.ts";
import type { Budgeted } from "../../access/core/agent-token-budget.ts";
import type { Caller } from "../../access/core/caller.ts";
import { admitted } from "../../item/core/admission.ts";
import { pageLinkRefusal, savePage } from "./page-save.ts";
import type { PageSaveResult } from "./page-save.ts";
import { saveItem } from "./save-link.ts";
import type { SaveResult } from "./save-link.ts";
import { FILL_NEEDS_CONTENT, saveThread } from "./thread-paste.ts";
import type { ThreadPasteResult } from "./thread-paste.ts";
import type { ContentPolicy } from "./thread-requirements.ts";

interface Supplied {
  readonly policy: ContentPolicy;
  readonly digest?: Digest | undefined;
  readonly content?: ThreadAnswers | undefined;
  readonly page?: SuppliedPage | undefined;
  readonly fill?: true | undefined;
}

type Pasted = ThreadPasteResult | PageSaveResult | SaveResult;

type OwnerCaller = Extract<Caller, { readonly kind: "owner" }>;

const ONE_OF_TWO = "a link takes content or a page, not both";

function savedBy(
  ports: Ports,
  absoluteUrl: string,
  caller: Caller,
  { digest, content, page, fill, policy }: Readonly<Supplied>,
): Promise<Pasted> {
  if (fill === true && content === undefined) {
    return Promise.resolve(FILL_NEEDS_CONTENT);
  }

  if (page !== undefined) {
    return content === undefined
      ? savePage(ports, absoluteUrl, digest, page, caller, policy)
      : Promise.resolve({ kind: "invalid", field: "page", reason: ONE_OF_TWO });
  }

  if (content === undefined) return saveItem(ports, absoluteUrl, digest, "refresh", caller);

  return saveThread(ports, absoluteUrl, {
    digest,
    answers: content,
    policy: fill === true ? "fill" : policy,
    caller,
  });
}

export function pasteLink(
  ports: Ports,
  absoluteUrl: string,
  caller: Readonly<OwnerCaller>,
  digest?: Digest,
): Promise<SaveResult | Closed>;
export function pasteLink(
  ports: Ports,
  absoluteUrl: string,
  caller: Readonly<Caller>,
  digest?: Digest,
): Promise<Budgeted<SaveResult> | Closed>;
export function pasteLink(
  ports: Ports,
  absoluteUrl: string,
  caller: Readonly<Caller>,
  digest?: Digest,
): Promise<Budgeted<SaveResult> | Closed> {
  return admitted(ports, caller, [absoluteUrl], () =>
    saveItem(ports, absoluteUrl, digest, "refresh", caller),
  );
}

export function paste(
  ports: Ports,
  absoluteUrl: string,
  caller: Caller,
  supplied: Readonly<Supplied>,
): Promise<Budgeted<Pasted> | Closed> {
  const long =
    supplied.page !== undefined && supplied.content === undefined
      ? pageLinkRefusal(absoluteUrl)
      : null;

  if (long !== null) return Promise.resolve(long);

  return admitted(ports, caller, [absoluteUrl], () =>
    savedBy(ports, absoluteUrl, caller, supplied),
  );
}
