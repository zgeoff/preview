import { expect, test } from 'bun:test';
import { pickGrantChanges } from './pick-grant-changes.ts';

test.each([
  ['nothing held', [], ['mail-key'], { add: ['mail-key'], remove: [] }],
  ['the wanted held', ['mail-key'], ['mail-key'], { add: [], remove: [] }],
  ['another held', ['paint-key'], ['mail-key'], { add: ['mail-key'], remove: ['paint-key'] }],
  ['a secret wanted twice', [], ['mail-key', 'mail-key'], { add: ['mail-key'], remove: [] }],
])('it changes the grants of an imp with %s', (_title, granted, wanted, changes) => {
  const picked = pickGrantChanges(granted, wanted);

  expect(picked).toStrictEqual(changes);
});
