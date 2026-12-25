// The array that a `docker ... inspect` printed, or an empty one for no output.
export function parseList(text: string): unknown {
  const trimmed = text.trim();
  const value: unknown = trimmed === '' ? [] : JSON.parse(trimmed);

  return value;
}
