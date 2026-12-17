import { IMPORT, planNoticeLabel } from "./import-text.ts";
import { PlaceLink } from "./PlaceLink.tsx";
import type { ProviderNotice as Notice } from "./use-provider-notice.ts";

export function ProviderNotice({ notice }: Readonly<{ notice: Notice }>) {
  if (notice.kind === "none") return null;

  return (
    <div className="sec imp-notice">
      <p>{notice.kind === "plan" ? planNoticeLabel(notice.provider) : IMPORT.noProvider}</p>
      <PlaceLink to="ai-settings" />
    </div>
  );
}
