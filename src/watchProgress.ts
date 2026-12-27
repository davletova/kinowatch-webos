export type ApiWatching = { status?: number; time?: number };
export type WatchProgress = { state: 'unseen' | 'partial' | 'watched'; position: number; percent?: number };

export function watchProgress(watching: ApiWatching | undefined, duration?: number): WatchProgress {
  const time = watching?.time;
  const position = typeof time === 'number' && Number.isFinite(time) ? Math.max(0, time) : 0;
  const percent = typeof duration === 'number' && duration > 0 && Number.isFinite(duration)
    ? Math.min(100, position / duration * 100) : undefined;
  if (watching?.status === 1 || (percent !== undefined && percent >= 95)) return { state: 'watched', position, percent };
  if (watching?.status !== -1 && position > 0) return { state: 'partial', position, percent };
  return { state: 'unseen', position: 0 };
}

export function progressTime(seconds: number) {
  const total = Math.floor(seconds);
  const minutes = Math.floor(total / 60);
  const part = (value: number) => String(value).padStart(2, '0');
  return minutes >= 60
    ? `${Math.floor(minutes / 60)}:${part(minutes % 60)}:${part(total % 60)}`
    : `${part(minutes)}:${part(total % 60)}`;
}

export function watchLabel(progress?: WatchProgress) {
  return progress && progress.position > 0 ? `Продолжить с ${progressTime(progress.position)}`
    : progress?.state === 'watched' ? 'Смотреть заново' : 'Смотреть';
}