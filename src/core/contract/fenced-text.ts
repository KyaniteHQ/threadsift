const FENCED = /^(?<fence>`{3,})[^\n`]*\n[^]*\n\k<fence>\n*$/u;

export function isFencedText(text: string): boolean {
  return FENCED.test(text);
}

export function fencedText(text: string, language = ""): string {
  const ticks = text.split(/[^`]+/u).reduce((most, run) => (run.length > most.length ? run : most));
  const fence = `\`\`\`${ticks}`;

  return `${fence}${language}\n${text}\n${fence}`;
}
