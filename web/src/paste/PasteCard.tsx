import { useState } from "react";
import type { ComponentProps, FocusEvent } from "react";

import { shownUrl } from "../../../src/core/contract/link-place.ts";
import { UNKNOWN_LANGUAGE } from "../base/language.ts";
import { DISMISS_LABEL, PASTE_OPEN, RETRY_LABEL, STOP_LABEL } from "../base/text.ts";
import { useAfter } from "../base/use-form.ts";
import { Icon } from "../kit/Icon.tsx";
import { WaitText } from "../kit/WaitText.tsx";
import type { Face } from "./paste-card.ts";

const CLOSE_MS = 6000;

function useHeld() {
  const [pointer, setPointer] = useState(false);
  const [focus, setFocus] = useState(false);

  const handlers = {
    onPointerEnter: () => {
      setPointer(true);
    },
    onPointerLeave: () => {
      setPointer(false);
    },
    onFocus: () => {
      setFocus(true);
    },
    onBlur: (event: Readonly<Pick<FocusEvent<HTMLElement>, "currentTarget" | "relatedTarget">>) => {
      if (!event.currentTarget.contains(event.relatedTarget)) {
        setFocus(false);
      }
    },
  };

  return { held: pointer || focus, handlers };
}

function Actions({
  actions,
  dismiss,
  retry,
  open,
  stop,
}: Readonly<{
  actions: Face["actions"];
  dismiss: () => void;
  retry: () => void;
  open: () => void;
  stop: () => void;
}>) {
  if (actions === "none") {
    return null;
  }

  if (actions === "stop") {
    return (
      <div className="ps-acts">
        <button type="button" className="btn" onClick={stop}>
          {STOP_LABEL}
        </button>
      </div>
    );
  }

  return (
    <div className="ps-acts">
      {actions === "open" || actions === "open-retry" ? (
        <button type="button" className="btn" onClick={open}>
          {PASTE_OPEN}
        </button>
      ) : null}
      {actions === "retry" || actions === "open-retry" ? (
        <button type="button" className="btn" onClick={retry}>
          {RETRY_LABEL}
        </button>
      ) : null}
      <button type="button" className="btn btn-quiet" onClick={dismiss}>
        {DISMISS_LABEL}
      </button>
    </div>
  );
}

function CardTitle({ face, id }: Readonly<{ face: Face; id: string }>) {
  return (
    <p className="ps-head">
      <Icon
        name={face.icon}
        className={face.icon === "spin" ? `ic ${face.tone} spin` : `ic ${face.tone}`}
      />
      <span id={id} className="ps-title">
        {face.title}
      </span>
    </p>
  );
}

export function PasteCard({
  titleId,
  url,
  face,
  saving,
  close,
  dismiss,
  retry,
  open,
  stop,
}: Pick<ComponentProps<typeof Actions>, "dismiss" | "retry" | "open" | "stop"> &
  Readonly<{ titleId: string; url: string; face: Face; saving: boolean; close: () => void }>) {
  const { held, handlers } = useHeld();
  useAfter(face.closes && !saving && !held, CLOSE_MS, close);

  return (
    <div role="group" aria-label={face.name ?? undefined} className="ps paste-card" {...handlers}>
      <CardTitle face={face} id={titleId} />
      {face.itemTitle === null ? null : (
        <p className="ps-item" lang={UNKNOWN_LANGUAGE}>
          {face.itemTitle}
        </p>
      )}
      {url === "" ? null : <p className="ps-url">{shownUrl(url)}</p>}
      {face.wait === null ? null : (
        <p className="ps-sub">
          <WaitText wait={face.wait} />
        </p>
      )}
      {face.wait !== null || face.note === null ? null : <p className="ps-sub">{face.note}</p>}
      {face.links.length === 0 ? null : (
        <ul role="list" className="ps-links">
          {face.links.map((link) => (
            <li key={link}>{link}</li>
          ))}
        </ul>
      )}
      <Actions actions={face.actions} dismiss={dismiss} retry={retry} open={open} stop={stop} />
    </div>
  );
}
