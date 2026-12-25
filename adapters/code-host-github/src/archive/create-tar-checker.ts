import { ArchiveError } from './archive-error.ts';
import { pickEscapingLink } from './pick-escaping-link.ts';
import type { SymbolicLink } from './pick-escaping-link.ts';

export interface TarChecker {
  // Takes the next bytes of the tar, and throws an ArchiveError on an entry that leaves the repo.
  readonly push: (bytes: Uint8Array) => void;

  // Throws when the tar ends inside an entry, or a symbolic link leads out of the repo.
  readonly finish: () => void;
}

// What an entry that describes the next one holds.
interface Overrides {
  path?: string;
  target?: string;
  size?: number;
}

interface State {
  // Bytes of a header or a description that is still arriving.
  held: Uint8Array;

  // Bytes of a file's content that are still to come.
  skip: number;
  next: Overrides;
  readonly links: Map<string, SymbolicLink>;
}

export function createTarChecker(): TarChecker {
  const state: State = { held: new Uint8Array(), skip: 0, next: {}, links: new Map() };

  return {
    push: (bytes) => {
      const skipped = Math.min(state.skip, bytes.length);

      state.skip -= skipped;
      state.held = Buffer.concat([state.held, bytes.subarray(skipped)]);

      let used = 0;

      for (;;) {
        const taken = checkEntry(state, state.held.subarray(used));

        if (taken === 0) {
          break;
        }

        used += taken;
      }

      state.held = state.held.slice(used);
    },
    finish: () => {
      if (state.skip > 0 || state.held.length > 0) {
        throw new ArchiveError('the source archive ends inside an entry');
      }

      if (pickEscapingLink(state.links) !== null) {
        throw new ArchiveError('the source archive holds a symbolic link that leaves the repo');
      }
    },
  };
}

const blockBytes = 512;

const descriptionTypes = new Set(['x', 'g', 'L', 'K']);

// Checks the entry that the bytes start with, and returns how many of them it took: 0 until the
// bytes hold enough of it.
function checkEntry(state: State, bytes: Uint8Array): number {
  if (bytes.length < blockBytes) {
    return 0;
  }

  const block = bytes.subarray(0, blockBytes);

  // the blocks that end an archive; any entry after them is checked too
  if (block.every((byte) => byte === 0)) {
    return blockBytes;
  }

  const header = parseHeader(block);

  if (descriptionTypes.has(header.type)) {
    return checkDescription(state, header, bytes);
  }

  const size = state.next.size ?? header.size;

  checkPaths(state, {
    type: header.type,
    name: state.next.path ?? header.name,
    target: state.next.target ?? header.target,
    size,
  });

  state.next = {};

  const contentBytes = toBlockBytes(size);
  const present = Math.min(contentBytes, bytes.length - blockBytes);

  state.skip = contentBytes - present;

  return blockBytes + present;
}

interface Header {
  readonly type: string;
  readonly name: string;
  readonly target: string;
  readonly size: number;
}

const decoder = new TextDecoder();

function parseHeader(block: Uint8Array): Header {
  checkChecksum(block);

  const name = decodeField(block.subarray(0, 100));

  // only a POSIX header has a prefix; a GNU one keeps other things there
  const isPosix = decoder.decode(block.subarray(257, 263)) === 'ustar\0';
  const prefix = isPosix ? decodeField(block.subarray(345, 500)) : '';

  return {
    type: String.fromCodePoint(block[156] ?? 0),
    name: prefix === '' ? name : `${prefix}/${name}`,
    target: decodeField(block.subarray(157, 257)),
    size: parseOctal(block.subarray(124, 136)),
  };
}

// A header whose sum is wrong would leave the reader of the tar to guess where the next one is.
function checkChecksum(block: Uint8Array): void {
  let sum = 0;

  for (let index = 0; index < blockBytes; index += 1) {
    // the sum counts its own field as spaces
    sum += index >= 148 && index < 156 ? 32 : (block[index] ?? 0);
  }

  if (parseOctal(block.subarray(148, 156)) !== sum) {
    throw new ArchiveError('the source archive holds a header that is not of a tar');
  }
}

function parseOctal(field: Uint8Array): number {
  const text = decodeField(field).trim();

  if (!/^[0-7]*$/u.test(text)) {
    throw new ArchiveError('the source archive holds a header that is not of a tar');
  }

  return text === '' ? 0 : Number.parseInt(text, 8);
}

function decodeField(bytes: Uint8Array): string {
  const end = bytes.indexOf(0);
  const text = end === -1 ? bytes : bytes.subarray(0, end);

  return decoder.decode(text);
}

// A longer path or pax record is no repo's.
const longestDescriptionBytes = 1024 * 1024;

function checkDescription(state: State, header: Header, bytes: Uint8Array): number {
  if (header.size > longestDescriptionBytes) {
    throw new ArchiveError('the source archive holds a description that is too long');
  }

  const taken = blockBytes + toBlockBytes(header.size);

  if (bytes.length < taken) {
    return 0;
  }

  const content = bytes.subarray(blockBytes, blockBytes + header.size);

  if (header.type === 'L') {
    state.next.path = decodeField(content);
  } else if (header.type === 'K') {
    state.next.target = decodeField(content);
  } else {
    const records = parsePaxRecords(content);

    // git describes the whole archive with a comment alone, and a path or a size for every entry
    // would change what each one means
    if (header.type === 'g' && Object.keys(records).length > 0) {
      throw new ArchiveError('the source archive describes every entry at once');
    }

    Object.assign(state.next, records);
  }

  return taken;
}

function toBlockBytes(size: number): number {
  return Math.ceil(size / blockBytes) * blockBytes;
}

// Records of the form "<length> <key>=<value>\n", where the length counts every byte of one.
function parsePaxRecords(content: Uint8Array): Overrides {
  const records: Overrides = {};
  let start = 0;

  while (start < content.length) {
    const space = content.indexOf(32, start);
    const length = Number(decoder.decode(content.subarray(start, space)));

    if (space === -1 || !Number.isInteger(length) || length <= space - start) {
      throw new ArchiveError('the source archive holds a description that is not of a tar');
    }

    const record = decoder.decode(content.subarray(space + 1, start + length - 1));
    const separator = record.indexOf('=');
    const key = record.slice(0, separator);
    const value = record.slice(separator + 1);

    if (key === 'path') {
      records.path = value;
    } else if (key === 'linkpath') {
      records.target = value;
    } else if (key === 'size') {
      records.size = parsePaxSize(value);
    }

    start += length;
  }

  return records;
}

// A size that is not a whole number would send the checker backwards, or nowhere.
function parsePaxSize(text: string): number {
  const size = Number(text);

  if (!/^\d+$/u.test(text) || !Number.isSafeInteger(size)) {
    throw new ArchiveError('the source archive holds a description that is not of a tar');
  }

  return size;
}

const bodilessTypes = new Set(['1', '2', '5']);
const fileTypes = new Set(['0', '\0', '7']);

function checkPaths(state: State, entry: Header): void {
  const isKnownType = fileTypes.has(entry.type) || bodilessTypes.has(entry.type);

  if (!isKnownType || (bodilessTypes.has(entry.type) && entry.size > 0)) {
    throw new ArchiveError('the source archive holds an entry of a kind no repo has');
  }

  const segments = entry.name.split('/').filter((segment) => segment !== '' && segment !== '.');

  if (entry.name.startsWith('/') || segments.includes('..')) {
    throw new ArchiveError('the source archive holds a path that leaves the repo');
  }

  // without the one top folder, which the unpacking strips
  const path = segments.slice(1);

  // an entry below a symbolic link lands wherever the link points
  if (path.some((_, depth) => depth > 0 && state.links.has(path.slice(0, depth).join('/')))) {
    throw new ArchiveError('the source archive writes through a symbolic link');
  }

  // a link that leaves on its own face fails here; any other that leaves fails at the end, once
  // every link is known
  if (entry.type === '2' && isLeavingTarget(path.slice(0, -1), entry.target)) {
    throw new ArchiveError('the source archive holds a symbolic link that leaves the repo');
  }

  if (entry.type === '2') {
    state.links.set(path.join('/'), { folder: path.slice(0, -1), target: entry.target });
  } else {
    state.links.delete(path.join('/'));
  }

  const isBadHardLink =
    entry.type === '1' && (entry.target.startsWith('/') || entry.target.split('/').includes('..'));

  if (isBadHardLink) {
    throw new ArchiveError('the source archive holds a hard link that leaves the repo');
  }
}

// Whether the target is absolute, or its leading `..` segments climb above the top of the repo from
// the link's folder. A `..` after a name depends on where that name leads, which is known only once
// every link is.
function isLeavingTarget(folder: readonly string[], target: string): boolean {
  const segments = target.split('/').filter((segment) => segment !== '' && segment !== '.');
  const firstName = segments.findIndex((segment) => segment !== '..');
  const climbs = firstName === -1 ? segments.length : firstName;

  return target.startsWith('/') || climbs > folder.length;
}
