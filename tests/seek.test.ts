import { expect, it } from 'vitest';
import { seekTarget } from '../src/seek';

function ranges(...entries: [number, number][]): TimeRanges {
  return { length: entries.length, start: i => entries[i][0], end: i => entries[i][1] };
}

it('seeks ten seconds in either direction', () => {
  expect(seekTarget(30, 10, ranges([0, 60]))).toBe(40);
  expect(seekTarget(30, -10, ranges([0, 60]))).toBe(20);
});
it('clamps to seekable edges', () => {
  expect(seekTarget(4, -10, ranges([0, 60]))).toBe(0);
  expect(seekTarget(58, 10, ranges([0, 60]))).toBe(60);
  expect(seekTarget(11, -10, ranges([10, 60]))).toBe(10);
});
it('avoids unavailable positions', () => {
  expect(seekTarget(15, 10, ranges([0, 20], [32, 60]))).toBe(20);
  expect(seekTarget(0, 10, ranges())).toBeUndefined();
});
