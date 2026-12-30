import { useCallback, useEffect, useRef, useState } from "react";

import { filled } from "../base/filled.ts";
import { useAfter } from "../base/use-form.ts";
import { boxAnswer } from "./official-box.ts";
import type { OfficialPost } from "./official-box.ts";
import { OFFICIAL_BOX } from "./reader-text.ts";

const ANSWER_MS = 10_000;

const FIRST_HEIGHT = 320;

export function OfficialBox({ post, url }: Readonly<{ post: OfficialPost; url: string }>) {
  const { site, src } = post;
  const frame = useRef<HTMLIFrameElement>(null);
  const [answer, setAnswer] = useState<ReturnType<typeof boxAnswer> | "silent">(null);

  useEffect(() => {
    const { origin } = new URL(src);
    const listen = ({ source, origin: from, data }: MessageEvent<unknown>): void => {
      if (source === null || source !== frame.current?.contentWindow || from !== origin) return;

      setAnswer((was) => boxAnswer(site, data) ?? was);
    };

    window.addEventListener("message", listen);

    return () => {
      window.removeEventListener("message", listen);
    };
  }, [site, src]);

  useAfter(
    answer === null,
    ANSWER_MS,
    useCallback(() => {
      setAnswer("silent");
    }, []),
  );

  if (answer === "gone") return <p className="rd-note">{filled(OFFICIAL_BOX.gone, { site })}</p>;

  if (answer === "silent") {
    return (
      <p className="rd-note">
        {filled(OFFICIAL_BOX.silent, { site })}{" "}
        <a href={url} target="_blank" rel="noopener noreferrer">
          {filled(OFFICIAL_BOX.open, { site })}
        </a>
      </p>
    );
  }

  return (
    <iframe
      ref={frame}
      className="rd-box"
      title={filled(OFFICIAL_BOX.name, { site })}
      src={src}
      height={answer ?? FIRST_HEIGHT} // oxlint-disable-next-line react/iframe-missing-sandbox -- the frame is always X’s or Reddit’s origin, never ours, so it can’t lift its sandbox, and the listener needs that origin to check.
      sandbox="allow-scripts allow-same-origin"
      referrerPolicy="no-referrer"
    />
  );
}
