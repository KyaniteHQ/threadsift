const GHOSTS = [0, 1, 2] as const;

export function Ghosts({ label }: Readonly<{ label: string }>) {
  return (
    <>
      <span className="vh">{label}</span>
      <div className="ghosts" aria-hidden="true">
        {GHOSTS.map((at) => (
          <div key={at}>
            <i />
            <i />
          </div>
        ))}
      </div>
    </>
  );
}
