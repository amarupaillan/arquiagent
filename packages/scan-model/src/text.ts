/** At most `max` units of text, as the contract counts them, without cutting a letter in half. */
export function shorten(text: string, max: number): string {
  let kept = "";
  for (const letter of text.normalize("NFC")) {
    if (kept.length + letter.length > max) break;
    kept += letter;
  }
  return kept;
}
