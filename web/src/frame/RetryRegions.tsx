import { RETRY_LABEL } from "../base/text.ts";
import { AssertiveNote } from "../kit/Alert.tsx";
import { Notice } from "./ListParts.tsx";

interface RegionProps {
  readonly className?: string;
  readonly buttonClass?: string | undefined;
  readonly text: string | null;
}

function RetryButton({
  buttonClass = "btn",
  busy = false,
  retry,
}: Readonly<{
  buttonClass?: string | undefined;
  busy?: boolean;
  retry: (() => void) | null;
}>) {
  return retry === null ? null : (
    <button
      type="button"
      className={buttonClass}
      aria-disabled={busy || undefined}
      aria-busy={busy || undefined}
      onClick={retry}
    >
      {RETRY_LABEL}
    </button>
  );
}

export function AlertRegion({
  className,
  buttonClass,
  text,
  retry,
}: Readonly<RegionProps & { retry: (() => void) | null }>) {
  return (
    <AssertiveNote as="div" className={className}>
      {text === null ? null : (
        <>
          <p className="rd-note">{text}</p>
          <RetryButton buttonClass={buttonClass} retry={retry} />
        </>
      )}
    </AssertiveNote>
  );
}

export function RetryNotice({
  failed,
  text,
  action,
}: Readonly<{ failed: boolean; text: string; action: () => void }>) {
  return (
    <AssertiveNote as="div" className="notice-slot">
      {failed ? <Notice text={text} action={action} label={RETRY_LABEL} /> : null}
    </AssertiveNote>
  );
}

export function StatusRegion({
  className,
  buttonClass,
  text,
  busy,
  retry,
}: Readonly<RegionProps & { busy: boolean; retry: () => void }>) {
  return (
    <output className={className}>
      {text === null ? null : (
        <>
          <span className="rd-note">{text}</span>
          <RetryButton buttonClass={buttonClass} busy={busy} retry={retry} />
        </>
      )}
    </output>
  );
}
