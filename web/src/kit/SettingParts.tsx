import type { ReactNode, Ref } from "react";

import { FORM_LINK_CLASS } from "./button-class.ts";
import type { Named } from "./FieldName.tsx";
import { FORM_CLASS, PROBLEM_CLASS } from "./form-class.ts";
import { HelpTip } from "./HelpTip.tsx";

export function Part({
  name,
  help,
  headingRef,
  children,
}: Readonly<
  Pick<Named, "name" | "help"> & { headingRef?: Ref<HTMLHeadingElement>; children: ReactNode }
>) {
  return (
    <section className={`${FORM_CLASS} not-first:pt-4`}>
      <div className="-mb-2 flex min-h-11 items-center">
        <h3 ref={headingRef} className="text-body font-ctl outline-none" tabIndex={-1}>
          {name}
        </h3>
        {help === undefined ? null : <HelpTip name={name} text={help} />}
      </div>
      {children}
    </section>
  );
}

export function KeyProblem({ id, text }: Readonly<{ id: string; text: string | null }>) {
  return text === null ? null : (
    <p id={id} className={PROBLEM_CLASS}>
      {text}
    </p>
  );
}

export function GuideLink({ to, children }: Readonly<{ to: string; children: string }>) {
  return (
    <a className={FORM_LINK_CLASS} href={to} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  );
}
