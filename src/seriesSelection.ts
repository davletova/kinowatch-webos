import type { EpisodeLocation } from './catalogApi';
import type { WatchProgress } from './watchProgress';

type Season = { number: number; episodes: { number: number; progress: WatchProgress }[] };

export function episodeTarget(seasons: Season[], season: number, episode: number, progress?: WatchProgress) {
  const current = { season, episode };
  if ((progress ?? seasons[season]?.episodes[episode]?.progress)?.state !== 'watched') return current;
  if (episode + 1 < seasons[season].episodes.length) return { season, episode: episode + 1 };
  for (let nextSeason = season + 1; nextSeason < seasons.length; nextSeason++) {
    if (seasons[nextSeason].episodes.length) return { season: nextSeason, episode: 0 };
  }
  return current;
}

export function historySelection(seasons: Season[], location?: EpisodeLocation) {
  if (!location) return;
  const season = seasons.findIndex(entry => entry.number === location.season);
  if (season < 0) return;
  const episode = seasons[season].episodes.findIndex(entry => entry.number === location.episode);
  if (episode >= 0) return episodeTarget(seasons, season, episode);
}

// Progress alone has no timestamps. Use episode order only as a fallback.
export function progressSelection(seasons: Season[]) {
  for (let season = seasons.length - 1; season >= 0; season--) {
    const episodes = seasons[season].episodes;
    for (let episode = episodes.length - 1; episode >= 0; episode--) {
      if (episodes[episode].progress.state !== 'unseen') return episodeTarget(seasons, season, episode);
    }
  }
}
