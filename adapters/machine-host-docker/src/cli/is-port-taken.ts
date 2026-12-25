// Whether Docker could not publish a port because something else holds it.
export function isPortTaken(text: string): boolean {
  return /port is already allocated|address already in use|ports are not available/iu.test(text);
}
