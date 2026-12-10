import { useId, useRef } from "react";

import { OWNER_KEY, RESET } from "./access-text.ts";
import { useAnnounceWhile } from "./field-voice-context.ts";
import { InternalLink } from "./InternalLink.tsx";
import { LIBRARY_PATH } from "./routing.ts";
import type { Countdown } from "./use-countdown.ts";
import { useFocusOnMount } from "./use-form.ts";

export function CountdownLine({
  id,
  countdown,
}: Readonly<{ id: string; countdown: Countdown | null }>) {
  return countdown === null ? null : (
    <p
      id={id}
      className={countdown.phase === "warning" ? "countdown fld-err" : "countdown fld-help"}
    >
      {countdown.phase === "ended" ? null : countdown.text}
    </p>
  );
}

export function ActivationEnded({
  heading: Heading,
  className,
  restart,
}: Readonly<{ heading: "h1" | "h3"; className: string; restart: () => void }>) {
  const titleId = useId();
  const button = useRef<HTMLButtonElement>(null);
  useFocusOnMount(button);
  useAnnounceWhile(true, OWNER_KEY.expired);

  return (
    <section className="stack" aria-labelledby={titleId}>
      <Heading id={titleId} className={className}>
        {OWNER_KEY.expiredTitle}
      </Heading>
      <p>{OWNER_KEY.expired}</p>
      <button ref={button} type="button" className="btn btn-acc" onClick={restart}>
        {RESET.writeNew}
      </button>
      <InternalLink className="btn btn-plain btn-flush" to={LIBRARY_PATH}>
        {RESET.back}
      </InternalLink>
    </section>
  );
}
