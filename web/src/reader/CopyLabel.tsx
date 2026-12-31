import { SETTINGS } from "../base/access-text.ts";
import { SettledAnnouncement } from "../kit/SettledAnnouncement.tsx";
import type { useCopyText } from "../kit/use-copy-text.ts";
import { COPY_FAILED } from "./reader-text.ts";

export function CopyLabel({
  label,
  copied,
  announcement,
  failed,
}: Readonly<{ label: string }> &
  Pick<ReturnType<typeof useCopyText>, "copied" | "announcement" | "failed">) {
  return (
    <>
      {failed ? COPY_FAILED : copied ? SETTINGS.copied : label}
      <SettledAnnouncement text={failed ? COPY_FAILED : announcement} />
    </>
  );
}
