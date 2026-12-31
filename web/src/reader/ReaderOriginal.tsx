import type { ItemDetail } from "../../../src/core/contract/item-detail-wire.ts";
import type { Item } from "../../../src/core/contract/item-wire.ts";
import { SECTION_TITLES } from "../../../src/core/contract/reader-text.ts";
import { isXReaderFailure } from "../../../src/core/contract/x-read-note.ts";
import { settingPath } from "../base/address.ts";
import { NO_X_READER } from "../base/x-text.ts";
import { OwnerOnly, useVisitor } from "../data/database-context.ts";
import { InternalLink } from "../kit/InternalLink.tsx";
import { drawsCommentText } from "./Comments.tsx";
import { needsXReader, officialPostOf } from "./official-box.ts";
import { OfficialBox } from "./OfficialBox.tsx";
import { OriginalPost } from "./OriginalPost.tsx";
import { PastedText } from "./PastedText.tsx";
import { NOTE_CLASS, SECTION_CLASS } from "./reader-class.ts";
import { NO_POST_TEXT, NO_README } from "./reader-text.ts";
import { ReaderSection } from "./ReaderSection.tsx";
import { LINK_CLASS } from "./text-class.ts";

function ConnectReader() {
  const { bot, or, api, why } = NO_X_READER;

  return (
    <p className="mt-6 max-w-form text-body first:mt-0">
      <InternalLink className={LINK_CLASS} to={settingPath("grok-bot")}>
        {bot}
      </InternalLink>
      {or}
      <InternalLink className={LINK_CLASS} to={settingPath("x-posts")}>
        {api}
      </InternalLink>
      {why}
    </p>
  );
}

function missingTextNote(item: Readonly<Item>): string | null {
  if (
    item.source === "reddit" ||
    item.status === "processing" ||
    needsXReader(item) ||
    isXReaderFailure(item.xNote)
  ) {
    return null;
  }

  return item.kind === "github-repo" && item.fetch === "ok" ? NO_README : NO_POST_TEXT;
}

function postTextOf({ postText }: Readonly<ItemDetail>): string | null {
  return postText === null || postText.trim() === "" ? null : postText;
}

export function drawsMarkdown(detail: Readonly<ItemDetail>): boolean {
  return postTextOf(detail) !== null || drawsCommentText(detail.comments);
}

interface OriginalProps {
  readonly item: Item;
  readonly detail: ItemDetail;
  readonly reload: () => void;
  readonly announce: (text: string) => void;
}

function OriginalText({
  item,
  detail,
  text,
}: Readonly<{ item: Item; detail: ItemDetail; text: string | null }>) {
  if (text !== null) {
    return (
      <ReaderSection name={SECTION_TITLES[item.kind]}>
        <OriginalPost item={item} detail={detail} text={text} />
      </ReaderSection>
    );
  }

  const note = missingTextNote(item);

  return note === null ? null : <p className={`${SECTION_CLASS} ${NOTE_CLASS}`}>{note}</p>;
}

function OriginalBox({ item }: Readonly<{ item: Item }>) {
  const post = officialPostOf(item);

  return post === null ? null : (
    <div className={SECTION_CLASS}>
      <OfficialBox key={post.src} post={post} url={item.originalUrl} />
    </div>
  );
}

export function Original({ item, detail, reload, announce }: OriginalProps) {
  const visitor = useVisitor();
  const text = postTextOf(detail);
  const pastes = item.source === "reddit" && !visitor;

  return (
    <>
      {text === null ? <OriginalBox item={item} /> : null}
      {pastes ? (
        <PastedText key={item.id} detail={detail} reload={reload} announce={announce}>
          {text === null ? null : <OriginalPost item={item} detail={detail} text={text} />}
        </PastedText>
      ) : (
        <OriginalText item={item} detail={detail} text={text} />
      )}
      {text === null ? null : <OriginalBox item={item} />}
      {needsXReader(item) ? (
        <OwnerOnly>
          <ConnectReader />
        </OwnerOnly>
      ) : null}
    </>
  );
}
