import { ANNOUNCE_SETTLE_MS } from "./Announcement.tsx";
import { Icon } from "./Icon.tsx";
import { SequencedAnnouncement } from "./SequencedAnnouncement.tsx";

export function BackupState({
  text,
  working,
  phase,
}: Readonly<{ text: string | null; working: boolean; phase: string }>) {
  return (
    <SequencedAnnouncement
      text={text ?? ""}
      phase={phase}
      firstDelay={phase === "sending" ? ANNOUNCE_SETTLE_MS / 2 : ANNOUNCE_SETTLE_MS}
    >
      {(announced) =>
        working || text !== null ? (
          <span className="bk-state" aria-hidden={announced || undefined}>
            {working ? <Icon name="spin" className="ic ic-s spin" /> : null}
            {text}
          </span>
        ) : null
      }
    </SequencedAnnouncement>
  );
}

export function BackupFailure({ text }: Readonly<{ text: string | null }>) {
  return (
    <SequencedAnnouncement text={text ?? ""} phase="failure" failed>
      {(announced) =>
        text === null ? null : (
          <p className="fld-err" aria-hidden={announced || undefined}>
            {text}
          </p>
        )
      }
    </SequencedAnnouncement>
  );
}
