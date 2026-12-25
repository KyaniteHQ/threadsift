import { useId, useRef } from "react";

import { SETUP } from "../base/access-text.ts";
import { useFocusOnMount } from "../base/use-form.ts";
import { HelpTip } from "../kit/HelpTip.tsx";

export function StartStep({
  startEmpty,
  startRestore,
}: Readonly<{ startEmpty: () => void; startRestore: () => void }>) {
  const titleId = useId();
  const helpId = useId();
  const first = useRef<HTMLButtonElement>(null);

  useFocusOnMount(first);

  return (
    <section className="stack" aria-labelledby={titleId}>
      <h1 id={titleId} className="door-title">
        {SETUP.startTitle}
      </h1>
      <div className="acts">
        <button ref={first} type="button" className="btn btn-acc" onClick={startEmpty}>
          {SETUP.startEmpty}
        </button>
        <span className="door-choice">
          <button type="button" className="btn" aria-describedby={helpId} onClick={startRestore}>
            {SETUP.startRestore}
          </button>
          <HelpTip id={helpId} name={SETUP.startRestore} text={SETUP.startRestoreHelp} />
        </span>
      </div>
    </section>
  );
}
