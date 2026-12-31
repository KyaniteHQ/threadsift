import { useCallback } from "react";

import type { Item } from "../../../src/core/contract/item-wire.ts";
import { NOTHING } from "../../../src/core/contract/nothing.ts";
import { MESSAGES } from "../base/messages.ts";
import { MORE_LABEL, noticeLine } from "../base/text.ts";
import { useGuard } from "../base/use-form.ts";
import { OwnerOnly } from "../data/database-context.ts";
import { Menu, MenuAction, MenuLine } from "../frame/Menu.tsx";
import type { RetryOpened } from "../frame/use-list-actions.ts";
import { useCopyText } from "../kit/use-copy-text.ts";
import { DELETE_LABEL } from "../store/delete-text.ts";
import { CopyLabel } from "./CopyLabel.tsx";
import { READER_MORE } from "./reader-text.ts";

function CopyLink({ url }: Readonly<{ url: string }>) {
  const { copy, ...state } = useCopyText(url, NOTHING);

  return (
    <MenuAction run={copy} staysOpen>
      <CopyLabel label={READER_MORE.copyLink} {...state} />
    </MenuAction>
  );
}

export function ReaderMore({
  item,
  remove,
  tryAgain,
}: Readonly<{ item: Item; remove: (item: Item) => void; tryAgain: RetryOpened }>) {
  const deleteIt = useCallback(() => {
    remove(item);
  }, [item, remove]);

  const { guard } = useGuard();

  const readAgain = useCallback(() => {
    const message = `read-again-${String(item.id)}`;

    guard(async () => {
      MESSAGES.close(message);

      const outcome = await tryAgain({ kind: "paste", url: item.originalUrl });

      if (outcome.kind === "notice") {
        MESSAGES.show(message, { text: noticeLine(outcome.notice) });
      }
    });
  }, [guard, item, tryAgain]);

  return (
    <Menu label={MORE_LABEL}>
      <CopyLink url={item.originalUrl} />
      <OwnerOnly>
        {item.source === "reddit" || item.status === "processing" ? null : (
          <MenuAction run={readAgain}>{READER_MORE.readAgain}</MenuAction>
        )}
        <MenuLine />
        <MenuAction run={deleteIt}>{DELETE_LABEL}</MenuAction>
      </OwnerOnly>
    </Menu>
  );
}
