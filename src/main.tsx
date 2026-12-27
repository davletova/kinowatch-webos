import { useEffect, useState, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { Catalog } from './Catalog';
import { loadSession, subscribeSession } from './deviceAuth';
import { ApiProbe } from './ApiProbe';
import { DeviceLogin } from './DeviceLogin';
import { MovieProbe } from './MovieProbe';
import { PlaybackProbe } from './PlaybackProbe';
import './styles.css';

declare const __APP_VERSION__: string;

declare global {
  interface Window { webOS?: { platformBack?: () => void } }
}

function App() {
  const session = useSyncExternalStore(subscribeSession, loadSession);
  const [settings, setSettings] = useState(false);
  useEffect(() => {
    function backAtRoot(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing || event.repeat) return;
      if (event.keyCode !== 461 && !['Escape', 'Back', 'GoBack', 'BrowserBack'].includes(event.key)) return;
      // Player, card and search consume Back before it reaches this listener.
      if (settings) {
        event.preventDefault();
        setSettings(false);
      } else if (window.webOS?.platformBack) {
        event.preventDefault();
        window.webOS.platformBack();
      }
    }
    window.addEventListener('keydown', backAtRoot);
    return () => window.removeEventListener('keydown', backAtRoot);
  }, [settings]);
  return (
    <main onKeyDown={event => {
      if (event.defaultPrevented) return;
      const direction = { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -1, ArrowRight: 1 }[event.key];
      if (!direction) return;
      if (event.target instanceof HTMLInputElement && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) return;
      const controls = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button, input, summary, [data-tv-focus]')).filter(control => !control.matches(':disabled') && control.getClientRects().length > 0);
      const index = controls.indexOf(event.target as HTMLElement);
      if (index < 0) return;
      const next = controls[index + direction];
      if (!next) return;
      event.preventDefault();
      next.focus();
      next.scrollIntoView({ block: 'nearest' });
    }}>
      {(!session || settings) && <header>
        <h1>KinoWatch для webOS</h1>
        <small>v{__APP_VERSION__}</small>
      </header>}
      {session && !settings ? <Catalog onSettings={() => setSettings(true)} /> : <>
        {settings && <button type="button" autoFocus onClick={() => setSettings(false)}>← В каталог</button>}
        <DeviceLogin />
        <details>
          <summary>Диагностика</summary>
          <MovieProbe />
          <ApiProbe />
          <PlaybackProbe />
        </details>
      </>}
    </main>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('Missing application root');
createRoot(root).render(<App />);
