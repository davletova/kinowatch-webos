import { SessionRefreshFailed, SignInRequired, withSession } from './deviceAuth';
import { candidates } from './MovieProbe';

type Summary = {
  id: string | number;
  title?: string;
  plot?: string;
  year?: number;
  posters?: { small?: string; medium?: string; big?: string };
};
export type Movie = { id: string; title: string; plot: string; year?: number; poster?: string };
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

export async function popular(page: number, signal: AbortSignal) {
  const reply = await get<{ items: Summary[]; pagination?: { current?: number; total?: number } }>(
    `items/popular?type=movie&page=${page}&perpage=${PAGE_SIZE}`, signal,
  );
  const items = reply.items.filter(item => item && /^\d+$/.test(String(item.id))).map(movie);
  const pagination = reply.pagination;
  const more = items.length > 0 && (typeof pagination?.total === 'number'
    ? (pagination.current ?? page) < pagination.total : reply.items.length === PAGE_SIZE);
  return { items, more };
}

export async function movieDetail(id: string, signal: AbortSignal) {
  const { item } = await get<{ item: Summary & { videos?: { files?: Parameters<typeof candidates>[0] }[] } }>(`items/${encodeURIComponent(id)}`, signal);
  return { ...movie(item), streams: candidates(item.videos?.find(video => video.files?.length)?.files ?? []) };
}
