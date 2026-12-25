import type { ReactNode } from "react";

import { Icon } from "../kit/Icon.tsx";
import { SequencedAnnouncement } from "../kit/SequencedAnnouncement.tsx";
import { SETTING_NOTE } from "../kit/SettingParts.tsx";
import { ANNOUNCE_SETTLE_MS } from "../kit/use-announcement.ts";

export function BackupState({
  text,
  spoken = text,
  working,
  phase,
  children,
}: Readonly<{
  text: string | null;
  spoken?: string | null;
  working: boolean;
  phase: string;
  children?: (announced: boolean) => ReactNode;
}>) {
  return (
    <SequencedAnnouncement
      text={spoken ?? ""}
      phase={phase}
      delay={phase === "sending" ? ANNOUNCE_SETTLE_MS / 2 : ANNOUNCE_SETTLE_MS}
    >
      {(announced) => (
        <>
          {working || text !== null ? (
            <span
              className="flex items-center gap-s2 text-body"
              aria-hidden={announced || undefined}
            >
              {working ? <Icon name="spin" className="ic ic-s spin" /> : null}
              {text}
            </span>
          ) : null}
          {children?.(announced)}
        </>
      )}
    </SequencedAnnouncement>
  );
}

function BackupLine({ text, failed }: Readonly<{ text: string | null; failed: boolean }>) {
  return (
    <SequencedAnnouncement text={text ?? ""} phase={failed ? "failure" : "note"} failed={failed}>
      {(announced) =>
        text === null ? null : (
          <p className={failed ? "fld-err" : SETTING_NOTE} aria-hidden={announced || undefined}>
            {text}
          </p>
        )
      }
    </SequencedAnnouncement>
  );
}

export function BackupFailure({ text }: Readonly<{ text: string | null }>) {
  return <BackupLine text={text} failed />;
}

export function BackupNote({ text }: Readonly<{ text: string | null }>) {
  return <BackupLine text={text} failed={false} />;
}
