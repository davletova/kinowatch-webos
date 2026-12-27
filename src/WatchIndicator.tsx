import { progressTime, type WatchProgress } from './watchProgress';

export function WatchIndicator({ progress }: { progress?: WatchProgress }) {
  if (!progress || progress.state === 'unseen') return null;
  if (progress.state === 'watched') return <span className="watch-badge">✓ Просмотрено</span>;
  if (progress.percent === undefined) return null;
  return <span className="watch-indicator" title={`Просмотрено ${progressTime(progress.position)}`}>
    <span className="watch-progress-fill" style={{ width: `${progress.percent}%` }} />
  </span>;
}
