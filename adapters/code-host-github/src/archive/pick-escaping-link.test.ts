import { expect, test } from 'bun:test';
import { pickEscapingLink } from './pick-escaping-link.ts';

test.each([
  ['a link to a sibling folder', 'web/a', { folder: ['web'], target: '../shared/a' }, null],
  ['a dangling link', 'a', { folder: [], target: 'nowhere' }, null],
  ['a link above the top', 'a', { folder: [], target: '..' }, 'a'],
  ['a link to itself', 'a', { folder: [], target: 'a' }, 'a'],
] as const)('it picks from %s', (_title, path, link, expected) => {
  const picked = pickEscapingLink(new Map([[path, link]]));

  expect(picked).toBe(expected);
});
