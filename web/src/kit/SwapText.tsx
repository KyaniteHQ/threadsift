export function SwapText({
  first,
  second,
  swapped,
}: Readonly<{ first: string; second: string; swapped: boolean }>) {
  return (
    <>
      <span className={swapped ? "swap-off" : undefined}>{first}</span>
      <span className={swapped ? undefined : "swap-off"}>{second}</span>
    </>
  );
}
