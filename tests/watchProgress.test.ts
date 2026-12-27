import { expect, it } from 'vitest';
import { watchLabel, watchProgress } from '../src/watchProgress';

it('takes the latest saved position and formats the resume action', () => {
  const progress = watchProgress({ status: 0, time: 1880 }, 4000);
  expect(progress).toEqual({ state: 'partial', position: 1880, percent: 47 });
  expect(watchLabel(progress)).toBe('Продолжить с 31:20');
});

it('treats 95 percent and an explicit watched status as complete', () => {
  expect(watchProgress({ time: 949.9 }, 1000).state).toBe('partial');
  const watched = watchProgress({ time: 950 }, 1000);
  expect(watched.state).toBe('watched');
  expect(watchLabel(watched)).toBe('Продолжить с 15:50');
  expect(watchProgress({ status: 1, time: 0 }).state).toBe('watched');
});

it('handles missing progress and can resume without a known duration', () => {
  expect(watchProgress(undefined)).toEqual({ state: 'unseen', position: 0 });
  expect(watchProgress({ status: -1, time: 15 }).state).toBe('unseen');
  expect(watchLabel(watchProgress({ time: 3661 }))).toBe('Продолжить с 1:01:01');
});
