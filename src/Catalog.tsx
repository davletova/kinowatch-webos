import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { catalogError, movieDetail, popular, searchMovies, type Movie } from './catalogApi';
import { flushSync } from 'react-dom';
import { FullscreenPlayer, type PlayerHandle } from './FullscreenPlayer';

const popularColumns = 6; // Keep in sync with .movie-grid.
const searchColumns = 2; // Keep in sync with .movie-grid--search.

function MovieCard({ title, plot, onBack, id, poster, year }: Movie & { onBack: () => void }) {
  const [detail, setDetail] = useState<Awaited<ReturnType<typeof movieDetail>>>();
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [stream, setStream] = useState(0);
  const panel = useRef<HTMLElement>(null);
  const player = useRef<PlayerHandle>(null);
  const [watching, setWatching] = useState(false);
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
    if (!watching && returning.current) {
      returning.current = false;
      panel.current?.querySelector<HTMLElement>('[data-watch]')?.focus();
    }
  }, [watching]);

  const selected = detail?.streams[stream];

  function watch() {
    // Mount synchronously so play() runs within the remote's OK activation.
    flushSync(() => setWatching(true));
    player.current?.start();
  }

  if (watching && selected) return <FullscreenPlayer ref={player} stream={selected.url}
    title={detail?.title ?? title} onClose={() => { returning.current = true; setWatching(false); }} />;

  const cover = detail?.poster ?? poster;
  const synopsis = detail?.plot || plot;
  const facts = detail?.facts.length ? detail.facts : year ? [['Год выхода', String(year)]] : [];
  return (
    <section ref={panel} className="movie-detail" aria-labelledby="movie-heading">
      <button type="button" data-back onClick={onBack}>← К фильмам</button>
      <div className="movie-detail-grid">
        <div className="movie-detail-poster" aria-hidden="true">
          <span>🎬</span>
          {cover && <img key={cover} src={cover} alt="" onError={event => { event.currentTarget.hidden = true; }} />}
        </div>
        <div className="movie-detail-info">
          <h2 id="movie-heading">{detail?.title ?? title}</h2>
          {detail?.originalTitle && detail.originalTitle !== (detail?.title ?? title) && <p className="movie-original-title">{detail.originalTitle}</p>}
          {!detail && !error && <p role="status">Загрузка карточки…</p>}
          {error && <><p role="status">{error}</p><button type="button" data-retry onClick={() => { setError(''); setAttempt(value => value + 1); }}>Повторить</button></>}
          {detail && !selected && <p role="status">У этого фильма нет доступного HTTPS HLS-потока.</p>}
          {selected && <div className="movie-actions">
            <button type="button" data-watch onClick={watch}>Смотреть</button>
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
  const [items, setItems] = useState<Movie[]>([]);
  const [draft, setDraft] = useState('');
  const [query, setQuery] = useState('');
  const searchInput = useRef<HTMLInputElement>(null);
  const searchButton = useRef<HTMLButtonElement>(null);
  const composing = useRef(false);
  const [isComposing, setIsComposing] = useState(false);
  const [suggestionsOpen, setSuggestionsOpen] = useState(false);
  const [matches, setMatches] = useState<{ query: string; items: Movie[] }>();
  const suggestionsList = useRef<HTMLUListElement>(null);
  const columns = query ? searchColumns : popularColumns;
  const [selected, setSelected] = useState<Movie>();
  const [page, setPage] = useState(0);
  const [more, setMore] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const cards = useRef(new Map<string, HTMLButtonElement>());
  const loadButton = useRef<HTMLButtonElement>(null);
  const settings = useRef<HTMLButtonElement>(null);
  const focusId = useRef<string | undefined>(undefined);
  const trigger = useRef<AbortController | null>(null);
  const itemsRef = useRef<Movie[]>([]);

  const trimmedDraft = draft.trim();
  const suggestionQuery = suggestionsOpen && !isComposing && !selected && trimmedDraft.length >= 2 ? trimmedDraft : '';
  const suggestions = suggestionQuery && matches?.query === suggestionQuery ? matches.items : [];

  useEffect(() => {
    if (!suggestionQuery) return;
    const controller = new AbortController();
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const delay = setTimeout(async () => {
      timeout = setTimeout(() => controller.abort(), 12_000);
      try {
        const { items } = await searchMovies(suggestionQuery, 1, controller.signal);
        if (!controller.signal.aborted) setMatches({ query: suggestionQuery, items: items.slice(0, 6) });
      } catch {
        // Suggestions are optional; leave the full search available on Enter.
      } finally { clearTimeout(timeout); }
    }, 350);
    return () => { clearTimeout(delay); clearTimeout(timeout); controller.abort(); };
  }, [suggestionQuery]);

  async function load(next: number, activeQuery = query) {
    if (trigger.current) return;
    const controller = new AbortController();
    trigger.current = controller;
    const timer = setTimeout(() => controller.abort(), 50_000);
    setBusy(true);
    setError('');
    try {
      const result = await (activeQuery ? searchMovies(activeQuery, next, controller.signal) : popular(next, controller.signal));
      if (trigger.current !== controller) return;
      const existing = new Set(itemsRef.current.map(item => item.id));
      const added = result.items.filter(item => {
        if (existing.has(item.id)) return false;
        existing.add(item.id);
        return true;
      });
      if (added.length && document.activeElement !== searchInput.current && !suggestionsList.current?.contains(document.activeElement) &&
        (next === 1 || document.activeElement === loadButton.current)) focusId.current = added[0].id;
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
    void load(1);
    return () => { trigger.current?.abort(); trigger.current = null; };
  }, []);

  function changeFeed(value: string) {
    trigger.current?.abort();
    trigger.current = null;
    focusId.current = undefined;
    itemsRef.current = [];
    setItems([]);
    setPage(0);
    setMore(true);
    setQuery(value);
    void load(1, value);
  }

  function submitSearch(event: FormEvent) {
    event.preventDefault();
    if (composing.current || !trimmedDraft) return;
    setSuggestionsOpen(false);
    focus(searchButton.current);
    changeFeed(trimmedDraft);
  }

  function returnToPopular() {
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
    const id = focusId.current;
    if (id) {
      focusId.current = undefined;
      focus(cards.current.get(id) ?? searchButton.current);
    } else if (document.activeElement === document.body) {
      focus(cards.current.get(items[0]?.id) ?? loadButton.current ?? settings.current);
    }
  }, [items, selected, busy]);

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
    if (key === 'ArrowUp' && index < columns) { focus(searchButton.current ?? settings.current); return; }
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

  function closeMovie() {
    focusId.current = selected?.id;
    setSelected(undefined);
  }

  if (selected) return (
    <div onKeyDown={event => {
      if (event.key === 'Escape' || event.key === 'Back' || event.key === 'GoBack' || event.key === 'BrowserBack' || event.keyCode === 461) {
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat) closeMovie();
      }
    }}><MovieCard {...selected} onBack={closeMovie} /></div>
  );

  return (
    <section aria-labelledby="films-heading" onKeyDown={event => {
      if (!query || !(['Escape', 'Back', 'GoBack', 'BrowserBack'].includes(event.key) || event.keyCode === 461)) return;
      if (event.nativeEvent.isComposing || composing.current) return;
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) {
        if (event.target === searchInput.current) focus(searchButton.current);
        else returnToPopular();
      }
    }}>
      <div className="catalog-toolbar">
        <form className="catalog-search" role="search" onSubmit={submitSearch} onKeyDown={searchKey}
          onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setSuggestionsOpen(false); }}>
          <input ref={searchInput} type="search" aria-label="Название фильма" placeholder="Поиск по названию"
            enterKeyHint="search" value={draft} onFocus={() => setSuggestionsOpen(true)}
            onChange={event => { setDraft(event.target.value); setSuggestionsOpen(true); }}
            onCompositionStart={() => { composing.current = true; setIsComposing(true); }}
            onCompositionEnd={() => { composing.current = false; setIsComposing(false); }} />
          <button ref={searchButton} type="submit" aria-label="Найти фильм">
            <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
              <circle cx="10.5" cy="10.5" r="6.5" /><path d="m15.4 15.4 5 5" />
            </svg>
          </button>
          {suggestions.length > 0 && <ul ref={suggestionsList} className="search-suggestions" aria-label="Подсказки по названию">
            {suggestions.map((item, index) => <li key={`${item.id}-${index}`}><button type="button"
              onMouseDown={event => event.preventDefault()}
              onClick={() => { setSuggestionsOpen(false); setSelected(item); }}>
              <span>{item.title}</span>{item.year ? <small>{item.year}</small> : null}
            </button></li>)}
          </ul>}
        </form>
        {!query && <button ref={settings} type="button" onClick={onSettings}>Настройки</button>}
      </div>
      <h2 id="films-heading">{query ? `Результаты: «${query}»` : 'Фильмы'}</h2>
      {!query && <h3>Популярное</h3>}
      <div className={query ? 'movie-grid movie-grid--search' : 'movie-grid'} onKeyDown={event => { if (event.defaultPrevented) event.stopPropagation(); }}>
        {items.map((item, index) => <button key={item.id} type="button" className="movie-tile"
          ref={node => { if (node) cards.current.set(item.id, node); else cards.current.delete(item.id); }}
          onKeyDown={event => gridKey(event, index)} onClick={() => setSelected(item)}>
          {item.poster ? <img src={item.poster} alt="" loading="lazy" onError={event => { event.currentTarget.hidden = true; }} /> : <span className="poster-placeholder" aria-hidden="true">🎬</span>}
          <span className="movie-tile-label"><span>{item.title}</span>{item.year ? <small>{item.year}</small> : null}</span>
        </button>)}
      </div>
      {busy && <p role="status">Загрузка фильмов…</p>}
      {error && <p role="status">{error}</p>}
      {!busy && !error && page > 0 && !items.length && <p role="status">{query
        ? more ? 'На загруженных страницах фильмов нет. Попробуйте «Показать ещё».' : 'Фильмы не найдены.'
        : 'Список пока пуст.'}</p>}
      {(more || error) && (page > 0 || error) && <button type="button" ref={loadButton} aria-disabled={busy} onClick={() => void load(page + 1)}
        onKeyDown={event => {
          if (event.key !== 'ArrowUp' || !items.length) return;
          event.preventDefault();
          focus(cards.current.get(items[items.length - 1].id));
        }}>{busy ? 'Загрузка…' : error ? 'Повторить загрузку' : 'Показать ещё'}</button>}
    </section>
  );
}
