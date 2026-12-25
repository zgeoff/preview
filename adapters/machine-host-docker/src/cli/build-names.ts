export interface MachineNames {
  readonly container: string;
  readonly dataVolume: string;
  readonly sourceVolume: string;
}

// A machine name has no dot, so no two deployments and machines share a name.
export function buildNames(deployment: string, machine: string): MachineNames {
  const container = `stickybeak.${deployment}.${machine}`;

  return { container, dataVolume: `${container}.data`, sourceVolume: `${container}.source` };
}
