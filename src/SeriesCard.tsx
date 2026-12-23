import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { catalogError, seriesDetail, type Movie } from './catalogApi';
import { FullscreenPlayer, type PlayerHandle } from './FullscreenPlayer';

export function SeriesCard({ id, title, poster, plot, year, onBack }: Movie & { onBack: () => void }) {
  const [detail, setDetail] = useState<Awaited<ReturnType<typeof seriesDetail>>>();
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [seasonIndex, setSeasonIndex] = useState(0);
  const [playing, setPlaying] = useState<number>();
  const returnTo = useRef<number | undefined>(undefined);
  const panel = useRef<HTMLElement>(null);
  const player = useRef<PlayerHandle>(null);
  const season = detail?.seasons[seasonIndex];
  const episode = playing === undefined ? undefined : season?.episodes[playing];
  const stream = episode?.streams[0];

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 50_000);
    let mounted = true;
    seriesDetail(id, controller.signal).then(result => {
      if (mounted) setDetail(result);
    }).catch(error => {
      if (mounted) setError(catalogError(error));
    }).finally(() => clearTimeout(timer));
    return () => { mounted = false; controller.abort(); clearTimeout(timer); };
  }, [id, attempt]);

  useLayoutEffect(() => {
    if (playing !== undefined) return;
    const back = panel.current?.querySelector<HTMLElement>('[data-series-back]');
    const index = returnTo.current;
    returnTo.current = undefined;
    if (index === undefined && document.activeElement !== document.body && document.activeElement !== back) return;
    const target = index === undefined
      ? panel.current?.querySelector<HTMLElement>('[data-series-retry]') ?? back
      : panel.current?.querySelector<HTMLElement>(`[data-episode="${index}"]`) ?? back;
    target?.focus({ preventScroll: true });
    if (index !== undefined) target?.scrollIntoView({ block: 'nearest' });
  }, [detail, error, playing]);

  function watch(index: number) {
    if (!season?.episodes[index]?.streams.length) return;
    // Keep playback within the OK/click activation, as on the film card.
    flushSync(() => setPlaying(index));
    player.current?.start();
  }

  if (season && episode && stream) return <FullscreenPlayer ref={player} stream={stream.url}
    title={detail?.title ?? title}
    subtitle={`Сезон ${season.number} · Серия ${episode.number}${episode.title ? ` · ${episode.title}` : ''}`}
    onClose={() => { returnTo.current = playing; setPlaying(undefined); }} />;

  const cover = detail?.poster ?? poster;
  const synopsis = detail?.plot || plot;
  const name = detail?.title ?? title;
  const facts = detail?.facts.length ? detail.facts : year ? [['Год выхода', String(year)]] : [];
  return (
    <section ref={panel} className="movie-detail" aria-labelledby="series-heading">
      <button type="button" data-series-back onClick={onBack}>← К сериалам</button>
      <div className="movie-detail-grid">
        <div className="movie-detail-poster" aria-hidden="true">
          <span>🎬</span>
          {cover && <img key={cover} src={cover} alt="" onError={event => { event.currentTarget.hidden = true; }} />}
        </div>
        <div className="movie-detail-info">
          <h2 id="series-heading">{name}</h2>
          {detail?.originalTitle && detail.originalTitle !== name && <p className="movie-original-title">{detail.originalTitle}</p>}
          {facts.length > 0 && <dl className="movie-facts">
            {facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
          </dl>}
          {synopsis && <p className="series-synopsis">{synopsis}</p>}
        </div>
      </div>
      {!detail && !error && <p role="status">Загрузка серий…</p>}
      {error && <><p role="status">{error}</p><button type="button" data-series-retry onClick={() => {
        panel.current?.querySelector<HTMLElement>('[data-series-back]')?.focus();
        setError(''); setAttempt(value => value + 1);
      }}>Повторить</button></>}
      {detail && <section aria-labelledby="episodes-heading">
        <h3 id="episodes-heading">Серии</h3>
        {detail.seasons.length > 1 && <div className="catalog-sections series-seasons" role="group" aria-label="Сезоны"
          onKeyDown={event => {
            if (event.key !== 'ArrowDown' || !season?.episodes.length) return;
            event.preventDefault();
            const first = panel.current?.querySelector<HTMLElement>('[data-episode]');
            first?.focus();
            first?.scrollIntoView({ block: 'nearest' });
          }}>
          {detail.seasons.map((entry, index) => <button key={entry.number} type="button" aria-pressed={index === seasonIndex}
            onClick={() => setSeasonIndex(index)}>Сезон {entry.number}</button>)}
        </div>}
        {!season?.episodes.length && <p role="status">В этом сериале или сезоне пока нет серий.</p>}
        {!!season?.episodes.length && <ul className="series-episodes">
          {season.episodes.map((entry, index) => <li key={`${season.number}-${entry.number}`}>
            <button type="button" className="series-episode" data-episode={index} aria-disabled={!entry.streams.length}
              onClick={() => watch(index)} onKeyDown={event => {
                if (index !== 0 || event.key !== 'ArrowUp') return;
                event.preventDefault();
                const target = panel.current?.querySelector<HTMLElement>('.series-seasons [aria-pressed="true"]')
                  ?? panel.current?.querySelector<HTMLElement>('[data-series-back]');
                target?.focus();
                target?.scrollIntoView({ block: 'nearest' });
              }}>
              <span className="series-thumbnail" aria-hidden="true">
                <span>▶</span>
                {entry.thumbnail && <img src={entry.thumbnail} alt="" loading="lazy" onError={event => { event.currentTarget.hidden = true; }} />}
              </span>
              <span><strong>Серия {entry.number}</strong>{entry.title && <span>{entry.title}</span>}
                {!entry.streams.length && <small>Нет доступного потока</small>}
              </span>
            </button>
          </li>)}
        </ul>}
      </section>}
    </section>
  );
}
