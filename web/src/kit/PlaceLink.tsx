import { LIBRARY_PATH, settingPath } from "../base/address.ts";
import { AI_SETTINGS_LINK, LIBRARY_LINK } from "../base/text.ts";
import { OwnerOnly } from "../data/database-context.ts";
import { InternalLink } from "./InternalLink.tsx";

const PLACES = {
  library: { path: LIBRARY_PATH, text: LIBRARY_LINK },
  "ai-settings": { path: settingPath("ai"), text: AI_SETTINGS_LINK },
} as const;

export type Place = keyof typeof PLACES;

export function PlaceLink({ to }: Readonly<{ to: Place }>) {
  const link = (
    <InternalLink className="fl-link" to={PLACES[to].path}>
      {PLACES[to].text}
    </InternalLink>
  );
  return to === "ai-settings" ? <OwnerOnly>{link}</OwnerOnly> : link;
}
