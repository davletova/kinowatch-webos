import { useState, type FormEvent } from 'react';
import { SessionRefreshFailed, SignInRequired, withSession } from './deviceAuth';
import { PlaybackProbe } from './PlaybackProbe';
import { HlsJsProbe } from './HlsJsProbe';

type FileInfo = { codec?: string; h?: number; quality?: string; url?: Partial<Record<'hls4' | 'hls2' | 'hls', string>> };
type ItemResponse = { item?: { title?: string; videos?: { files?: FileInfo[] }[] } };
// KinoPub recommends HLS4 for alternate audio and subtitles. Keep HLS2
// available for streams that stall on LG and HLS as the last fallback.
const preferredFormats = ['hls4', 'hls2', 'hls'] as const;
export type Stream = { url: string; label: string; rank: number; height: number; format: typeof preferredFormats[number] };

function itemId(input: string): string | undefined {
  const value = input.trim();
  if (/^\d+$/.test(value)) return value;
  try {
    const url = new URL(value);
    if (!['https:', 'http:'].includes(url.protocol) || !['kino.watch', 'kino.pub'].includes(url.hostname)) return;
    return /^\/item\/view\/(\d+)\/?$/.exec(url.pathname)?.[1];
  } catch { return; }
}

export function candidates(files: FileInfo[]): Stream[] {
  const streams: Stream[] = [];
  for (const file of files) {
    const height = Number(file.h || parseInt(file.quality ?? '', 10)) || 0;
    const codec = typeof file.codec === 'string' ? file.codec : '';
    const rank = (height > 1080 ? 2 : 0) + (/264|avc/i.test(codec) ? 0 : 1);
    for (const format of preferredFormats) {
      const raw = file.url?.[format];
      if (typeof raw !== 'string') continue;
      try { if (new URL(raw).protocol !== 'https:') continue; } catch { continue; }
      streams.push({ url: raw, rank, height, format, label: `${file.quality || (height ? `${height}p` : 'качество не указано')} · ${codec || 'кодек не указан'} · ${format.toUpperCase()}` });
    }
  }
  const seen = new Set<string>();
  return streams.sort((a, b) => a.rank - b.rank || b.height - a.height ||
    preferredFormats.indexOf(a.format) - preferredFormats.indexOf(b.format)).filter(stream => {
    if (seen.has(stream.url)) return false;
    seen.add(stream.url);
    return true;
  });
}

export function MovieProbe() {
  const [input, setInput] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [movie, setMovie] = useState<{ title: string; streams: Stream[] } | null>(null);
  const [selected, setSelected] = useState(0);
  const [useHlsJs, setUseHlsJs] = useState(false);

  function report(message: string) {
    setStatus(message);
    console.info('[Movie test]', message);
  }

  async function find(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const id = itemId(input);
    if (!id) { report('Введите ID или ссылку на карточку KinoPub.'); return; }
    setBusy(true);
    setMovie(null);
    report('Запрашиваем карточку…');
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 50_000);
    try {
      const response = await withSession(session => {
        const url = new URL(`https://api.service-kp.com/v1/items/${id}`);
        url.searchParams.set('access_token', session.access);
        return fetch(url, { credentials: 'omit', cache: 'no-store', signal: controller.signal });
      });
      if (!response.ok) {
        report(response.status === 401 ? 'HTTP 401 — API отклонил запрос даже после обновления сессии.' : `API вернул HTTP ${response.status}.`);
        return;
      }
      const { item } = await response.json() as ItemResponse;
      const files = item?.videos?.find(video => video.files?.length)?.files ?? [];
      const streams = candidates(files);
      if (!streams.length) { report('Не найден HTTPS HLS-поток. Для этого теста выберите фильм, а не сериал.'); return; }
      setSelected(0);
      setMovie({ title: item?.title || 'Фильм KinoPub', streams });
      report('Поток получен. Выберите способ запуска.');
    } catch (error) {
      if (error instanceof SignInRequired) report('Сессии нет или KinoPub отклонил её продление. Войдите по коду.');
      else if (error instanceof SessionRefreshFailed) report('Не удалось продлить сессию. Она сохранена; попробуйте ещё раз.');
      else report(controller.signal.aborted ? 'Тайм-аут запроса карточки.' : error instanceof SyntaxError ? 'Ответ API не в формате JSON.' : 'Не удалось получить или обработать ответ API.');
    } finally {
      window.clearTimeout(timer);
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="movie-title">
      <h2 id="movie-title">Тест фильма KinoPub</h2>
      <form onSubmit={find}>
        <label>ID фильма или ссылка <input value={input} onChange={event => setInput(event.target.value)} placeholder="123" /></label>{' '}
        <button type="submit" aria-disabled={busy}>{busy ? 'Загрузка…' : 'Получить фильм'}</button>
      </form>
      <p role="status">{status}</p>
      {movie && <>
        <h3>{movie.title}</h3>
        <p>Поток {selected + 1} из {movie.streams.length}: {movie.streams[selected].label}</p>
        <div className="probe-actions">
          {movie.streams.length > 1 && <button type="button" onClick={() => setSelected(index => (index + 1) % movie.streams.length)}>Следующий вариант потока</button>}
          <button type="button" onClick={() => setUseHlsJs(value => !value)}>{useHlsJs ? 'Вернуться к плееру LG' : 'Проверить аудио через hls.js'}</button>
        </div>
        {useHlsJs ? <HlsJsProbe key={selected} stream={movie.streams[selected].url} />
          : <PlaybackProbe key={selected} stream={movie.streams[selected].url} title="Воспроизведение KinoPub" />}
      </>}
    </section>
  );
}
