import type { Item } from "../../../src/core/contract/item-wire.ts";
import { settingPath } from "../base/address.ts";
import { TOKEN_REFUSED } from "../base/text.ts";
import { OwnerOnly } from "../data/database-context.ts";
import { InternalLink } from "../kit/InternalLink.tsx";
import { rejectsToken } from "../paste/paste-card.ts";

export function ReaderTokenRefused({ item }: Readonly<{ item: Item }>) {
  if (!rejectsToken(item)) return null;

  return (
    <OwnerOnly>
      <p className="rd-note">{TOKEN_REFUSED.message}</p>

      <InternalLink className="btn" to={settingPath("github")}>
        {TOKEN_REFUSED.link}
      </InternalLink>
    </OwnerOnly>
  );
}
