import { CODE_TIME, RESET } from "./access-text.ts";
import { AssertiveNote } from "./Alert.tsx";
import { Command } from "./Command.tsx";
import { CountdownLine } from "./Countdown.tsx";
import { useAnnounceWhile } from "./field-voice-context.ts";
import { logStatusText } from "./reset-messages.ts";
import { StampedText } from "./ResetParts.tsx";
import { SwapButton } from "./SwapButton.tsx";
import { useCountdown } from "./use-countdown.ts";
import type { LogWrite } from "./use-log-reset.ts";

export function LogWriteSection({ write, timeId }: Readonly<{ write: LogWrite; timeId: string }>) {
  const { status, writing, failed } = write;
  const useBy = status === null || status.kind === "spent" ? null : status.useBy;
  const countdown = useCountdown(useBy, CODE_TIME);
  const expired = countdown?.phase === "ended";
  useAnnounceWhile(expired, RESET.codeExpired);

  return (
    <>
      <p>{RESET.introLog}</p>
      <SwapButton
        type="button"
        secondary
        label={RESET.writeLog}
        busyLabel={RESET.writingLog}
        busy={writing}
        onClick={write.write}
      />
      <AssertiveNote className={failed ? "fld-err" : "vh"}>
        {failed ? RESET.writeFailed : null}
      </AssertiveNote>
      {expired ? (
        <p id={timeId} className="fld-err">
          {RESET.codeExpired}
        </p>
      ) : null}
      {status === null ? null : (
        <>
          {expired ? null : (
            <>
              <p>
                <StampedText text={logStatusText(status)} />
              </p>
              <CountdownLine id={timeId} countdown={countdown} />
            </>
          )}
          <p>{RESET.logWhere}</p>
          <Command text={RESET.logCommand} />
        </>
      )}
    </>
  );
}
