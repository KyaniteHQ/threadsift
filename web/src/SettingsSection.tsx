import type { ReactNode } from "react";

import { PageGhost } from "./PageGhost.tsx";

export function SettingsSection({
  id,
  title,
  intro,
  pending = false,
  children,
}: Readonly<{ id: string; title: string; intro: string; pending?: boolean; children: ReactNode }>) {
  return (
    <section id={id} className="sec" aria-labelledby={`${id}-title`}>
      <div className="sec-head">
        <h2 id={`${id}-title`} className="rd-h" tabIndex={-1}>
          {title}
        </h2>
        <p>{intro}</p>
      </div>
      <div className="sec-body" aria-busy={pending}>
        {pending ? <PageGhost /> : children}
      </div>
    </section>
  );
}
