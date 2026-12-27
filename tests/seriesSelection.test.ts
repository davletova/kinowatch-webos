import { expect, it } from 'vitest';
import { episodeTarget, historySelection, progressSelection } from '../src/seriesSelection';
import { watchProgress } from '../src/watchProgress';

const unseen = watchProgress(undefined);
const partial = watchProgress({ time: 100 }, 1000);
const seasons = [
  { number: 1, episodes: [{ number: 3, progress: partial }, { number: 4, progress: unseen }] },
  { number: 3, episodes: [{ number: 8, progress: partial }] },
];

it('takes the last episode from history even if another season is further along', () => {
  expect(historySelection(seasons, { season: 1, episode: 3 })).toEqual({ season: 0, episode: 0 });
});

it('focuses the next episode after completion, including across seasons', () => {
  const watched = watchProgress({ status: 1 });
  expect(episodeTarget(seasons, 0, 0, watched)).toEqual({ season: 0, episode: 1 });
  expect(episodeTarget(seasons, 0, 1, watched)).toEqual({ season: 1, episode: 0 });
  expect(episodeTarget(seasons, 1, 0, watched)).toEqual({ season: 1, episode: 0 });
  const completed = [{ number: 4, episodes: [{ number: 3, progress: watched }, { number: 4, progress: unseen }] }];
  expect(historySelection(completed, { season: 4, episode: 3 })).toEqual({ season: 0, episode: 1 });
});

it('falls back to the furthest episode with saved progress when history is unavailable', () => {
  expect(historySelection(seasons, { season: 3, episode: 7 })).toBeUndefined();
  expect(progressSelection(seasons)).toEqual({ season: 1, episode: 0 });
  expect(progressSelection([{ number: 1, episodes: [{ number: 1, progress: unseen }] }])).toBeUndefined();
});
