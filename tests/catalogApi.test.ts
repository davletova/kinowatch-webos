import { afterEach, describe, expect, it, vi } from 'vitest';
import { lastSeriesEpisode, markWatchTime, movieDetail, popular, recentHistory, searchCatalog, seriesDetail } from '../src/catalogApi';
import series from './fixtures/series-contract.json';

vi.mock('../src/deviceAuth', () => ({
  sessionRevision: () => 1,
  withSession: (callback: (session: { access: string }) => Promise<Response>) => callback({ access: 'fixture' }),
  SignInRequired: class extends Error {},
  SessionRefreshFailed: class extends Error {},
}));
afterEach(() => vi.unstubAllGlobals());

describe('KinoPub catalog', () => {
  it('requests 24 popular movies and uses API pagination', async () => {
    const request = vi.fn(async (_url: URL) => Response.json({
      items: [{ id: 129274, title: 'Тест', year: 2020, posters: { medium: 'https://example.test/cover.jpg' } }],
      pagination: { current: 2, total: 3 },
    }));
    vi.stubGlobal('fetch', request);
    const result = await popular('movie', 2, new AbortController().signal);
    const [url] = request.mock.calls[0];
    expect(url.pathname).toBe('/v1/items/popular');
    expect(url.searchParams.get('type')).toBe('movie');
    expect(url.searchParams.get('perpage')).toBe('24');
    expect(url.searchParams.get('page')).toBe('2');
    expect(result).toEqual({ more: true, items: [{ id: '129274', title: 'Тест', year: 2020, plot: '', poster: 'https://example.test/cover.jpg' }] });
  });

  it('stops at the final page', async () => {
    vi.stubGlobal('fetch', async () => Response.json({ items: [{ id: 1 }], pagination: { current: 3, total: 3 } }));
    expect((await popular('movie', 3, new AbortController().signal)).more).toBe(false);
  });

  it('searches by title and leaves only films even when the API returns series', async () => {
    const request = vi.fn(async (_url: URL) => Response.json({
      items: [{ id: 2, type: 'serial', title: 'Павлин' }, { id: 3, type: 'movie', title: 'Павлин' }],
      pagination: { current: 2, total: 3 },
    }));
    vi.stubGlobal('fetch', request);
    const result = await searchCatalog('movie', ' Павлин & Co ', 2, new AbortController().signal);
    const [url] = request.mock.calls[0];
    expect(url.pathname).toBe('/v1/items/search');
    expect(url.searchParams.get('q')).toBe('Павлин & Co');
    expect(url.searchParams.get('field')).toBe('title');
    expect(url.searchParams.get('page')).toBe('2');
    expect(result.items.map(item => item.id)).toEqual(['3']);
    expect(result.more).toBe(true);
  });

  it('offers the next search page even when this page has only series', async () => {
    vi.stubGlobal('fetch', async () => Response.json({ items: [{ id: 2, type: 'serial' }], pagination: { current: 1, total: 2 } }));
    expect(await searchCatalog('movie', 'Павлин', 1, new AbortController().signal)).toEqual({ items: [], more: true });
  });

  it('requests the popular series feed and keeps its pagination', async () => {
    const request = vi.fn(async (_url: URL) => Response.json(series.popular));
    vi.stubGlobal('fetch', request);
    const result = await popular('serial', 1, new AbortController().signal);
    expect(request.mock.calls[0][0].searchParams.get('type')).toBe('serial');
    expect(result.items.map(item => item.id)).toEqual(['101']);
    expect(result.more).toBe(true);
  });

  it('searches both titles from the recent section and keeps their kinds', async () => {
    vi.stubGlobal('fetch', async () => Response.json({ items: [
      { id: 1, type: 'movie' }, { id: 2, type: 'serial' }, { id: 3, type: 'concert' },
    ] }));
    const result = await searchCatalog(undefined, 'Тест', 1, new AbortController().signal);
    expect(result.items.map(({ id, kind }) => [id, kind])).toEqual([['1', 'movie'], ['2', 'serial']]);
  });

  it('filters series from search without stopping on a movie-only page', async () => {
    const request = vi.fn(async (url: URL) => Response.json(series.searchPages[Number(url.searchParams.get('page')) - 1]));
    vi.stubGlobal('fetch', request);
    const signal = new AbortController().signal;
    expect(await searchCatalog('serial', 'Пример', 1, signal)).toEqual({ items: [], more: true });
    const result = await searchCatalog('serial', 'Пример', 2, signal);
    expect(request.mock.calls[0][0].searchParams.has('type')).toBe(false);
    expect(result.items.map(item => item.id)).toEqual(['101']);
    expect(result.more).toBe(false);
  });

  it('loads thumbnails and keeps playback candidates scoped to each episode', async () => {
    const request = vi.fn(async (_url: URL) => Response.json(series.detail));
    vi.stubGlobal('fetch', request);
    const result = await seriesDetail('101', new AbortController().signal);
    expect(request.mock.calls[0][0].pathname).toBe('/v1/items/101');
    expect(result.seasons.map(season => season.number)).toEqual([1, 2]);
    const [opening] = result.seasons[0].episodes;
    const [premiere, unavailable] = result.seasons[1].episodes;
    expect(opening).toMatchObject({ number: 1, title: 'Начало', thumbnail: 'https://example.invalid/301/preview.jpg' });
    expect(opening.streams.map(stream => stream.url)).toEqual([
      'https://example.invalid/301/master.m3u8', 'https://example.invalid/301/fallback.m3u8',
    ]);
    expect(premiere.thumbnail).toBeUndefined();
    expect(premiere.streams.map(stream => stream.url)).toEqual(['https://example.invalid/302/master.m3u8']);
    expect(unavailable.streams).toEqual([]);
  });

  it('loads all recent pages without a six-title cap and deduplicates titles', async () => {
    const now = new Date('2026-08-31T12:00:00Z');
    const last_seen = Date.parse('2026-08-20T12:00:00Z') / 1000;
    const request = vi.fn(async (url: URL) => Response.json(url.searchParams.get('page') === '1' ? {
      history: [
        { item: { id: 2, type: 'serial', title: 'Сериал' }, last_seen, media: { snumber: 2, number: 3 } },
        { item: { id: 1, type: 'movie', title: 'Фильм' }, last_seen },
      ], pagination: { current: 1, total: 3 },
    } : {
      history: [
        { item: { id: 2, type: 'serial' }, last_seen, media: { snumber: 1, number: 1 } },
        ...Array.from({ length: 10 }, (_, index) => ({ item: { id: index + 10, type: 'movie' }, last_seen })),
        { item: { id: 90, type: 'movie' }, last_seen: Date.parse('2026-07-30T12:00:00Z') / 1000 },
        { item: { id: 91, type: 'movie' }, last_seen: Date.parse('2026-06-29T12:00:00Z') / 1000 },
      ], pagination: { current: 2, total: 3 },
    }));
    vi.stubGlobal('fetch', request);
    const result = await recentHistory(new AbortController().signal, now);
    expect(request.mock.calls[0][0].pathname).toBe('/v1/history');
    expect(request.mock.calls.map(([url]) => url.searchParams.get('page'))).toEqual(['1', '2']);
    expect(result).toHaveLength(13);
    expect(result[result.length - 1].id).toBe('90');
    expect(result[0]).toMatchObject({ id: '2', kind: 'serial', season: 2, episode: 3 });
    expect(result[1]).toMatchObject({ id: '1', kind: 'movie' });
    expect(result[2].id).toBe('10');
  });

  it('finds the last episode for a series across history pages without a date cutoff', async () => {
    const request = vi.fn(async (url: URL) => Response.json(url.searchParams.get('page') === '1' ? {
      history: [{ item: { id: 8, type: 'serial' }, media: { snumber: 1, number: 7 } }],
      pagination: { current: 1, total: 3 },
    } : {
      history: [
        { item: { id: 5, type: 'serial' }, last_seen: 100, media: { snumber: 2, number: 3 } },
        { item: { id: 5, type: 'serial' }, last_seen: 50, media: { snumber: 3, number: 8 } },
      ], pagination: { current: 2, total: 3 },
    }));
    vi.stubGlobal('fetch', request);
    expect(await lastSeriesEpisode('5', new AbortController().signal)).toEqual({ season: 2, episode: 3 });
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('writes movie and episode positions to the account in call order', async () => {
    const request = vi.fn(async (_url: URL) => Response.json({ status: 200 }));
    vi.stubGlobal('fetch', request);
    await Promise.all([markWatchTime({ id: '1', video: 1 }, 123.6), markWatchTime({ id: '2', video: 4, season: 2 }, 211)]);
    const [film, episode] = request.mock.calls.map(([url]) => url);
    expect(film.pathname).toBe('/v1/watching/marktime');
    expect(Object.fromEntries(film.searchParams)).toMatchObject({ id: '1', video: '1', time: '123' });
    expect(film.searchParams.has('season')).toBe(false);
    expect(Object.fromEntries(episode.searchParams)).toMatchObject({ id: '2', video: '4', season: '2', time: '211' });
  });

  it('limits flat history to two calendar months and excludes undated entries', async () => {
    const now = new Date('2026-08-31T12:00:00Z');
    const cutoff = Date.parse('2026-06-30T12:00:00Z') / 1000;
    vi.stubGlobal('fetch', async () => Response.json({ items: [
      { id: 1, type: 'movie', title: 'Фильм', last_seen: cutoff },
      { id: 2, type: 'movie', last_seen: cutoff - 1 },
      { id: 3, type: 'movie' },
    ] }));
    expect(await recentHistory(new AbortController().signal, now)).toMatchObject([{ id: '1', kind: 'movie' }]);
  });

  it('loads the description and playback candidates from the film card', async () => {
    vi.stubGlobal('fetch', async () => Response.json({ item: {
      id: '129274', title: 'Фильм', subname: 'Movie', plot: 'Описание', year: 2020,
      posters: { medium: 'https://example.test/medium.jpg', big: 'https://example.test/big.jpg' },
      genres: [{ title: 'Драма' }], countries: [{ title: 'США' }], director: 'Режиссёр', cast: 'Актёр',
      imdb_rating: 8.2, kinopoisk_rating: 0, duration: { total: 7200 }, videos: [{ watching: { status: 0, time: 1800 }, files: [
        { h: 2160, codec: 'hevc', url: { hls4: 'https://example.test/4k.m3u8' } },
        { h: 1080, codec: 'h264', url: { hls4: 'https://example.test/1080-hls4.m3u8' } },
        { h: 1080, codec: 'h264', url: { hls2: 'https://example.test/1080-hls2.m3u8' } },
        { h: 720, codec: 'h264', url: { hls2: 'https://example.test/720-hls2.m3u8' } },
      ] }],
    } }));
    const result = await movieDetail('129274', new AbortController().signal);
    expect(result.plot).toBe('Описание');
    expect(result.progress).toEqual({ state: 'partial', position: 1800, percent: 25 });
    expect(result.poster).toBe('https://example.test/big.jpg');
    expect(result.originalTitle).toBe('Movie');
    expect(result.facts).toEqual([
      ['Рейтинг', 'IMDb 8.2'], ['Год выхода', '2020'], ['Страна', 'США'], ['Жанр', 'Драма'],
      ['Режиссёр', 'Режиссёр'], ['В ролях', 'Актёр'], ['Длительность', '120 мин'],
    ]);
    expect(result.streams.map(item => item.url)).toEqual([
      'https://example.test/1080-hls4.m3u8',
      'https://example.test/1080-hls2.m3u8',
      'https://example.test/720-hls2.m3u8',
      'https://example.test/4k.m3u8',
    ]);
  });
});
