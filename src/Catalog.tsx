import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { catalogError, historyChangedEvent, movieDetail, popular, recentHistory, searchCatalog, type CatalogKind, type CatalogTitle, type Movie, type RecentTitle } from './catalogApi';
import { flushSync } from 'react-dom';
import { FullscreenPlayer, type PlayerHandle } from './FullscreenPlayer';
import { SeriesCard } from './SeriesCard';
import { WatchIndicator } from './WatchIndicator';
import { watchLabel } from './watchProgress';

const popularColumns = 6; // Keep in sync with .movie-grid.
const searchColumns = 2; // Keep in sync with .movie-grid--search.

const sections = { recent: 'Недавно смотрели', movie: 'Фильмы', serial: 'Сериалы' } as const;
const sectionOrder = ['recent', 'movie', 'serial'] as const;
type Section = typeof sectionOrder[number];

function MovieCard({ title, plot, onBack, id, poster, year }: Movie & { onBack: () => void }) {
  const [detail, setDetail] = useState<Awaited<ReturnType<typeof movieDetail>>>();
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [stream, setStream] = useState(0);
  const panel = useRef<HTMLElement>(null);
  const player = useRef<PlayerHandle>(null);
  const [watching, setWatching] = useState<number>();
  const returning = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 50_000);
    let mounted = true;
    movieDetail(id, controller.signal).then(result => {
      if (mounted) setDetail(result);
    }).catch(error => {
      if (mounted) setError(catalogError(error));
    }).finally(() => clearTimeout(timer));
    return () => { mounted = false; controller.abort(); clearTimeout(timer); };
  }, [id, attempt]);

  useLayoutEffect(() => {
    panel.current?.querySelector<HTMLElement>('[data-watch], [data-retry], button')?.focus();
  }, []);
  useLayoutEffect(() => {
    const back = panel.current?.querySelector('[data-back]');
    if (document.activeElement === back || document.activeElement === document.body) {
      panel.current?.querySelector<HTMLElement>('[data-watch], [data-retry]')?.focus();
    }
  }, [detail, error]);

  useLayoutEffect(() => {
    if (watching === undefined && returning.current) {
      returning.current = false;
      panel.current?.querySelector<HTMLElement>('[data-watch]')?.focus();
    }
  }, [watching]);

  const selected = detail?.streams[stream];

  function watch(position: number) {
    // Mount synchronously so play() runs within the remote's OK activation.
    flushSync(() => setWatching(position));
    player.current?.start();
  }

  if (watching !== undefined && selected && detail) return <FullscreenPlayer ref={player} stream={selected.url}
    title={detail.title} startAt={watching} watchTarget={{ id, video: detail.videoNumber }} onClose={progress => {
      if (progress) setDetail(previous => previous && { ...previous, progress });
      returning.current = true;
      setWatching(undefined);
    }} />;

  const cover = detail?.poster ?? poster;
  const synopsis = detail?.plot || plot;
  const facts = detail?.facts.length ? detail.facts : year ? [['Год выхода', String(year)]] : [];
  return (
    <section ref={panel} className="movie-detail" aria-labelledby="movie-heading">
      <button type="button" data-back onClick={onBack}>← В каталог</button>
      <div className="movie-detail-grid">
        <div className="movie-detail-poster">
          <span aria-hidden="true">🎬</span>
          {cover && <img key={cover} src={cover} alt="" onError={event => { event.currentTarget.hidden = true; }} />}
          <WatchIndicator progress={detail?.progress} />
        </div>
        <div className="movie-detail-info">
          <h2 id="movie-heading">{detail?.title ?? title}</h2>
          {detail?.originalTitle && detail.originalTitle !== (detail?.title ?? title) && <p className="movie-original-title">{detail.originalTitle}</p>}
          {!detail && !error && <p role="status">Загрузка карточки…</p>}
          {error && <><p role="status">{error}</p><button type="button" data-retry onClick={() => { setError(''); setAttempt(value => value + 1); }}>Повторить</button></>}
          {detail && !selected && <p role="status">У этого фильма нет доступного HTTPS HLS-потока.</p>}
          {selected && <div className="movie-actions">
            <button type="button" data-watch onClick={() => watch(detail.progress.position)}>{watchLabel(detail.progress)}</button>
            {detail.streams.length > 1 && <button type="button" onClick={() => setStream(value => (value + 1) % detail.streams.length)}>Другой вариант видео</button>}
          </div>}
          {facts.length > 0 && <dl className="movie-facts">
            {facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
          </dl>}
        </div>
      </div>
      {(synopsis || detail) && <section className="movie-synopsis" aria-labelledby="synopsis-heading" tabIndex={0} data-tv-focus>
        <h3 id="synopsis-heading">Сюжет</h3>
        <p>{synopsis || 'Описание не указано.'}</p>
      </section>}
    </section>
  );
}

export function Catalog({ onSettings }: { onSettings: () => void }) {
  const [section, setSection] = useState<Section>('recent');
  const kind = section === 'recent' ? undefined : section;
  const sectionButtons = useRef<HTMLDivElement>(null);
  const [items, setItems] = useState<CatalogTitle[]>([]);
  const [draft, setDraft] = useState('');
  const [query, setQuery] = useState('');
  const searchInput = useRef<HTMLInputElement>(null);
  const searchButton = useRef<HTMLButtonElement>(null);
  const composing = useRef(false);
  const [isComposing, setIsComposing] = useState(false);
  const [suggestionsOpen, setSuggestionsOpen] = useState(false);
  const [matches, setMatches] = useState<{ kind: CatalogKind | undefined; query: string; items: CatalogTitle[] }>();
  const suggestionsList = useRef<HTMLUListElement>(null);
  const columns = query ? searchColumns : popularColumns;
  const [selected, setSelected] = useState<{ item: Movie; kind: CatalogKind; recentKey?: string }>();
  const [recent, setRecent] = useState<RecentTitle[]>([]);
  const [historyVersion, setHistoryVersion] = useState(0);
  const isHistory = section === 'recent' && !query;
  const historyVisible = isHistory && !selected;
  const [historyBusy, setHistoryBusy] = useState(true);
  const [historyError, setHistoryError] = useState('');
  const recentRow = useRef<HTMLDivElement>(null);
  const recentCards = useRef(new Map<string, HTMLButtonElement>());
  const recentFocus = useRef<string | undefined>(undefined);
  const [page, setPage] = useState(0);
  const [more, setMore] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const cards = useRef(new Map<string, HTMLButtonElement>());
  const loadButton = useRef<HTMLButtonElement>(null);
  const settings = useRef<HTMLButtonElement>(null);
  const focusId = useRef<string | undefined>(undefined);
  const trigger = useRef<AbortController | null>(null);
  const itemsRef = useRef<CatalogTitle[]>([]);

  const trimmedDraft = draft.trim();
  const suggestionQuery = suggestionsOpen && !isComposing && !selected && trimmedDraft.length >= 2 ? trimmedDraft : '';
  const suggestions = suggestionQuery && matches && matches.kind === kind && matches.query === suggestionQuery ? matches.items : [];

  useEffect(() => {
    if (!suggestionQuery) return;
    const controller = new AbortController();
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const delay = setTimeout(async () => {
      timeout = setTimeout(() => controller.abort(), 12_000);
      try {
        const { items } = await searchCatalog(kind, suggestionQuery, 1, controller.signal);
        if (!controller.signal.aborted) setMatches({ kind, query: suggestionQuery, items: items.slice(0, 6) });
      } catch {
        // Suggestions are optional; leave the full search available on Enter.
      } finally { clearTimeout(timeout); }
    }, 350);
    return () => { clearTimeout(delay); clearTimeout(timeout); controller.abort(); };
  }, [kind, suggestionQuery]);

  async function load(next: number, activeQuery = query, activeKind = kind) {
    if (trigger.current || (!activeQuery && !activeKind)) return;
    const controller = new AbortController();
    trigger.current = controller;
    const timer = setTimeout(() => controller.abort(), 50_000);
    setBusy(true);
    setError('');
    try {
      const result = !activeQuery && activeKind
        ? await popular(activeKind, next, controller.signal).then(result => ({
          ...result, items: result.items.map(item => ({ ...item, kind: activeKind })),
        }))
        : await searchCatalog(activeKind, activeQuery, next, controller.signal);
      if (trigger.current !== controller) return;
      const existing = new Set(itemsRef.current.map(item => item.id));
      const added = result.items.filter(item => {
        if (existing.has(item.id)) return false;
        existing.add(item.id);
        return true;
      });
      if (added.length && document.activeElement !== searchInput.current && !suggestionsList.current?.contains(document.activeElement) &&
        !sectionButtons.current?.contains(document.activeElement) && !recentRow.current?.contains(document.activeElement) && (next === 1 || document.activeElement === loadButton.current)) focusId.current = added[0].id;
      itemsRef.current = [...itemsRef.current, ...added];
      setItems(itemsRef.current);
      setPage(next);
      setMore(result.more);
    } catch (error) {
      if (trigger.current === controller) setError(catalogError(error));
    } finally {
      clearTimeout(timer);
      if (trigger.current === controller) { trigger.current = null; setBusy(false); }
    }
  }

  useEffect(() => {
    return () => { trigger.current?.abort(); trigger.current = null; };
  }, []);

  useEffect(() => {
    const refreshHistory = () => setHistoryVersion(value => value + 1);
    window.addEventListener(historyChangedEvent, refreshHistory);
    return () => window.removeEventListener(historyChangedEvent, refreshHistory);
  }, []);

  useEffect(() => {
    if (!historyVisible) return;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 50_000);
    let active = true;
    setHistoryBusy(true);
    setHistoryError('');
    void recentHistory(controller.signal).then(result => {
      if (active) setRecent(result);
    }).catch(error => {
      if (active) setHistoryError(catalogError(error));
    }).finally(() => {
      clearTimeout(timer);
      if (active) setHistoryBusy(false);
    });
    return () => { active = false; controller.abort(); clearTimeout(timer); };
  }, [historyVisible, historyVersion]);

  function changeFeed(value: string, activeSection = section) {
    trigger.current?.abort();
    trigger.current = null;
    focusId.current = undefined;
    itemsRef.current = [];
    setItems([]);
    setPage(0);
    setMore(true);
    setQuery(value);
    setBusy(false);
    setError('');
    void load(1, value, activeSection === 'recent' ? undefined : activeSection);
  }

  function switchSection(next: Section) {
    if (section === next && (next !== 'recent' || !query)) return;
    setSuggestionsOpen(false);
    setMatches(undefined);
    setSection(next);
    if (next === 'recent') setDraft('');
    changeFeed(next === 'recent' ? '' : query, next);
  }

  function submitSearch(event: FormEvent) {
    event.preventDefault();
    if (composing.current || !trimmedDraft) return;
    setSuggestionsOpen(false);
    focus(searchButton.current);
    changeFeed(trimmedDraft);
  }

  function clearSearch() {
    setSuggestionsOpen(false);
    setDraft('');
    focus(searchButton.current);
    changeFeed('');
  }

  function focus(element: HTMLElement | null | undefined) {
    element?.focus({ preventScroll: true });
    element?.scrollIntoView({ block: 'nearest' });
  }

  useLayoutEffect(() => {
    if (selected) return;
    const historyId = recentFocus.current;
    if (historyId) {
      recentFocus.current = undefined;
      focusId.current = undefined;
      focus(recentCards.current.get(historyId) ?? searchButton.current);
      return;
    }
    const id = focusId.current;
    if (id) {
      focusId.current = undefined;
      focus(cards.current.get(id) ?? searchButton.current);
    } else if (document.activeElement === document.body) {
      focus(recentRow.current?.querySelector('button') ?? cards.current.get(items[0]?.id) ?? loadButton.current ?? sectionButtons.current?.querySelector<HTMLElement>('[aria-pressed="true"]'));
    }
  }, [items, selected, busy, recent, historyBusy, historyError]);

  function searchKey(event: KeyboardEvent<HTMLFormElement>) {
    if (event.nativeEvent.isComposing || composing.current) { event.stopPropagation(); return; }
    if (!suggestions.length) return;
    if (['Escape', 'Back', 'GoBack', 'BrowserBack'].includes(event.key) || event.keyCode === 461) {
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) { focus(searchButton.current); setSuggestionsOpen(false); }
      return;
    }
    const buttons = Array.from(suggestionsList.current?.querySelectorAll('button') ?? []);
    const index = buttons.indexOf(event.target as HTMLButtonElement);
    if (index >= 0 && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
      event.preventDefault();
      return;
    }
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    if (index < 0 && event.key === 'ArrowUp') return;
    event.preventDefault();
    focus(event.key === 'ArrowDown' ? buttons[index + 1] : buttons[index - 1] ?? searchInput.current);
  }

  function gridKey(event: KeyboardEvent, index: number) {
    const key = event.key;
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(key)) return;
    event.preventDefault();
    const column = index % columns;
    if (key === 'ArrowUp' && index < columns) {
      focus(sectionButtons.current?.querySelector<HTMLElement>('[aria-pressed="true"]'));
      return;
    }
    if (key === 'ArrowDown' && index + columns >= items.length) {
      const lastRow = Math.floor((items.length - 1) / columns);
      if (Math.floor(index / columns) < lastRow) focus(cards.current.get(items[items.length - 1].id));
      else focus(loadButton.current);
      return;
    }
    if ((key === 'ArrowLeft' && column === 0) || (key === 'ArrowRight' && column === columns - 1)) return;
    const next = index + (key === 'ArrowLeft' ? -1 : key === 'ArrowRight' ? 1 : key === 'ArrowUp' ? -columns : columns);
    focus(cards.current.get(items[next]?.id));
  }

  function recentKey(event: KeyboardEvent, index: number) {
    const { key } = event;
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(key)) return;
    event.preventDefault();
    const buttons = recentRow.current?.querySelectorAll('button');
    if (!buttons?.length) return;
    const column = index % popularColumns;
    if (key === 'ArrowUp') {
      focus(buttons[index - popularColumns] ?? sectionButtons.current?.querySelector<HTMLElement>('[aria-pressed="true"]'));
    } else if (key === 'ArrowDown') {
      const nextRow = index - column + popularColumns;
      if (nextRow < buttons.length) focus(buttons[Math.min(index + popularColumns, buttons.length - 1)]);
    } else if (key === 'ArrowLeft' && column > 0) focus(buttons[index - 1]);
    else if (key === 'ArrowRight' && column < popularColumns - 1) focus(buttons[index + 1]);
  }

  function closeMovie() {
    recentFocus.current = selected?.recentKey;
    focusId.current = selected?.item.id;
    setSelected(undefined);
  }

  const recentEpisode = selected?.kind === 'serial'
    ? recent.find(entry => entry.kind === 'serial' && entry.id === selected.item.id) : undefined;
  const lastEpisode = recentEpisode?.season !== undefined && recentEpisode.episode !== undefined
    ? { season: recentEpisode.season, episode: recentEpisode.episode } : undefined;

  if (selected) return (
    <div onKeyDown={event => {
      if (event.key === 'Escape' || event.key === 'Back' || event.key === 'GoBack' || event.key === 'BrowserBack' || event.keyCode === 461) {
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat) closeMovie();
      }
    }}>
      {selected.kind === 'movie' ? <MovieCard {...selected.item} onBack={closeMovie} /> : <SeriesCard {...selected.item} lastEpisode={lastEpisode} onBack={closeMovie} />}
    </div>
  );

  return (
    <section aria-labelledby="catalog-heading" onKeyDown={event => {
      if (!query || !(['Escape', 'Back', 'GoBack', 'BrowserBack'].includes(event.key) || event.keyCode === 461)) return;
      if (event.nativeEvent.isComposing || composing.current) return;
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) {
        if (event.target === searchInput.current) focus(searchButton.current);
        else clearSearch();
      }
    }}>
      <div className="catalog-toolbar">
        <form className="catalog-search" role="search" onSubmit={submitSearch} onKeyDown={searchKey}
          onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setSuggestionsOpen(false); }}>
          <input ref={searchInput} type="search" aria-label={kind === 'movie' ? 'Название фильма' : kind === 'serial' ? 'Название сериала' : 'Название фильма или сериала'} placeholder="Поиск по названию"
            enterKeyHint="search" value={draft} onFocus={() => setSuggestionsOpen(true)}
            onChange={event => { setDraft(event.target.value); setSuggestionsOpen(true); }}
            onCompositionStart={() => { composing.current = true; setIsComposing(true); }}
            onCompositionEnd={() => { composing.current = false; setIsComposing(false); }} />
          <button ref={searchButton} type="submit" aria-label="Найти по названию">
            <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
              <circle cx="10.5" cy="10.5" r="6.5" /><path d="m15.4 15.4 5 5" />
            </svg>
          </button>
          {suggestions.length > 0 && <ul ref={suggestionsList} className="search-suggestions" aria-label="Подсказки по названию">
            {suggestions.map((item, index) => <li key={`${item.id}-${index}`}><button type="button"
              onMouseDown={event => event.preventDefault()}
              onClick={() => { setSuggestionsOpen(false); setSelected({ item, kind: item.kind }); }}>
              <span>{item.title}</span>{item.year ? <small>{item.year}</small> : null}
            </button></li>)}
          </ul>}
        </form>
        {!query && <button ref={settings} type="button" onClick={onSettings}>Настройки</button>}
      </div>
      <div className="catalog-sections" ref={sectionButtons} role="group" aria-label="Раздел каталога"
        onKeyDown={event => {
          const buttons = Array.from(event.currentTarget.querySelectorAll('button'));
          const index = buttons.indexOf(event.target as HTMLButtonElement);
          if (index < 0) return;
          if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
            event.preventDefault();
            focus(buttons[index + (event.key === 'ArrowLeft' ? -1 : 1)]);
          } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
            event.preventDefault();
            focus(event.key === 'ArrowUp' ? searchButton.current : recentRow.current?.querySelector('button') ?? cards.current.get(items[0]?.id) ?? loadButton.current);
          }
        }}>
        {sectionOrder.map(entry => <button key={entry} type="button" aria-pressed={section === entry}
          onClick={() => switchSection(entry)}>{sections[entry]}</button>)}
      </div>
      <h2 id="catalog-heading">{query ? `${kind ? sections[kind] : 'Результаты поиска'}: «${query}»` : sections[section]}</h2>
      {isHistory ? <>
        {historyBusy && !recent.length && <p role="status">Загрузка истории…</p>}
        {historyError && <><p role="status">{historyError}</p><button type="button" ref={loadButton}
          onClick={() => setHistoryVersion(value => value + 1)}>Повторить загрузку</button></>}
        {!historyBusy && !historyError && !recent.length && <p role="status">За последние два месяца просмотров не было.</p>}
        <div ref={recentRow} className="movie-grid">
          {recent.map((item, index) => {
            const key = `${item.kind}:${item.id}`;
            const episode = item.kind === 'serial' && item.episode && item.episode > 0
              ? `${item.season && item.season > 0 ? `Сезон ${item.season} · ` : ''}Серия ${item.episode}` : undefined;
            return <button key={key} type="button" className="movie-tile"
              ref={node => { if (node) recentCards.current.set(key, node); else recentCards.current.delete(key); }}
              onKeyDown={event => recentKey(event, index)} onClick={() => setSelected({ item, kind: item.kind, recentKey: key })}>
              {item.poster ? <img src={item.poster} alt="" loading="lazy" onError={event => { event.currentTarget.hidden = true; }} /> : <span className="poster-placeholder" aria-hidden="true">🎬</span>}
              <span className="movie-tile-label"><span>{item.title}</span><small>{episode ?? (item.kind === 'serial' ? 'Сериал' : item.year || 'Фильм')}</small></span>
            </button>;
          })}
        </div>
      </> : <>
      {!query && <h3>Популярное</h3>}
      <div className={query ? 'movie-grid movie-grid--search' : 'movie-grid'} onKeyDown={event => { if (event.defaultPrevented) event.stopPropagation(); }}>
        {items.map((item, index) => <button key={item.id} type="button" className="movie-tile"
          ref={node => { if (node) cards.current.set(item.id, node); else cards.current.delete(item.id); }}
          onKeyDown={event => gridKey(event, index)} onClick={() => setSelected({ item, kind: item.kind })}>
          {item.poster ? <img src={item.poster} alt="" loading="lazy" onError={event => { event.currentTarget.hidden = true; }} /> : <span className="poster-placeholder" aria-hidden="true">🎬</span>}
          <span className="movie-tile-label"><span>{item.title}</span>{item.year ? <small>{item.year}</small> : null}</span>
        </button>)}
      </div>
      {busy && <p role="status">{query ? 'Поиск…' : kind === 'movie' ? 'Загрузка фильмов…' : 'Загрузка сериалов…'}</p>}
      {error && <p role="status">{error}</p>}
      {!busy && !error && page > 0 && !items.length && <p role="status">{query
        ? more ? 'На загруженных страницах нет результатов. Попробуйте «Показать ещё».' : 'Ничего не найдено.'
        : 'Список пока пуст.'}</p>}
      {(more || error) && (page > 0 || error) && <button type="button" ref={loadButton} aria-disabled={busy} onClick={() => void load(page + 1)}
        onKeyDown={event => {
          if (event.key !== 'ArrowUp' || !items.length) return;
          event.preventDefault();
          focus(cards.current.get(items[items.length - 1].id));
        }}>{busy ? 'Загрузка…' : error ? 'Повторить загрузку' : 'Показать ещё'}</button>}
      </>}
    </section>
  );
}
