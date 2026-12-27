import { useEffect, useRef, useState } from 'react';
import type Hls from 'hls.js';

type Track = { name: string; language?: string };
const clock = (seconds: number) => `${Number.isFinite(seconds) ? seconds.toFixed(1) : '—'} с`;

export function HlsJsProbe({ stream }: { stream: string }) {
  const video = useRef<HTMLVideoElement>(null);
  const engine = useRef<Hls | null>(null);
  const switchPosition = useRef<number | null>(null);
  const [tracks, setTracks] = useState<Track[]>([]);
  const [active, setActive] = useState(-1);
  const [requested, setRequested] = useState<number | null>(null);
  const [ready, setReady] = useState(false);
  const [position, setPosition] = useState(0);
  const [status, setStatus] = useState('Проверяем поддержку hls.js…');
  const [switchStatus, setSwitchStatus] = useState('');

  function report(message: string) {
    setStatus(message);
    console.info('[hls.js test]', message);
  }

  useEffect(() => {
    const player = video.current;
    if (!player) return;
    let mounted = true;
    void import('hls.js').then(({ default: Hls }) => {
      if (!mounted) return;
      if (!Hls.isSupported()) {
        report('hls.js недоступен: не поддерживается MSE или совместимый кодек.');
        return;
      }
      const hls = new Hls({ enableWorker: false, debug: false });
      engine.current = hls;
      function syncTracks() {
        setTracks(hls.audioTracks.map(track => ({ name: track.name, language: track.lang })));
      }
      hls.on(Hls.Events.MEDIA_ATTACHED, () => hls.loadSource(stream));
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        syncTracks();
        setReady(true);
        report('Плейлист прочитан. Нажмите «Воспроизвести».');
      });
      hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, syncTracks);
      hls.on(Hls.Events.AUDIO_TRACK_SWITCHED, (_event, data) => {
        setActive(data.id);
        setRequested(null);
        const from = switchPosition.current;
        if (from !== null) {
          const info = `Подтверждена дорожка ${data.id + 1}; позиция ${clock(from)} → ${clock(player.currentTime)}.`;
          setSwitchStatus(info);
          console.info('[hls.js test]', info);
          switchPosition.current = null;
        }
      });
      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (!data.fatal) return;
        setReady(false);
        setRequested(null);
        report(`Ошибка hls.js: ${data.type} / ${data.details}.`);
      });
      report('MSE доступен. Загружаем HLS-плейлист…');
      hls.attachMedia(player);
    }).catch(() => {
      if (mounted) report('Не удалось запустить библиотеку hls.js.');
    });
    return () => {
      mounted = false;
      engine.current?.destroy();
      engine.current = null;
    };
  }, [stream]);

  function play() {
    if (!ready || !video.current) return;
    void video.current.play().catch(error => report(`Плеер не запустился: ${error instanceof Error ? error.name : 'неизвестная ошибка'}.`));
  }

  function choose(index: number) {
    if (!ready || !engine.current || !video.current || index === active) return;
    switchPosition.current = video.current.currentTime;
    setRequested(index);
    setSwitchStatus(`Переключаем на дорожку ${index + 1}…`);
    engine.current.audioTrack = index;
  }

  return (
    <section aria-label="Экспериментальный плеер hls.js">
      <h3>Тест аудиодорожек через hls.js</h3>
      <div className="probe-actions">
        <button type="button" disabled={!ready} onClick={play}>Воспроизвести</button>
        <button type="button" disabled={!ready} onClick={() => video.current?.pause()}>Пауза</button>
      </div>
      <video ref={video} playsInline onPlaying={() => report('Воспроизведение')}
        onTimeUpdate={event => setPosition(event.currentTarget.currentTime)} />
      <p role="status">{status}</p>
      <p>Позиция: {clock(position)} · дорожек в текущей группе: {tracks.length}</p>
      {tracks.length > 0 && <div className="probe-actions" aria-label="Аудиодорожки">
        {tracks.map((track, index) => <button key={index} type="button" disabled={!ready}
          aria-pressed={active === index} onClick={() => choose(index)}>
          {active === index ? '✓ ' : requested === index ? '… ' : ''}{track.name || track.language || `Дорожка ${index + 1}`}
        </button>)}
      </div>}
      {switchStatus && <p role="status">{switchStatus}</p>}
    </section>
  );
}
