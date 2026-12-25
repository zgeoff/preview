// The name for a new volume: the usual one, or a numbered one while a removal may still reach it.
export function pickVolumeName(name: string, doomed: ReadonlySet<string>): string {
  let picked = name;

  for (let number = 2; doomed.has(picked); number += 1) {
    picked = `${name}.${number}`;
  }

  return picked;
}
