import { CODE_TIME, RESET } from "../base/access-text.ts";
import { logStatusText } from "../base/reset-messages.ts";
import type { LogStatus } from "../base/reset-messages.ts";
import { AssertiveNote } from "../kit/Alert.tsx";
import { Command } from "../kit/Command.tsx";
import { CountdownLine } from "../kit/Countdown.tsx";
import { SwapButton } from "../kit/SwapButton.tsx";
import { useCountdown } from "../kit/use-countdown.ts";
import type { Countdown } from "../kit/use-countdown.ts";
import { useSayOnce } from "../kit/use-say-once.ts";
import type { SpokenLine } from "../kit/use-say-once.ts";
import { ResetBack, StampedText } from "./ResetParts.tsx";
import type { LogWrite } from "./use-log-reset.ts";

function spokenLines(status: LogStatus | null, countdown: Countdown | null): Array<SpokenLine> {
  if (status === null || status.kind === "history") return [];

  const written = logStatusText(status);
  if (status.kind === "spent" || countdown === null) return [{ event: status, text: written }];

  if (countdown.phase === "running") {
    return [{ event: status, text: `${written} ${countdown.text}` }];
  }

  const text = countdown.phase === "ended" ? RESET.codeExpired : countdown.text;

  return [
    { event: status, text: written },
    { event: `${String(status.issuedAt)}:${countdown.phase}`, text },
  ];
}

export function LogWriteSection({ write, timeId }: Readonly<{ write: LogWrite; timeId: string }>) {
  const { status, writing, failed } = write;
  const deadline = status === null || status.kind === "spent" ? null : status.deadline;
  const countdown = useCountdown(deadline, CODE_TIME);
  const expired = countdown?.phase === "ended";
  useSayOnce(spokenLines(status, countdown));

  return (
    <>
      {status === null ? <p>{RESET.introLog}</p> : null}
      <div className="acts">
        <SwapButton
          type="button"
          tone={status === null ? "main" : "outlined"}
          label={RESET.writeLog}
          busyLabel={RESET.writingLog}
          busy={writing}
          onClick={write.write}
        />
        {status === null ? <ResetBack /> : null}
      </div>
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
