import { SessionRefreshFailed, SignInRequired, withSession } from './deviceAuth';
import { candidates } from './MovieProbe';

type Summary = {
  id: string | number;
  title?: string;
  type?: string;
  plot?: string;
  year?: number;
  posters?: { small?: string; medium?: string; big?: string };
};
export type Movie = { id: string; title: string; plot: string; year?: number; poster?: string };
export type CatalogKind = 'movie' | 'serial';
export const PAGE_SIZE = 24;

function movie(item: Summary): Movie {
  const poster = [item.posters?.medium, item.posters?.small, item.posters?.big].find(url => url?.startsWith('https://'));
  return { id: String(item.id), title: item.title || 'Без названия', plot: item.plot || '', year: item.year, poster };
}

async function get<T>(path: string, signal: AbortSignal): Promise<T> {
  const response = await withSession(session => {
    const url = new URL(path, 'https://api.service-kp.com/v1/');
    url.searchParams.set('access_token', session.access);
    return fetch(url, { credentials: 'omit', cache: 'no-store', signal });
  });
  if (!response.ok) throw new CatalogHttpError(response.status);
  return await response.json() as T;
}

class CatalogHttpError extends Error {
  constructor(readonly status: number) { super(); }
}

export function catalogError(error: unknown) {
  if (error instanceof SignInRequired) return 'Войдите в KinoPub по коду устройства.';
  if (error instanceof SessionRefreshFailed) return 'Не удалось продлить сессию. Попробуйте ещё раз.';
  if (error instanceof CatalogHttpError) return `KinoPub вернул HTTP ${error.status}.`;
  return 'Не удалось загрузить данные KinoPub. Попробуйте ещё раз.';
}

export async function popular(kind: CatalogKind, page: number, signal: AbortSignal) {
  const reply = await get<{ items: Summary[]; pagination?: { current?: number; total?: number } }>(
    `items/popular?type=${kind}&page=${page}&perpage=${PAGE_SIZE}`, signal,
  );
  const items = reply.items.filter(item => item && (!item.type || item.type === kind) && /^\d+$/.test(String(item.id))).map(movie);
  const pagination = reply.pagination;
  const more = typeof pagination?.total === 'number'
    ? (pagination.current ?? page) < pagination.total : reply.items.length === PAGE_SIZE;
  return { items, more };
}

export async function searchCatalog(kind: CatalogKind, query: string, page: number, signal: AbortSignal) {
  const params = new URLSearchParams({ q: query.trim(), field: 'title', page: String(page) });
  const { items, pagination } = await get<{ items: Summary[]; pagination?: { current?: number; total?: number } }>(`items/search?${params}`, signal);
  return {
    items: items.filter(item => item?.type === kind && /^\d+$/.test(String(item.id))).map(movie),
    more: typeof pagination?.total === 'number' && (pagination.current ?? page) < pagination.total,
  };
}

type Detail = Summary & {
  subname?: string;
  director?: string;
  cast?: string;
  genres?: { title?: string }[];
  countries?: { title?: string }[];
  imdb_rating?: number;
  kinopoisk_rating?: number;
  duration?: { total?: number; average?: number };
  videos?: { duration?: number; files?: Parameters<typeof candidates>[0] }[];
  seasons?: { number: number; episodes?: {
    number: number; title?: string; thumbnail?: string; files?: Parameters<typeof candidates>[0];
  }[] }[];
};

function titles(entries?: { title?: string }[]) {
  return Array.isArray(entries) ? entries.map(entry => entry?.title?.trim()).filter(Boolean).join(', ') : '';
}

function positiveNumber(...values: (number | undefined)[]) {
  return values.find(value => typeof value === 'number' && Number.isFinite(value) && value > 0);
}

function overview(item: Detail, duration?: number) {
  const imdb = positiveNumber(item.imdb_rating);
  const kp = positiveNumber(item.kinopoisk_rating);
  const rating = [kp && `Кинопоиск ${kp.toFixed(1)}`, imdb && `IMDb ${imdb.toFixed(1)}`].filter(Boolean).join(' · ');
  const facts = [
    ['Рейтинг', rating], ['Год выхода', item.year ? String(item.year) : ''],
    ['Страна', titles(item.countries)], ['Жанр', titles(item.genres)],
    ['Режиссёр', item.director?.trim() ?? ''], ['В ролях', item.cast?.trim() ?? ''],
    ['Длительность', duration ? `${Math.max(1, Math.round(duration / 60))} мин` : ''],
  ].filter(([, value]) => value);
  const summary = movie(item);
  const poster = item.posters?.big?.startsWith('https://') ? item.posters.big : summary.poster;
  return { ...summary, poster, originalTitle: item.subname?.trim(), facts };
}

async function itemDetail(id: string, signal: AbortSignal) {
  const { item } = await get<{ item: Detail }>(`items/${encodeURIComponent(id)}`, signal);
  return item;
}

export async function movieDetail(id: string, signal: AbortSignal) {
  const item = await itemDetail(id, signal);
  const primary = item.videos?.find(video => video.files?.length) ?? item.videos?.[0];
  const duration = positiveNumber(item.duration?.total, primary?.duration, item.duration?.average);
  return { ...overview(item, duration), streams: candidates(primary?.files ?? []) };
}

export async function seriesDetail(id: string, signal: AbortSignal) {
  const item = await itemDetail(id, signal);
  const seasons = (item.seasons ?? []).map(season => ({
    number: season.number,
    episodes: (season.episodes ?? []).map(episode => ({
      number: episode.number,
      title: episode.title?.trim(),
      thumbnail: /^https?:\/\//i.test(episode.thumbnail ?? '') ? episode.thumbnail : undefined,
      streams: candidates(episode.files ?? []),
    })).sort((a, b) => a.number - b.number),
  })).sort((a, b) => a.number - b.number);
  return { ...overview(item), seasons };
}
