import { sessionRevision, SessionRefreshFailed, SignInRequired, withSession } from './deviceAuth';
import { candidates } from './MovieProbe';
import { watchProgress, type ApiWatching } from './watchProgress';

type Summary = {
  id: string | number;
  title?: string;
  type?: string;
  plot?: string;
  year?: number;
  last_seen?: number;
  posters?: { small?: string; medium?: string; big?: string };
};
export type Movie = { id: string; title: string; plot: string; year?: number; poster?: string };
export type CatalogKind = 'movie' | 'serial';
export type CatalogTitle = Movie & { kind: CatalogKind };
export type WatchTarget = { id: string; video: number; season?: number };
export const historyChangedEvent = 'kinowatch:history-changed';
export type RecentTitle = Movie & { kind: CatalogKind; season?: number; episode?: number };
export type EpisodeLocation = { season: number; episode: number };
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

export async function searchCatalog(kind: CatalogKind | undefined, query: string, page: number, signal: AbortSignal) {
  const params = new URLSearchParams({ q: query.trim(), field: 'title', page: String(page) });
  const { items, pagination } = await get<{ items: Summary[]; pagination?: { current?: number; total?: number } }>(`items/search?${params}`, signal);
  return {
    items: items.flatMap<CatalogTitle>(item => {
      const type = item?.type;
      if ((type !== 'movie' && type !== 'serial') || (kind && type !== kind) || !/^\d+$/.test(String(item.id))) return [];
      return [{ ...movie(item), kind: type }];
    }),
    more: typeof pagination?.total === 'number' && (pagination.current ?? page) < pagination.total,
  };
}

let watchWrites = Promise.resolve();

export function markWatchTime(target: WatchTarget, position: number): Promise<void> {
  const revision = sessionRevision();
  const params = new URLSearchParams({ id: target.id, video: String(target.video || 1), time: String(Math.floor(position)) });
  if (target.season && target.season > 0) params.set('season', String(target.season));
  // Queue writes across player sessions so an older position cannot arrive last.
  const write = watchWrites.then(async () => {
    if (revision !== sessionRevision()) throw new SignInRequired();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 40_000);
    try {
      const reply = await get<{ status?: number }>(`watching/marktime?${params}`, controller.signal);
      if (reply.status !== undefined && reply.status !== 200) throw new CatalogHttpError(reply.status);
    } finally { clearTimeout(timeout); }
  });
  watchWrites = write.catch(() => {});
  return write;
}

type HistoryEntry = { item: Summary; last_seen?: number; media?: { number?: number; snumber?: number } };

async function* historyPages(signal: AbortSignal) {
  for (let page = 1; ; page++) {
    const reply = await get<{
      items?: Summary[];
      history?: HistoryEntry[];
      pagination?: { current?: number; total?: number };
    }>(`history?page=${page}`, signal);
    const entries: HistoryEntry[] = reply.history?.length ? reply.history : (reply.items ?? []).map(item => ({ item }));
    if (!entries.length) return;
    yield entries;
    const total = reply.pagination?.total;
    if (signal.aborted || typeof total !== 'number' || !Number.isFinite(total) || page >= total) return;
  }
}

export async function lastSeriesEpisode(id: string, signal: AbortSignal): Promise<EpisodeLocation | undefined> {
  for await (const entries of historyPages(signal)) {
    for (const { item, media } of entries) {
      if (item?.type !== 'serial' || String(item.id) !== id) continue;
      const season = media?.snumber;
      const episode = media?.number;
      if (typeof season === 'number' && season >= 0 && typeof episode === 'number' && episode > 0) return { season, episode };
    }
  }
}

export async function recentHistory(signal: AbortSignal, now = new Date()): Promise<RecentTitle[]> {
  // Subtract two calendar months, clamping e.g. August 31 to June 30.
  const cutoff = new Date(now.getTime());
  const day = cutoff.getUTCDate();
  cutoff.setUTCDate(1);
  cutoff.setUTCMonth(cutoff.getUTCMonth() - 2);
  const lastDay = new Date(cutoff.getTime());
  lastDay.setUTCMonth(lastDay.getUTCMonth() + 1, 0);
  cutoff.setUTCDate(Math.min(day, lastDay.getUTCDate()));
  const oldest = Math.floor(cutoff.getTime() / 1000);
  const newest = Math.floor(now.getTime() / 1000);
  const result: RecentTitle[] = [];
  const seen = new Set<string>();
  for await (const entries of historyPages(signal)) {
    let beyondCutoff = false;
    for (const { item, media, last_seen } of entries) {
      const watchedAt = last_seen ?? item?.last_seen;
      if (typeof watchedAt !== 'number' || !Number.isFinite(watchedAt) || watchedAt <= 0 || watchedAt > newest) continue;
      if (watchedAt < oldest) { beyondCutoff = true; continue; }
      if (!item || (item.type !== 'movie' && item.type !== 'serial') || !/^\d+$/.test(String(item.id))) continue;
      const key = `${item.type}:${item.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      result.push({ ...movie(item), kind: item.type, season: media?.snumber, episode: media?.number });
    }
    // History is newest first; once we cross the cutoff no later page is needed.
    if (beyondCutoff) break;
  }
  return result;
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
  videos?: { number?: number; duration?: number; watching?: ApiWatching; files?: Parameters<typeof candidates>[0] }[];
  seasons?: { number: number; episodes?: {
    number: number; title?: string; thumbnail?: string; duration?: number; watching?: ApiWatching; files?: Parameters<typeof candidates>[0];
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
  return { ...overview(item, duration), streams: candidates(primary?.files ?? []), videoNumber: primary?.number || 1, progress: watchProgress(primary?.watching, duration) };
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
      progress: watchProgress(episode.watching, episode.duration),
    })).sort((a, b) => a.number - b.number),
  })).sort((a, b) => a.number - b.number);
  return { ...overview(item), seasons };
}
