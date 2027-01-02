import type { SuppliedDigest } from "../../../core/contract/digest-schema.ts";
import { utf8Length } from "../../../core/contract/encoding.ts";
import { isFencedText } from "../../../core/contract/fenced-text.ts";
import { REPLACING_TEXT } from "../../../core/contract/fetch-results.ts";
import type { TextDoubt } from "../../../core/contract/fetch-results.ts";
import { restoreTakes } from "../../../core/contract/file-references.ts";
import { asksForMore, textSize } from "../../../core/contract/page-look.ts";
import type { XReadNote } from "../../../core/contract/x-read-note.ts";
import { NO_FILES } from "../../../core/jobs/job-outcome.ts";
import type { ClaimedIntakeJob, JobPorts } from "../../../core/jobs/job-outcome.ts";
import { report } from "../../../core/kernel/failure-log.ts";
import { NOTHING_READ } from "../../source/core/details.ts";
import type { Concluded } from "../../source/core/details.ts";
import type { StoredThread } from "../../source/core/stored-thread.ts";
import { publishFetched } from "./item-publish.ts";
import type { FetchedContent } from "./item-publish.ts";
import { placePostText } from "./post-text-files.ts";
import type { PlacedText } from "./post-text-files.ts";
import { postTextOf } from "./post-text.ts";
import { replacedContent } from "./replaced-content.ts";
import type { ReplacedContent } from "./replaced-content.ts";
import { fetchedThread, postTextOf as freshTextOf } from "./settle.ts";
import { storeMedia } from "./store-media.ts";

const SHORTER_BY = 2;

const TEXT_UNCHANGED: PlacedText = { columns: null, files: NO_FILES };

type Read = Extract<Concluded, { status: "ok" }>;

function refusalOf(
  { doubt, sent }: Readonly<Pick<Read, "doubt" | "sent">>,
  fresh: string,
  held: string,
  replacing: boolean,
): TextDoubt | null {
  if (replacing && doubt !== "cut") return null;

  const size = textSize(fresh);
  const heldSize = textSize(held);

  if (doubt === "cut" && size < heldSize && !asksForMore(held, heldSize)) return "wall";

  if (replacing || size * SHORTER_BY >= heldSize) return null;

  return sent === true ? "sent-shorter" : "shorter";
}

const HOLDS_CODE = {
  file: isFencedText,
  gist: (held: string) => held.endsWith("\n"),
} as const;

async function heldInOtherForm(
  files: JobPorts["files"],
  itemId: number,
  { code }: Readonly<Read>,
  { text: [[item]] }: Readonly<ReplacedContent>,
): Promise<string | null> {
  if (code === undefined || item === undefined) return null;

  const held = await postTextOf(files, itemId, item);

  return held !== null && HOLDS_CODE[code.form](held) === (code.read !== "whole") ? held : null;
}

async function doubtOfReplacing(
  files: JobPorts["files"],
  itemId: number,
  fetched: Readonly<Read>,
  { text: [[item]] }: Readonly<ReplacedContent>,
  otherForm: string | null,
): Promise<TextDoubt | null> {
  if (item?.held !== true) return null;

  const { code } = fetched;

  if (otherForm !== null && code !== undefined && code.read !== "drawn") {
    return code.read === "whole" ? null : code.read;
  }

  const { content } = fetched.found;

  if (content?.kind === "link") return fetched.doubt ?? "no-text";

  if (content?.kind !== "article") return null;

  const held = await postTextOf(files, itemId, item);

  return held === null
    ? null
    : refusalOf(fetched, content.postText, held, item.fetch === REPLACING_TEXT);
}

function heldKept(
  { written }: Readonly<{ written: ReadonlyArray<string> }>,
  concluded: Concluded,
  supplied: Readonly<SuppliedDigest> | null,
): FetchedContent {
  return {
    concluded,
    columns: null,
    images: [],
    files: { written, superseded: written },
    supplied,
  };
}

async function settledContent(
  ports: JobPorts,
  job: Readonly<ClaimedIntakeJob>,
  fetched: Readonly<Concluded>,
  deadline: AbortSignal,
  supplied: Readonly<SuppliedDigest> | null,
): Promise<FetchedContent> {
  const stored = await storeMedia(ports, job, fetched, deadline);
  const postText = freshTextOf(stored.fetched);
  const text =
    postText === undefined
      ? undefined
      : { postText, replaced: await replacedContent(ports.db, job.itemId) };

  if (
    stored.fetched.status === "ok" &&
    !restoreTakes("post-text", utf8Length(text?.postText ?? ""))
  ) {
    return heldKept(
      stored,
      {
        ...stored.fetched,
        found: { ...stored.fetched.found, content: NOTHING_READ.content },
        doubt: "too-large",
      },
      supplied,
    );
  }

  const otherForm =
    text === undefined || stored.fetched.status !== "ok"
      ? null
      : await heldInOtherForm(ports.files, job.itemId, stored.fetched, text.replaced);

  const doubt =
    text === undefined || stored.fetched.status !== "ok"
      ? null
      : await doubtOfReplacing(ports.files, job.itemId, stored.fetched, text.replaced, otherForm);

  if (doubt !== null && stored.fetched.status === "ok") {
    return heldKept(stored, { ...stored.fetched, found: NOTHING_READ, doubt }, supplied);
  }

  const placed =
    text === undefined
      ? TEXT_UNCHANGED
      : await placePostText(ports, job, text.postText, text.replaced.files);

  return {
    concluded: stored.fetched,
    columns: placed.columns,
    images: stored.rows,
    files: {
      written: [...placed.files.written, ...stored.written],
      superseded: placed.files.superseded,
    },
    replaced: text?.replaced,
    formerPost: otherForm ?? undefined,
    supplied,
  };
}

export async function settledFetch(
  ports: JobPorts,
  job: Readonly<ClaimedIntakeJob>,
  fetched: Readonly<Concluded>,
  deadline: AbortSignal,
  supplied: Readonly<SuppliedDigest> | null,
) {
  const content = await settledContent(ports, job, fetched, deadline, supplied);
  const { concluded } = content;

  if (concluded.status === "ok" && concluded.doubt !== undefined) {
    report("read-doubtful", { itemId: job.itemId, doubt: concluded.doubt });
  }

  return publishFetched(ports, job, content);
}

export function settledThread(
  ports: JobPorts,
  job: Readonly<ClaimedIntakeJob>,
  thread: Readonly<StoredThread>,
  deadline: AbortSignal,
  supplied: Readonly<SuppliedDigest> | null,
  note: XReadNote | null = null,
) {
  return settledFetch(ports, job, fetchedThread(thread, note), deadline, supplied);
}
