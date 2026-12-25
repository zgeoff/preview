// Whether Docker says that a disk is full.
export function isNoSpace(text: string): boolean {
  return /no space left on device/iu.test(text);
}
