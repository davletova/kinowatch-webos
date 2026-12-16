import { useImperativeHandle, useLayoutEffect, useRef, useState, type KeyboardEvent, type Ref } from 'react';

export type PlayerHandle = { start: () => void };
type Props = {
  stream: string;
  title: string;
  subtitle?: string;
  onClose: () => void;
  ref: Ref<PlayerHandle>;
};

function time(seconds: number) {
  const total = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(total / 60);
  const remainder = String(total % 60).padStart(2, '0');
  return minutes >= 60
    ? `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}:${remainder}`
    : `${String(minutes).padStart(2, '0')}:${remainder}`;
}

export function FullscreenPlayer({ stream, title, subtitle, onClose, ref }: Props) {
  const surface = useRef<HTMLElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const toggleButton = useRef<HTMLButtonElement>(null);
  const backButton = useRef<HTMLButtonElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const attempt = useRef(0);
  const [visible, setVisible] = useState(false);
  const [paused, setPaused] = useState(true);
  const [error, setError] = useState(false);
  const [timing, setTiming] = useState({ position: 0, duration: 0 });

  function stopTimer() { window.clearTimeout(timer.current); }

  function hideLater() {
    stopTimer();
    const player = video.current;
    if (!player || player.paused || player.error) return;
    timer.current = window.setTimeout(() => {
      surface.current?.focus({ preventScroll: true });
      setVisible(false);
    }, 3500);
  }

  function show() { setVisible(true); hideLater(); }

  function failure() {
    stopTimer();
    setError(true);
    setVisible(true);
  }

  function start() {
    const player = video.current;
    if (!player) return;
    const call = ++attempt.current;
    setError(false);
    if (!player.getAttribute('src') || player.error) player.src = stream;
    void player.play().catch(error => {
      if (attempt.current === call && error?.name !== 'AbortError') failure();
    });
  }

  useImperativeHandle(ref, () => ({ start }));
  useLayoutEffect(() => {
    const player = video.current;
    surface.current?.focus({ preventScroll: true });
    return () => {
      stopTimer();
      attempt.current++;
      player?.pause();
      player?.removeAttribute('src');
      player?.load();
    };
  }, []);
  useLayoutEffect(() => {
    if (visible && document.activeElement === surface.current) toggleButton.current?.focus({ preventScroll: true });
  }, [visible]);

  function toggle() {
    if (!video.current) return;
    show();
    if (error || video.current.paused) start();
    else { attempt.current++; video.current.pause(); }
  }

  function updateTime() {
    const player = video.current;
    if (!player) return;
    setTiming({ position: player.currentTime, duration: Number.isFinite(player.duration) ? player.duration : 0 });
  }

  function keyDown(event: KeyboardEvent<HTMLElement>) {
    const { key, keyCode } = event;
    if (['Escape', 'Back', 'GoBack', 'BrowserBack'].includes(key) || keyCode === 461) {
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) {
        if (visible) onClose();
        else show();
      }
      return;
    }
    const playPause = key === 'MediaPlayPause' || keyCode === 179;
    if (playPause) {
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) toggle();
      return;
    }
    const ok = key === 'Enter' || key === ' ' || keyCode === 13;
    const arrow = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(key);
    if (!ok && !arrow) { show(); return; }
    event.stopPropagation();
    if (ok && event.repeat) { event.preventDefault(); return; }
    if (!visible || event.target === surface.current) {
      event.preventDefault();
      if (ok) toggle();
      else show();
      return;
    }
    show();
    if (!arrow) return; // Visible buttons use native OK activation.
    event.preventDefault();
    const target = event.target;
    const next = key === 'ArrowDown' ? toggleButton.current
      : key === 'ArrowUp' && target === toggleButton.current ? backButton.current : null;
    next?.focus({ preventScroll: true });
  }

  const remaining = time(timing.duration - timing.position);
  const percent = timing.duration ? Math.min(100, timing.position / timing.duration * 100) : 0;

  return (
    <section ref={surface} className="fullscreen-player" tabIndex={-1} aria-label={`Просмотр: ${title}`}
      onKeyDown={keyDown} onPointerMove={show}>
      <video ref={video} playsInline onTimeUpdate={updateTime} onDurationChange={updateTime}
        onPlay={() => setPaused(false)} onPlaying={hideLater}
        onPause={() => { stopTimer(); setPaused(true); setVisible(true); }}
        onEnded={() => { setPaused(true); show(); }} onError={failure} />
      {visible && <>
        <header className="player-top">
          <div className="player-actions">
            <button type="button" className="player-back" ref={backButton} aria-label="Назад к карточке" onClick={onClose}>
              <span aria-hidden="true">←</span>
            </button>
          </div>
          <div className="player-title"><strong>{title}</strong>{subtitle && <small>{subtitle}</small>}</div>
        </header>
        {error && <p className="player-error" role="alert">Не удалось воспроизвести видео. Повторите попытку или вернитесь к фильму.</p>}
        <footer className="player-bottom">
          <button type="button" className="player-toggle" ref={toggleButton}
            aria-label={error ? 'Повторить воспроизведение' : paused ? 'Воспроизвести' : 'Пауза'} onClick={toggle}>
            <svg viewBox="0 0 48 48" aria-hidden="true" focusable="false">
              <circle cx="24" cy="24" r="24" fill="#fff" />
              {error || paused
                ? <path d="M18 13.5Q18 12 19.5 13L33 23Q34.5 24 33 25L19.5 35Q18 36 18 34.5Z" fill="currentColor" />
                : <path d="M19 14V34M29 14V34" fill="none" stroke="currentColor" strokeWidth="4.5" strokeLinecap="round" />}
            </svg>
          </button>
          <span>{time(timing.position)}</span>
          <div className="player-track" role="progressbar" aria-label="Прогресс просмотра" aria-valuenow={Math.round(percent)}>
            <div className="player-track-fill" style={{ width: `${percent}%` }} />
            <div className="player-track-dot" style={{ left: `${percent}%` }} />
          </div>
          <span>{timing.duration ? `−${remaining}` : '—'}</span>
        </footer>
      </>}
    </section>
  );
}
