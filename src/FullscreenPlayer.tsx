import { useImperativeHandle, useLayoutEffect, useRef, useState, type KeyboardEvent, type Ref } from 'react';

import type Hls from 'hls.js';
import { seekTarget } from './seek';
import { historyChangedEvent, markWatchTime, type WatchTarget } from './catalogApi';
import { createWatchRecorder } from './watchRecorder';
import type { WatchProgress } from './watchProgress';
import { describeAudioTracks, nativeAudioTracks, selectAudioTrack } from './audioTracks';

const inlineTracks = 3;

export type PlayerHandle = { start: () => void };
type Props = {
  stream: string;
  title: string;
  subtitle?: string;
  startAt?: number;
  watchTarget: WatchTarget;
  onClose: (progress?: WatchProgress) => void;
  onNextEpisode?: (progress?: WatchProgress) => void;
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

export function FullscreenPlayer({ stream, title, subtitle, startAt = 0, watchTarget, onClose, onNextEpisode, ref }: Props) {
  const surface = useRef<HTMLElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const recorder = useRef<ReturnType<typeof createWatchRecorder> | null>(null);
  if (!recorder.current) recorder.current = createWatchRecorder(position => {
    void markWatchTime(watchTarget, position).then(() => {
      window.dispatchEvent(new Event(historyChangedEvent));
    }).catch(() => console.warn('[KinoPub] Не удалось сохранить позицию просмотра.'));
  });
  const toggleButton = useRef<HTMLButtonElement>(null);
  const nextButton = useRef<HTMLButtonElement>(null);
  const backButton = useRef<HTMLButtonElement>(null);
  const restartButton = useRef<HTMLButtonElement>(null);
  const audioRow = useRef<HTMLDivElement>(null);
  const audioDialog = useRef<HTMLDivElement>(null);
  const moreAudio = useRef<HTMLButtonElement>(null);
  const audioOpen = useRef(false);
  const [audioMenu, setAudioMenu] = useState(false);
  const [tracks, setTracks] = useState<ReturnType<typeof describeAudioTracks>>([]);
  const [audioError, setAudioError] = useState('');
  const timer = useRef<number | undefined>(undefined);
  const attempt = useRef(0);
  const hls = useRef<Hls | null>(null);
  const mode = useRef<'idle' | 'loading' | 'hls' | 'native'>('idle');
  const generation = useRef(0);
  const startupTimer = useRef<number | undefined>(undefined);
  const nativeResume = useRef<number | null>(null);
  const wantsPlay = useRef(true);
  const hasPlayed = useRef(false);
  const confirmedTrack = useRef(-1);
  const [visible, setVisible] = useState(false);
  const [paused, setPaused] = useState(true);
  const [error, setError] = useState(false);
  const [timing, setTiming] = useState({ position: 0, duration: 0 });

  function stopTimer() { window.clearTimeout(timer.current); }

  function hide() {
    stopTimer();
    audioOpen.current = false;
    setAudioMenu(false);
    surface.current?.focus({ preventScroll: true });
    setVisible(false);
  }

  function hideLater() {
    stopTimer();
    const player = video.current;
    if (audioOpen.current || !player || player.paused || player.error) return;
    timer.current = window.setTimeout(hide, 3500);
  }

  function show() { setVisible(true); hideLater(); }

  function failure() {
    stopTimer();
    setError(true);
    setVisible(true);
  }

  function stopStartupTimer() { window.clearTimeout(startupTimer.current); }

  function playVideo() {
    const player = video.current;
    if (!player) return;
    const call = ++attempt.current;
    void player.play().catch(error => {
      if (attempt.current !== call || error?.name === 'AbortError') return;
      if (mode.current === 'hls' && error?.name !== 'NotAllowedError') fallback('ошибка запуска видео');
      else { stopStartupTimer(); failure(); }
    });
  }

  function fallback(reason: string) {
    const player = video.current;
    if (!player || mode.current === 'native' || mode.current === 'idle') return;
    const position = !hasPlayed.current && player.currentTime === 0 ? startAt : player.currentTime;
    mode.current = 'native';
    generation.current++;
    attempt.current++;
    stopStartupTimer();
    const engine = hls.current;
    hls.current = null;
    engine?.destroy();
    setTracks([]);
    setAudioError('');
    if (audioOpen.current) closeAudio();
    setError(false);
    nativeResume.current = position > 0 ? position : null;
    player.src = stream;
    if (nativeResume.current === null && wantsPlay.current) playVideo();
    console.info('[Player]', `Штатный плеер LG: ${reason}.`);
  }

  function start() {
    const player = video.current;
    if (!player) return;
    wantsPlay.current = true;
    setError(false);
    if (mode.current === 'loading') return;
    if (mode.current === 'hls') { playVideo(); return; }
    if (mode.current === 'native') {
      if (player.error) player.src = stream;
      if (nativeResume.current === null) playVideo();
      return;
    }
    mode.current = 'loading';
    const launch = ++generation.current;
    startupTimer.current = window.setTimeout(() => fallback('тайм-аут запуска hls.js'), 15_000);
    void import('hls.js').then(({ default: Hls }) => {
      if (generation.current !== launch) return;
      if (!Hls.isSupported()) { fallback('MSE недоступен'); return; }
      const engine = new Hls({ enableWorker: false, debug: false, ...(startAt > 0 ? { startPosition: startAt } : {}) });
      hls.current = engine;
      engine.on(Hls.Events.MEDIA_ATTACHED, () => engine.loadSource(stream));
      engine.on(Hls.Events.MANIFEST_PARSED, () => {
        if (hls.current !== engine) return;
        mode.current = 'hls';
        syncAudio();
        if (wantsPlay.current) playVideo();
        else stopStartupTimer();
      });
      engine.on(Hls.Events.AUDIO_TRACKS_UPDATED, () => { if (hls.current === engine) syncAudio(); });
      engine.on(Hls.Events.AUDIO_TRACK_SWITCHED, (_event, data) => {
        if (hls.current !== engine) return;
        confirmedTrack.current = data.id;
        syncAudio();
      });
      engine.on(Hls.Events.ERROR, (_event, data) => {
        if (hls.current === engine && data.fatal) fallback(`${data.type} / ${data.details}`);
      });
      engine.attachMedia(player);
    }).catch(() => { if (generation.current === launch) fallback('не удалось загрузить hls.js'); });
  }

  function syncAudio() {
    const engine = hls.current;
    if (engine) setTracks(engine.audioTracks.map((track, index) => ({
      label: track.name || track.lang || `Дорожка ${index + 1}`,
      enabled: confirmedTrack.current === index,
    })));
    else if (video.current && mode.current === 'native') setTracks(describeAudioTracks(nativeAudioTracks(video.current)));
  }

  function loadedMetadata() {
    const player = video.current;
    if (player && mode.current === 'native' && nativeResume.current !== null) {
      const position = nativeResume.current;
      nativeResume.current = null;
      try { player.currentTime = Number.isFinite(player.duration) ? Math.min(position, player.duration) : position; }
      catch { /* The new source is not seekable yet. */ }
      if (wantsPlay.current) playVideo();
    }
    syncAudio();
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
    try {
      const engine = hls.current;
      if (engine && engine.audioTracks[index]) { engine.audioTrack = index; changed = true; }
      else if (mode.current === 'native') changed = selectAudioTrack(nativeAudioTracks(player), index);
    } catch { /* The player may not allow switching this track. */ }
    if (!hls.current) syncAudio();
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
    const flushWatch = () => { recorder.current?.flush(); };
    const onVisibilityChange = () => { if (document.visibilityState === 'hidden') flushWatch(); };
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', flushWatch);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', flushWatch);
      flushWatch();
      for (const event of trackEvents) list?.removeEventListener?.(event, syncAudio);
      stopTimer();
      stopStartupTimer();
      generation.current++;
      attempt.current++;
      mode.current = 'idle';
      const engine = hls.current;
      hls.current = null;
      engine?.destroy();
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
    if (!error && (mode.current === 'loading' || !video.current.paused) && wantsPlay.current) {
      wantsPlay.current = false;
      if (mode.current === 'hls') stopStartupTimer();
      attempt.current++;
      video.current.pause();
    } else start();
  }

  function restart() {
    const player = video.current;
    if (!player || player.error || player.readyState === 0) return;
    player.currentTime = seekTarget(player.currentTime, -player.currentTime, player.seekable) ?? 0;
    updateTime();
    show();
    if (player.paused || player.ended) start();
  }

  function updateTime() {
    const player = video.current;
    if (!player) return;
    setTiming({ position: player.currentTime, duration: Number.isFinite(player.duration) ? player.duration : 0 });
  }

  function sampleWatch() {
    const player = video.current;
    if (player && !player.seeking && player.readyState >= 2 && !player.paused && !player.ended) {
      recorder.current?.sample(player.currentTime, player.duration, true);
    }
  }

  function closePlayer() { onClose(recorder.current?.flush()); }

  function keyDown(event: KeyboardEvent<HTMLElement>) {
    const { key, keyCode } = event;
    const back = ['Escape', 'Back', 'GoBack', 'BrowserBack'].includes(key) || keyCode === 461;
    if (!visible || back) {
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) {
        if (visible) hide();
        else show();
      }
      return;
    }
    if (audioOpen.current) {
      event.stopPropagation();
      const buttons = Array.from(audioDialog.current?.querySelectorAll('button') ?? []);
      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Tab'].includes(key)) {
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
      const left = key === 'ArrowLeft' || keyCode === 37;
      const topButtons = [backButton.current, restartButton.current, nextButton.current].filter(Boolean);
      const topIndex = topButtons.indexOf(event.target as HTMLButtonElement);
      if (topIndex !== -1) {
        topButtons[topIndex + (left ? -1 : 1)]?.focus({ preventScroll: true });
        return;
      }
      if (event.target instanceof Node && audioRow.current?.contains(event.target)) {
        const buttons = Array.from(audioRow.current.querySelectorAll('button'));
        const index = buttons.indexOf(event.target as HTMLButtonElement);
        buttons[index + (left ? -1 : 1)]?.focus();
        return;
      }
      if (event.target !== toggleButton.current) return;
      const player = video.current;
      if (!player || player.error) return;
      const delta = left ? -10 : 10;
      const target = seekTarget(player.currentTime, delta, player.seekable);
      if (target !== undefined) {
        player.currentTime = target;
        updateTime();
      }
      return;
    }
    const up = key === 'ArrowUp' || keyCode === 38;
    const down = key === 'ArrowDown' || keyCode === 40;
    show();
    if (!ok && !up && !down) return;
    event.stopPropagation();
    if (ok) {
      if (event.repeat) event.preventDefault();
      return; // Visible buttons use native OK activation.
    }
    event.preventDefault();
    const target = event.target;
    const inAudio = target instanceof Node && audioRow.current?.contains(target);
    const audioEntry = audioRow.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')
      ?? audioRow.current?.querySelector<HTMLButtonElement>('button');
    const inTop = target === backButton.current || target === restartButton.current || target === nextButton.current;
    const next = down
      ? inTop ? toggleButton.current : target === toggleButton.current ? audioEntry : null
      : inAudio ? toggleButton.current : target === toggleButton.current ? backButton.current : null;
    next?.focus({ preventScroll: true });
  }

  const remaining = time(timing.duration - timing.position);
  const percent = timing.duration ? Math.min(100, timing.position / timing.duration * 100) : 0;

  return (
    <section ref={surface} className="fullscreen-player" tabIndex={-1} aria-label={`Просмотр: ${title}`}
      onKeyDown={keyDown} onPointerMove={show}>
      <video ref={video} playsInline onTimeUpdate={() => { updateTime(); sampleWatch(); }} onDurationChange={updateTime}
        onSeeking={() => recorder.current?.seeking()} onSeeked={updateTime}
        onLoadedMetadata={loadedMetadata} onPlay={() => setPaused(false)} onPlaying={() => { hasPlayed.current = true; sampleWatch(); stopStartupTimer(); syncAudio(); hideLater(); }}
        onPause={event => {
          if (!event.currentTarget.ended) { recorder.current?.flush(); recorder.current?.seeking(); }
          stopTimer(); setPaused(true); setVisible(true);
        }}
        onEnded={event => {
          recorder.current?.ended(event.currentTarget.currentTime, event.currentTarget.duration);
          wantsPlay.current = false; setPaused(true); show();
        }}
        onError={() => {
          if (mode.current === 'native') failure();
          else if (mode.current === 'hls') fallback('ошибка встроенного видеодекодера');
        }} />
      {visible && <>
        <header className="player-top">
          <div className="player-actions">
            <button type="button" className="player-back" ref={backButton} aria-label="Назад к карточке" onClick={closePlayer}>
              <span aria-hidden="true">←</span>
            </button>
            <button type="button" className="player-restart" ref={restartButton} onClick={restart}
              aria-label="Смотреть сначала" title="Смотреть сначала">
              <svg viewBox="0 0 48 48" aria-hidden="true" focusable="false">
                <path d="M29 40A17 17 0 1 1 39 32" fill="none" stroke="currentColor" strokeWidth="4.5" strokeLinecap="round" />
                <path d="M34 28L44 34L35 38Z" fill="currentColor" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
                <path d="M19.5 17L30.5 24L19.5 31Z" fill="currentColor" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
              </svg>
            </button>
            {onNextEpisode && <button type="button" className="player-toggle" ref={nextButton}
              aria-label="Следующая серия" title="Следующая серия" onClick={() => onNextEpisode(recorder.current?.flush())}>
              <svg viewBox="0 0 48 48" aria-hidden="true" focusable="false">
                <g transform="translate(24 24) scale(0.837) translate(-24 -24)" fill="currentColor">
                  <path d="M14 15.5Q14 11.5 17.5 14L27.5 21.5Q31 24 27.5 26.5L17.5 34Q14 36.5 14 32.5Z" />
                  <rect x="30" y="12" width="4.5" height="24" rx="2.25" />
                </g>
              </svg>
            </button>}
          </div>
          <div className="player-title"><strong>{title}</strong>{subtitle && <small>{subtitle}</small>}</div>
        </header>
        {error && <p className="player-error" role="alert">Не удалось воспроизвести видео. Повторите попытку или вернитесь к фильму.</p>}
        <footer className="player-bottom">
          <div className="player-transport">
            <button type="button" className="player-toggle" ref={toggleButton}
              aria-label={error ? 'Повторить воспроизведение' : paused ? 'Воспроизвести' : 'Пауза'} onClick={toggle}>
              <svg viewBox="0 0 48 48" aria-hidden="true" focusable="false">
                {error || paused
                  ? <path d="M18 15.5Q18 11.5 21.5 13.5L32 21.5Q35.5 24 32 26.5L21.5 34.5Q18 36.5 18 32.5Z" transform="translate(24 24) scale(1.2) translate(-24 -24)" fill="currentColor" />
                  : <path d="M19 14V34M29 14V34" transform="translate(24 24) scale(1.1) translate(-24 -24)" fill="none" stroke="currentColor" strokeWidth="4.5" strokeLinecap="round" />}
              </svg>
            </button>
          </div>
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
