import { PlaceLink } from "../kit/PlaceLink.tsx";
import { IMPORT, planNoticeLabel } from "./import-text.ts";
import type { ProviderNotice as Notice } from "./use-provider-notice.ts";

export function ProviderNotice({ notice }: Readonly<{ notice: Notice }>) {
  if (notice.kind === "none") return null;

  return (
    <div className="imp-notice">
      <p>{notice.kind === "plan" ? planNoticeLabel(notice.provider) : IMPORT.noProvider}</p>
      <PlaceLink to="ai-settings" />
    </div>
  );
}
