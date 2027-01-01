import { useCallback, useEffect, useRef, useState } from "react";

import { filled } from "../base/filled.ts";
import { SOURCE_LABELS } from "../base/text.ts";
import { useAfter } from "../base/use-form.ts";
import { SourceLogo } from "../frame/SourceLogo.tsx";
import { boxAnswer } from "./official-box.ts";
import type { OfficialPost } from "./official-box.ts";
import { OFFICIAL_BOX, OPEN_LABELS } from "./reader-text.ts";

const ANSWER_MS = 10_000;

const FIRST_HEIGHT = 320;

export function OfficialBox({ post, url }: Readonly<{ post: OfficialPost; url: string }>) {
  const { source, src } = post;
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

  if (answer === "gone") return <p className="rd-note">{filled(OFFICIAL_BOX.gone, name)}</p>;

  const silent = answer === "silent";

  return (
    <>
      {silent ? (
        <p className="rd-note">
          {filled(OFFICIAL_BOX.silent, name)}{" "}
          <a href={url} target="_blank" rel="noopener noreferrer">
            {filled(OFFICIAL_BOX.open, name)}
          </a>
        </p>
      ) : (
        <a className="rd-box-open" href={url} target="_blank" rel="noopener noreferrer">
          <SourceLogo source={source} />
          {OPEN_LABELS[source]}
        </a>
      )}
      <iframe
        ref={frame}
        className="rd-box"
        title={filled(OFFICIAL_BOX.name, name)}
        src={src}
        inert={silent}
        height={silent ? 0 : (answer ?? FIRST_HEIGHT)} // oxlint-disable-next-line react/iframe-missing-sandbox -- the frame is always X’s or Reddit’s origin, never ours, so it can’t lift its sandbox, and the listener needs that origin to check.
        sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"
        referrerPolicy="no-referrer"
      />
    </>
  );
}
