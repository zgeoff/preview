import { expect, test } from 'bun:test';
import { pickVolumeName } from './pick-volume-name.ts';

test.each([
  [[], 'kiln.data'],
  [['kiln.data'], 'kiln.data.2'],
  [['kiln.data', 'kiln.data.2'], 'kiln.data.3'],
])('#pickVolumeName skips the doomed names %j', (doomed, name) => {
  expect(pickVolumeName('kiln.data', new Set(doomed))).toBe(name);
});
