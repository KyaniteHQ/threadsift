import { useCallback, useId, useRef } from "react";

import { SETTINGS } from "../base/access-text.ts";
import { Alert } from "./Alert.tsx";
import { selectContents } from "./select-contents.ts";
import { SwapText } from "./SwapText.tsx";
import { useCopyText } from "./use-copy-text.ts";

const TOKEN = /\s+|\S+/gu;

const SPACE = /^\s/u;

export function Command({ text }: Readonly<{ text: string }>) {
  const id = useId();
  const code = useRef<HTMLElement>(null);

  const select = useCallback(() => {
    selectContents(code.current);
  }, []);

  const { copied, announcement, failed, copy } = useCopyText(text, select);

  return (
    <div className="cmd-box">
      <pre className="cmd">
        <code ref={code} id={`${id}-text`}>
          {[...text.matchAll(TOKEN)].map(({ 0: token, index }) =>
            SPACE.test(token) ? (
              token
            ) : (
              <span key={index} className="cmd-word">
                {token}
              </span>
            ),
          )}
        </code>
      </pre>
      <button
        type="button"
        className="btn cmd-copy swap"
        aria-describedby={`${id}-text`}
        onClick={copy}
      >
        <SwapText first={SETTINGS.copy} second={SETTINGS.copied} swapped={copied} />
      </button>
      <output className="vh">{announcement}</output>
      <Alert text={failed ? SETTINGS.commandCopyFailed : null} />
    </div>
  );
}
