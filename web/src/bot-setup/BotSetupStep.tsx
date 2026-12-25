import { useId } from "react";
import type { ReactNode } from "react";

import { HelpTip } from "../kit/HelpTip.tsx";

export function BotSetupStep({
  title,
  help,
  children,
}: Readonly<{ title: string; help: string; children: ReactNode }>) {
  const id = useId();

  return (
    <li className="bs-step" aria-labelledby={id}>
      <div className="bs-head">
        <h2 id={id}>{title}</h2>
        <HelpTip name={title} text={help} />
      </div>
      <div className="bs-body">{children}</div>
    </li>
  );
}
