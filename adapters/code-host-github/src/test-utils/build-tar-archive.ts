export interface TarArchiveEntry {
  readonly name: string;

  // The type flag of a tar header: a file when unset.
  readonly type?: string;
  readonly target?: string;

  // Empty when unset.
  readonly content?: string;
}

// A gzipped tar, each entry with a header as POSIX writes it. It takes what no real repo can hold,
// such as a path that climbs out.
export function buildTarArchive(entries: readonly TarArchiveEntry[]): Uint8Array {
  const blocks = entries.flatMap((entry) => {
    const block = Buffer.alloc(512);
    const content = Buffer.from(entry.content ?? '');
    const padding = Buffer.alloc(Math.ceil(content.length / 512) * 512 - content.length);

    block.write(entry.name, 0);
    block.write('0000644', 100);
    block.write(content.length.toString(8).padStart(11, '0'), 124);
    block.write('        ', 148);
    block.write(entry.type ?? '0', 156);
    block.write(entry.target ?? '', 157);
    block.write('ustar', 257);
    block.write('00', 263);

    const sum = block.reduce((total, byte) => total + byte, 0);

    block.write(sum.toString(8).padStart(6, '0'), 148);
    block.fill(0, 154, 155);

    return [block, content, padding];
  });

  return Bun.gzipSync(Buffer.concat([...blocks, Buffer.alloc(1024)]));
}
