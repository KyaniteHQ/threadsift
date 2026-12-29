const AGREEMENT_ONLY =
  /^[\p{P}\p{S}\s]*(?:\+1|this|same|thanks|thank\s+you|lol|lmao)[\p{P}\p{S}\s]*$/iu;

export function isPlainCodeDrop(body: string): boolean {
  return body.trim() === "" || AGREEMENT_ONLY.test(body);
}
