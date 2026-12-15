import { useEffect, useId, useRef, useState } from 'react';

// Apple's public H.264/AAC HLS example; no account or signed URL required.
const publicStream = 'https://devstreaming-cdn.apple.com/videos/streaming/examples/img_bipbop_adv_example_ts/master.m3u8';

export function PlaybackProbe({ stream = publicStream, title = 'Проверка HLS' }: { stream?: string; title?: string }) {
  const heading = useId();
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const player = video.current;
    return () => { if (player) { player.pause(); player.removeAttribute('src'); player.load(); } };
  }, []);
  const [events, setEvents] = useState<string[]>([]);

  function report(message: string) {
    console.info('[HLS test]', message);
    setEvents(previous => [...previous.slice(-5), message]);
  }

  async function play() {
    const player = video.current;
    if (!player) return;
    if (!player.getAttribute('src') || player.error) player.src = stream;
    try {
      await player.play();
    } catch (error) {
      report(`Не удалось запустить: ${error instanceof Error ? error.name : 'неизвестная ошибка'}`);
    }
  }

  function seek() {
    const player = video.current;
    if (!player || !Number.isFinite(player.duration)) return;
    player.currentTime = Math.min(player.currentTime + 10, player.duration);
  }

  return (
    <section aria-labelledby={heading}>
      <h2 id={heading}>{title}</h2>
      <div className="probe-actions">
        <button type="button" onClick={play}>Запустить / продолжить</button>
        <button type="button" onClick={() => video.current?.pause()}>Пауза</button>
        <button type="button" onClick={seek}>Вперёд на 10 с</button>
      </div>
      <video
        ref={video}
        playsInline
        onLoadStart={() => report('Загрузка потока')}
        onLoadedMetadata={() => report('Метаданные получены')}
        onPlaying={() => report('Воспроизведение')}
        onWaiting={() => report('Буферизация')}
        onPause={() => report('Пауза')}
        onSeeked={event => report(`Позиция после перемотки: ${Math.floor(event.currentTarget.currentTime)} с`)}
        onEnded={() => report('Воспроизведение завершено')}
        onError={event => report(`Ошибка плеера: код ${event.currentTarget.error?.code ?? 'неизвестен'}`)}
      />
      <p role="status">{events[events.length - 1] ?? 'Тестовый поток ещё не запущен'}</p>
      <ol aria-label="Последние события плеера">
        {events.map((event, index) => <li key={index}>{event}</li>)}
      </ol>
    </section>
  );
}
