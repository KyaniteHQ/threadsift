export const joinedText = (parts: ReadonlyArray<string | null>, separator: string): string | null =>
  parts.filter(Boolean).join(separator) || null;
