import { afterEach, describe, expect, it, vi } from 'vitest';
import { movieDetail, popular, searchMovies } from '../src/catalogApi';

vi.mock('../src/deviceAuth', () => ({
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
    const result = await popular(2, new AbortController().signal);
    const [url] = request.mock.calls[0];
    expect(url.pathname).toBe('/v1/items/popular');
    expect(url.searchParams.get('type')).toBe('movie');
    expect(url.searchParams.get('perpage')).toBe('24');
    expect(url.searchParams.get('page')).toBe('2');
    expect(result).toEqual({ more: true, items: [{ id: '129274', title: 'Тест', year: 2020, plot: '', poster: 'https://example.test/cover.jpg' }] });
  });

  it('stops at the final page', async () => {
    vi.stubGlobal('fetch', async () => Response.json({ items: [{ id: 1 }], pagination: { current: 3, total: 3 } }));
    expect((await popular(3, new AbortController().signal)).more).toBe(false);
  });

  it('searches by title and leaves only films even when the API returns series', async () => {
    const request = vi.fn(async (_url: URL) => Response.json({
      items: [{ id: 2, type: 'serial', title: 'Павлин' }, { id: 3, type: 'movie', title: 'Павлин' }],
      pagination: { current: 2, total: 3 },
    }));
    vi.stubGlobal('fetch', request);
    const result = await searchMovies(' Павлин & Co ', 2, new AbortController().signal);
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
    expect(await searchMovies('Павлин', 1, new AbortController().signal)).toEqual({ items: [], more: true });
  });

  it('loads the description and playback candidates from the film card', async () => {
    vi.stubGlobal('fetch', async () => Response.json({ item: {
      id: '129274', title: 'Фильм', subname: 'Movie', plot: 'Описание', year: 2020,
      posters: { medium: 'https://example.test/medium.jpg', big: 'https://example.test/big.jpg' },
      genres: [{ title: 'Драма' }], countries: [{ title: 'США' }], director: 'Режиссёр', cast: 'Актёр',
      imdb_rating: 8.2, kinopoisk_rating: 0, duration: { total: 7200 }, videos: [{ files: [
        { h: 2160, codec: 'hevc', url: { hls4: 'https://example.test/4k.m3u8' } },
        { h: 1080, codec: 'h264', url: { hls4: 'https://example.test/1080-hls4.m3u8' } },
        { h: 1080, codec: 'h264', url: { hls2: 'https://example.test/1080-hls2.m3u8' } },
        { h: 720, codec: 'h264', url: { hls2: 'https://example.test/720-hls2.m3u8' } },
      ] }],
    } }));
    const result = await movieDetail('129274', new AbortController().signal);
    expect(result.plot).toBe('Описание');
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
