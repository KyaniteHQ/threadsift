import { useId, useRef } from "react";

import { OWNER_KEY, RESET } from "../base/access-text.ts";
import { LIBRARY_PATH } from "../base/address.ts";
import { useFocusOnMount } from "../base/use-form.ts";
import { InternalLink } from "./InternalLink.tsx";
import type { Countdown } from "./use-countdown.ts";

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

export function KeyNotActivated({
  heading: Heading,
  className,
  reason,
  restart,
}: Readonly<{ heading: "h1" | "h3"; className: string; reason: string; restart: () => void }>) {
  const titleId = useId();
  const button = useRef<HTMLButtonElement>(null);
  useFocusOnMount(button);

  return (
    <section className="stack" aria-labelledby={titleId}>
      <Heading id={titleId} className={className}>
        {OWNER_KEY.overTitle}
      </Heading>
      <p>{reason}</p>
      <div className="acts">
        <button ref={button} type="button" className="btn btn-acc" onClick={restart}>
          {RESET.writeNew}
        </button>
        <InternalLink className="btn btn-quiet" to={LIBRARY_PATH}>
          {RESET.back}
        </InternalLink>
      </div>
    </section>
  );
}
