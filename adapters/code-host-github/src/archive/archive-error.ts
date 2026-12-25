// A source archive that the service will not unpack.
export class ArchiveError extends Error {
  override readonly name = 'ArchiveError';
}
