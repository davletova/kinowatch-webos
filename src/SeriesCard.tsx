import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { catalogError, lastSeriesEpisode, seriesDetail, type EpisodeLocation, type Movie } from './catalogApi';
import { FullscreenPlayer, type PlayerHandle } from './FullscreenPlayer';
import { WatchIndicator } from './WatchIndicator';
import { watchLabel, type WatchProgress } from './watchProgress';
import { episodeTarget, historySelection, progressSelection } from './seriesSelection';

export function SeriesCard({ id, title, poster, plot, year, onBack, lastEpisode }: Movie & { onBack: () => void; lastEpisode?: EpisodeLocation }) {
  const [detail, setDetail] = useState<Awaited<ReturnType<typeof seriesDetail>>>();
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [seasonIndex, setSeasonIndex] = useState(0);
  const [initialFocus, setInitialFocus] = useState<number>();
  const incomingLocation = useRef(lastEpisode);
  const navigated = useRef(false);
  const [playback, setPlayback] = useState<{ index: number; position: number }>();
  const playing = playback?.index;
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
    let historyTimer: ReturnType<typeof setTimeout> | undefined;
    function selectInitial(selection?: { season: number; episode: number }) {
      if (!mounted || navigated.current || !selection) return;
      setSeasonIndex(selection.season);
      setInitialFocus(selection.episode);
    }
    void seriesDetail(id, controller.signal).then(async result => {
      if (!mounted) return;
      clearTimeout(timer);
      setDetail(result);
      const exact = historySelection(result.seasons, incomingLocation.current);
      const fallback = progressSelection(result.seasons);
      selectInitial(exact ?? fallback);
      if (exact || !fallback) return;
      // An older series may not be on the month-long history shelf.
      historyTimer = setTimeout(() => controller.abort(), 6_000);
      try {
        const location = await lastSeriesEpisode(id, controller.signal);
        selectInitial(historySelection(result.seasons, location));
      } catch { /* Keep the fallback; history is optional. */ }
    }).catch(error => {
      if (mounted) setError(catalogError(error));
    }).finally(() => { clearTimeout(timer); clearTimeout(historyTimer); });
    return () => { mounted = false; controller.abort(); clearTimeout(timer); clearTimeout(historyTimer); };
  }, [id, attempt]);

  useLayoutEffect(() => {
    if (playing !== undefined) return;
    const back = panel.current?.querySelector<HTMLElement>('[data-series-back]');
    const index = returnTo.current ?? initialFocus;
    returnTo.current = undefined;
    if (initialFocus !== undefined) setInitialFocus(undefined);
    if (index === undefined && document.activeElement !== document.body && document.activeElement !== back) return;
    const target = index === undefined
      ? panel.current?.querySelector<HTMLElement>('[data-series-retry]') ?? back
      : panel.current?.querySelector<HTMLElement>(`[data-episode="${index}"]`) ?? back;
    target?.focus({ preventScroll: true });
    if (index !== undefined) target?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [detail, error, playing, seasonIndex, initialFocus]);

  function watch(index: number) {
    const entry = season?.episodes[index];
    if (!entry?.streams.length) return;
    const position = entry.progress.position;
    // Keep playback within the OK/click activation, as on the film card.
    flushSync(() => setPlayback({ index, position }));
    player.current?.start();
  }

  if (detail && season && episode && stream && playing !== undefined) {
    const nextIndex = playing + 1;
    const hasNext = !!season.episodes[nextIndex]?.streams.length;
    function storeProgress(progress?: WatchProgress) {
      if (!progress) return;
      setDetail(previous => previous && {
        ...previous,
        seasons: previous.seasons.map((entry, index) => index !== seasonIndex ? entry : {
          ...entry,
          episodes: entry.episodes.map((item, index) => index === playing ? { ...item, progress } : item),
        }),
      });
    }
    return <FullscreenPlayer key={`${season.number}:${episode.number}`} ref={player} stream={stream.url}
      title={detail.title} startAt={playback?.position} watchTarget={{ id, season: season.number, video: episode.number }}
      subtitle={`Сезон ${season.number} · Серия ${episode.number}${episode.title ? ` · ${episode.title}` : ''}`}
      onNextEpisode={hasNext ? progress => { storeProgress(progress); watch(nextIndex); } : undefined}
      onClose={progress => {
        storeProgress(progress);
        const next = episodeTarget(detail.seasons, seasonIndex, playing, progress);
        returnTo.current = next.episode;
        setSeasonIndex(next.season);
        setPlayback(undefined);
      }} />;
  }

  const cover = detail?.poster ?? poster;
  const synopsis = detail?.plot || plot;
  const name = detail?.title ?? title;
  const facts = detail?.facts.length ? detail.facts : year ? [['Год выхода', String(year)]] : [];
  return (
    <section ref={panel} className="movie-detail" aria-labelledby="series-heading"
      onKeyDownCapture={event => { if (detail && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter', ' '].includes(event.key)) navigated.current = true; }}
      onClickCapture={() => { if (detail) navigated.current = true; }}>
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
            first?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
          }}>
          {detail.seasons.map((entry, index) => <button key={entry.number} type="button" aria-pressed={index === seasonIndex}
            onClick={() => setSeasonIndex(index)}>Сезон {entry.number}</button>)}
        </div>}
        {!season?.episodes.length && <p role="status">В этом сериале или сезоне пока нет серий.</p>}
        {!!season?.episodes.length && <ul className="series-episodes">
          {season.episodes.map((entry, index) => <li key={`${season.number}-${entry.number}`}>
            <button type="button" className="series-episode" data-episode={index} aria-disabled={!entry.streams.length}
              onClick={() => watch(index)} onKeyDown={event => {
                const { key } = event;
                if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(key)) return;
                event.preventDefault();
                if (key === 'ArrowDown') return;
                const target = key === 'ArrowUp'
                  ? panel.current?.querySelector<HTMLElement>('.series-seasons [aria-pressed="true"]')
                    ?? panel.current?.querySelector<HTMLElement>('[data-series-back]')
                  : panel.current?.querySelector<HTMLElement>(`[data-episode="${index + (key === 'ArrowLeft' ? -1 : 1)}"]`);
                target?.focus({ preventScroll: true });
                target?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
              }}>
              <span className="series-thumbnail">
                <span aria-hidden="true">▶</span>
                {entry.thumbnail && <img src={entry.thumbnail} alt="" loading="lazy" onError={event => { event.currentTarget.hidden = true; }} />}
                <WatchIndicator progress={entry.progress} />
              </span>
              <span><strong>Серия {entry.number}</strong>{entry.title && <span>{entry.title}</span>}
                {!entry.streams.length ? <small>Нет доступного потока</small>
                  : entry.progress.state !== 'unseen' && <small>{watchLabel(entry.progress)}</small>}
              </span>
            </button>
          </li>)}
        </ul>}
      </section>}
    </section>
  );
}
