import { Icon } from "./Icon.tsx";
import { SequencedAnnouncement } from "./SequencedAnnouncement.tsx";

export function BackupState({
  text,
  working,
  phase,
}: Readonly<{ text: string | null; working: boolean; phase: string }>) {
  return (
    <>
      {working || text !== null ? (
        <span className="bk-state">
          {working ? <Icon name="spin" className="ic ic-s spin" /> : null}
          {text}
        </span>
      ) : null}
      <SequencedAnnouncement text={text ?? ""} phase={phase} />
    </>
  );
}
