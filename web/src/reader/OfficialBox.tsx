import { useCallback, useEffect, useRef, useState } from "react";

import { filled } from "../base/filled.ts";
import { SOURCE_LABELS } from "../base/text.ts";
import { useAfter } from "../base/use-form.ts";
import { useShell } from "../frame/shell-context.ts";
import { boxAddress, boxAnswer, MAX_BOX_HEIGHT } from "./official-box.ts";
import type { OfficialPost } from "./official-box.ts";
import { NOTE_CLASS } from "./reader-class.ts";
import { OFFICIAL_BOX } from "./reader-text.ts";
import { LINK_CLASS } from "./text-class.ts";

const ANSWER_MS = 10_000;

const FIRST_HEIGHT = 320;

export function OfficialBox({ post, url }: Readonly<{ post: OfficialPost; url: string }>) {
  const { source } = post;
  const src = boxAddress(post, useShell().look.dark);
  const name = { source: SOURCE_LABELS[source] };
  const frame = useRef<HTMLIFrameElement>(null);
  const [answer, setAnswer] = useState<ReturnType<typeof boxAnswer> | "silent">(null);

  useEffect(() => {
    const { origin } = new URL(src);
    const listen = ({ source: from, origin: sender, data }: MessageEvent<unknown>): void => {
      if (from === null || from !== frame.current?.contentWindow || sender !== origin) return;

      setAnswer((was) => boxAnswer(source, data) ?? was);
    };

    window.addEventListener("message", listen);

    return () => {
      window.removeEventListener("message", listen);
    };
  }, [source, src]);

  useAfter(
    answer === null,
    ANSWER_MS,
    useCallback(() => {
      setAnswer("silent");
    }, []),
  );

  if (answer === "gone") return <p className={NOTE_CLASS}>{filled(OFFICIAL_BOX.gone, name)}</p>;

  const silent = answer === "silent";

  return (
    <>
      {silent ? (
        <p className={NOTE_CLASS}>
          {filled(OFFICIAL_BOX.silent, name)}{" "}
          <a className={LINK_CLASS} href={url} target="_blank" rel="noopener noreferrer">
            {filled(OFFICIAL_BOX.open, name)}
          </a>
        </p>
      ) : null}
      <iframe
        ref={frame}
        className={`w-full max-w-form border-0 scheme-light ${answer === null ? "bg-ghost" : ""}`}
        title={filled(OFFICIAL_BOX.name, name)}
        src={src}
        inert={silent}
        // oxlint-disable-next-line typescript/no-deprecated -- X’s page always draws a scrollbar track, and nothing newer takes it away in a frame of another origin.
        scrolling={typeof answer === "number" && answer < MAX_BOX_HEIGHT ? "no" : "auto"}
        height={silent ? 0 : (answer ?? FIRST_HEIGHT)} // oxlint-disable-next-line react/iframe-missing-sandbox -- the frame is always X’s or Reddit’s origin, never ours, so it can’t lift its sandbox, and the listener needs that origin to check.
        sandbox="allow-scripts allow-same-origin"
        referrerPolicy="no-referrer"
      />
    </>
  );
}
