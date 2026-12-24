import type { Item } from "../../src/core/contract/item-wire.ts";
import { settingPath } from "./address.ts";
import { OwnerOnly } from "./database-context.ts";
import { InternalLink } from "./InternalLink.tsx";
import { rejectsToken } from "./paste-card.ts";
import { TOKEN_REFUSED } from "./text.ts";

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
