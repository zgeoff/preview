export interface GrantChanges {
  readonly add: readonly string[];
  readonly remove: readonly string[];
}

// The grants to add and remove for an imp to hold exactly the wanted secrets.
export function pickGrantChanges(
  granted: readonly string[],
  wanted: readonly string[],
): GrantChanges {
  return {
    add: [...new Set(wanted)].filter((secret) => !granted.includes(secret)),
    remove: granted.filter((secret) => !wanted.includes(secret)),
  };
}
