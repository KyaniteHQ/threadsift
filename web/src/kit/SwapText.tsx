export function SwapText({
  first,
  second,
  swapped,
}: Readonly<{ first: string; second: string; swapped: boolean }>) {
  return (
    <span className="grid *:col-start-1 *:row-start-1">
      <span className={swapped ? "invisible" : undefined}>{first}</span>
      <span className={swapped ? undefined : "invisible"}>{second}</span>
    </span>
  );
}
