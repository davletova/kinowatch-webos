import { useImperativeHandle, useLayoutEffect, useRef, useState, type KeyboardEvent, type Ref } from 'react';

import { seekTarget } from './seek';
import { describeAudioTracks, nativeAudioTracks, selectAudioTrack } from './audioTracks';

const inlineTracks = 3;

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
  const audioRow = useRef<HTMLDivElement>(null);
  const audioDialog = useRef<HTMLDivElement>(null);
  const moreAudio = useRef<HTMLButtonElement>(null);
  const audioOpen = useRef(false);
  const [audioMenu, setAudioMenu] = useState(false);
  const [tracks, setTracks] = useState<ReturnType<typeof describeAudioTracks>>([]);
  const [audioError, setAudioError] = useState('');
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
    if (audioOpen.current || !player || player.paused || player.error) return;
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

  function syncAudio() {
    const player = video.current;
    if (player) setTracks(describeAudioTracks(nativeAudioTracks(player)));
  }

  function openAudio() {
    audioOpen.current = true;
    stopTimer();
    setAudioMenu(true);
  }

  function closeAudio() {
    audioOpen.current = false;
    setAudioMenu(false);
    (moreAudio.current ?? toggleButton.current)?.focus({ preventScroll: true });
    hideLater();
  }

  function pickAudio(index: number) {
    const player = video.current;
    if (!player) return;
    let changed = false;
    try { changed = selectAudioTrack(nativeAudioTracks(player), index); }
    catch { /* The native player may not allow switching this track. */ }
    syncAudio();
    setAudioError(changed ? '' : 'Не удалось переключить аудиодорожку.');
    if (changed && audioOpen.current) closeAudio();
    else show();
  }

  useImperativeHandle(ref, () => ({ start }));
  useLayoutEffect(() => {
    const player = video.current;
    surface.current?.focus({ preventScroll: true });
    const list = player && nativeAudioTracks(player);
    const trackEvents = ['addtrack', 'removetrack', 'change'];
    for (const event of trackEvents) list?.addEventListener?.(event, syncAudio);
    return () => {
      for (const event of trackEvents) list?.removeEventListener?.(event, syncAudio);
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

  useLayoutEffect(() => {
    if (!audioMenu) return;
    const dialog = audioDialog.current;
    const active = dialog?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')
      ?? dialog?.querySelector<HTMLButtonElement>('[data-track]');
    (active ?? dialog)?.focus({ preventScroll: true });
    active?.scrollIntoView({ block: 'nearest' });
  }, [audioMenu]);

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
    const back = ['Escape', 'Back', 'GoBack', 'BrowserBack'].includes(key) || keyCode === 461;
    if (audioOpen.current) {
      event.stopPropagation();
      const buttons = Array.from(audioDialog.current?.querySelectorAll('button') ?? []);
      if (back) {
        event.preventDefault();
        if (!event.repeat) closeAudio();
      } else if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Tab'].includes(key)) {
        event.preventDefault();
        if (key !== 'ArrowLeft' && key !== 'ArrowRight' && buttons.length) {
          const direction = key === 'ArrowUp' || (key === 'Tab' && event.shiftKey) ? -1 : 1;
          const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
          const next = buttons[(index + direction + buttons.length) % buttons.length];
          next.focus({ preventScroll: true });
          next.scrollIntoView({ block: 'nearest' });
        }
      } else if (event.repeat && (key === 'Enter' || keyCode === 13)) event.preventDefault();
      return;
    }
    if (back) {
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
    const horizontal = key === 'ArrowLeft' || key === 'ArrowRight' || keyCode === 37 || keyCode === 39;
    if (horizontal) {
      event.preventDefault();
      event.stopPropagation();
      if (event.repeat) return;
      show();
      if (event.target instanceof Node && audioRow.current?.contains(event.target)) {
        const buttons = Array.from(audioRow.current.querySelectorAll('button'));
        const index = buttons.indexOf(event.target as HTMLButtonElement);
        buttons[index + (key === 'ArrowLeft' || keyCode === 37 ? -1 : 1)]?.focus();
        return;
      }
      const player = video.current;
      if (!player || player.error) return;
      const delta = key === 'ArrowLeft' || keyCode === 37 ? -10 : 10;
      const target = seekTarget(player.currentTime, delta, player.seekable);
      if (target !== undefined) {
        player.currentTime = target;
        updateTime();
      }
      return;
    }
    const arrow = key === 'ArrowUp' || key === 'ArrowDown';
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
    const inAudio = target instanceof Node && audioRow.current?.contains(target);
    const audioEntry = audioRow.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')
      ?? audioRow.current?.querySelector<HTMLButtonElement>('button');
    const next = key === 'ArrowDown'
      ? target === toggleButton.current ? audioEntry : target === backButton.current ? toggleButton.current : null
      : inAudio ? toggleButton.current : target === toggleButton.current ? backButton.current : null;
    next?.focus({ preventScroll: true });
  }

  const remaining = time(timing.duration - timing.position);
  const percent = timing.duration ? Math.min(100, timing.position / timing.duration * 100) : 0;

  return (
    <section ref={surface} className="fullscreen-player" tabIndex={-1} aria-label={`Просмотр: ${title}`}
      onKeyDown={keyDown} onPointerMove={show}>
      <video ref={video} playsInline onTimeUpdate={updateTime} onDurationChange={updateTime} onSeeked={updateTime}
        onLoadedMetadata={syncAudio} onPlay={() => setPaused(false)} onPlaying={() => { syncAudio(); hideLater(); }}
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
          {tracks.length > 0 && <div ref={audioRow} className="player-audio" aria-label="Аудиодорожки">
            {tracks.slice(0, inlineTracks).map((track, index) => <button key={index} type="button" title={track.label}
              aria-pressed={track.enabled} onClick={() => pickAudio(index)}>{track.enabled ? '✓ ' : ''}{track.label}</button>)}
            {tracks.length > inlineTracks && <button type="button" ref={moreAudio} aria-label="Все аудиодорожки" aria-haspopup="dialog" onClick={openAudio}>…</button>}
          </div>}
          {audioError && !audioMenu && <p className="player-audio-status" role="status">{audioError}</p>}
        </footer>
        {audioMenu && <>
          <div className="player-audio-backdrop" onClick={closeAudio} />
          <div ref={audioDialog} className="player-audio-dialog" role="dialog" aria-modal="true" aria-label="Все аудиодорожки" tabIndex={-1}>
          <h2>Аудиодорожки</h2>
          {tracks.map((track, index) => <button key={index} type="button" data-track aria-pressed={track.enabled}
            onClick={() => pickAudio(index)}>{track.enabled ? '✓ ' : ''}{track.label}</button>)}
          {audioError && <p role="status">{audioError}</p>}
          <button type="button" onClick={closeAudio}>Закрыть</button>
          </div>
        </>}
      </>}
    </section>
  );
}
