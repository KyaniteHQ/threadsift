const TRAILING_MARKS = /(?<![\s,;:.–—-])[\s,;:.–—-]+$/u;

export function shortened(text: string, characters: number): string {
  const whole = new RegExp(`^.{0,${characters}}$`, "su");

  if (whole.test(text)) return text;

  const words = new RegExp(`^.{1,${characters}}(?=\\s)`, "su").exec(text);
  const [kept = text] = words ?? new RegExp(`^.{${characters}}`, "su").exec(text) ?? [];

  return `${kept.replace(TRAILING_MARKS, "")}…`;
}
