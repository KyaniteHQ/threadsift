import type { ReactNode } from "react";

const GHOSTS = [0, 1, 2] as const;

function Bars() {
  return (
    <div className="ghosts" aria-hidden="true">
      {GHOSTS.map((at) => (
        <div key={at}>
          <i />
          <i />
        </div>
      ))}
    </div>
  );
}

export function Ghosts({ label, children }: Readonly<{ label: string; children?: ReactNode }>) {
  return (
    <>
      <span className="vh">{label}</span>
      {children ?? <Bars />}
    </>
  );
}
