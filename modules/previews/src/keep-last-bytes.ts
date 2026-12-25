// The end of a text that fits the limit in UTF-8, cut between characters.
export function keepLastBytes(text: string, limit: number): string {
  const bytes = Buffer.from(text);

  if (bytes.length <= limit) {
    return text;
  }

  let start = bytes.length - limit;

  // a byte of the form 10xxxxxx continues a character
  while ((bytes[start] ?? 0) >> 6 === 2) {
    start += 1;
  }

  return bytes.subarray(start).toString();
}
