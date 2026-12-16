import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { catalogError, movieDetail, popular, type Movie } from './catalogApi';
import { flushSync } from 'react-dom';
import { FullscreenPlayer, type PlayerHandle } from './FullscreenPlayer';

const columns = 6; // Keep in sync with .movie-grid.

function MovieCard({ title, plot, onBack, id }: Movie & { onBack: () => void }) {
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

  return (
    <section ref={panel} aria-labelledby="movie-heading">
      <button type="button" data-back onClick={onBack}>← К фильмам</button>
      <h2 id="movie-heading">{detail?.title ?? title}</h2>
      <p className="movie-plot">{detail?.plot || plot || (detail ? 'Описание не указано.' : '')}</p>
      {!detail && !error && <p role="status">Загрузка карточки…</p>}
      {error && <><p role="status">{error}</p><button type="button" data-retry onClick={() => { setError(''); setAttempt(value => value + 1); }}>Повторить</button></>}
      {detail && !selected && <p role="status">У этого фильма нет доступного HTTPS HLS-потока.</p>}
      {selected && <div className="movie-actions">
        <button type="button" data-watch onClick={watch}>Смотреть</button>
        {detail.streams.length > 1 && <button type="button" onClick={() => setStream(value => (value + 1) % detail.streams.length)}>Другой вариант видео</button>}
      </div>}
    </section>
  );
}

export function Catalog({ onSettings }: { onSettings: () => void }) {
  const [items, setItems] = useState<Movie[]>([]);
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

  async function load(next: number) {
    if (trigger.current) return;
    const controller = new AbortController();
    trigger.current = controller;
    const timer = setTimeout(() => controller.abort(), 50_000);
    setBusy(true);
    setError('');
    try {
      const result = await popular(next, controller.signal);
      if (trigger.current !== controller) return;
      const existing = new Set(itemsRef.current.map(item => item.id));
      const added = result.items.filter(item => {
        if (existing.has(item.id)) return false;
        existing.add(item.id);
        return true;
      });
      if (added.length && (next === 1 || document.activeElement === loadButton.current)) focusId.current = added[0].id;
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

  function focus(element: HTMLElement | null | undefined) {
    element?.focus({ preventScroll: true });
    element?.scrollIntoView({ block: 'nearest' });
  }

  useLayoutEffect(() => {
    if (selected) return;
    const id = focusId.current;
    if (id) {
      focusId.current = undefined;
      focus(cards.current.get(id));
    } else if (document.activeElement === document.body) {
      focus(cards.current.get(items[0]?.id) ?? loadButton.current ?? settings.current);
    }
  }, [items, selected, busy]);

  function gridKey(event: KeyboardEvent, index: number) {
    const key = event.key;
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(key)) return;
    event.preventDefault();
    const column = index % columns;
    if (key === 'ArrowUp' && index < columns) { focus(settings.current); return; }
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
    <section aria-labelledby="films-heading">
      <div className="catalog-heading">
        <h2 id="films-heading">Фильмы</h2>
        <button ref={settings} type="button" onClick={onSettings}>Настройки</button>
      </div>
      <h3>Популярное</h3>
      <div className="movie-grid" onKeyDown={event => { if (event.defaultPrevented) event.stopPropagation(); }}>
        {items.map((item, index) => <button key={item.id} type="button" className="movie-tile"
          ref={node => { if (node) cards.current.set(item.id, node); else cards.current.delete(item.id); }}
          onKeyDown={event => gridKey(event, index)} onClick={() => setSelected(item)}>
          {item.poster ? <img src={item.poster} alt="" loading="lazy" onError={event => { event.currentTarget.hidden = true; }} /> : <span className="poster-placeholder" aria-hidden="true">🎬</span>}
          <span>{item.title}</span>{item.year ? <small>{item.year}</small> : null}
        </button>)}
      </div>
      {busy && <p role="status">Загрузка фильмов…</p>}
      {error && <p role="status">{error}</p>}
      {!busy && !error && page > 0 && !items.length && <p>Список пока пуст.</p>}
      {(more || error) && (page > 0 || error) && <button type="button" ref={loadButton} aria-disabled={busy} onClick={() => void load(page + 1)}
        onKeyDown={event => {
          if (event.key !== 'ArrowUp' || !items.length) return;
          event.preventDefault();
          focus(cards.current.get(items[items.length - 1].id));
        }}>{busy ? 'Загрузка…' : error ? 'Повторить загрузку' : 'Показать ещё'}</button>}
    </section>
  );
}
