import { useState, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { Catalog } from './Catalog';
import { loadSession, subscribeSession } from './deviceAuth';
import { ApiProbe } from './ApiProbe';
import { DeviceLogin } from './DeviceLogin';
import { MovieProbe } from './MovieProbe';
import { PlaybackProbe } from './PlaybackProbe';
import './styles.css';

declare const __APP_VERSION__: string;

function App() {
  const session = useSyncExternalStore(subscribeSession, loadSession);
  const [settings, setSettings] = useState(false);
  return (
    <main onKeyDown={event => {
      if (event.defaultPrevented) return;
      const direction = { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -1, ArrowRight: 1 }[event.key];
      if (!direction) return;
      if (event.target instanceof HTMLInputElement && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) return;
      const controls = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button, input, summary')).filter(control => control.getClientRects().length > 0);
      const index = controls.indexOf(event.target as HTMLElement);
      if (index < 0) return;
      event.preventDefault();
      const next = controls[index + direction];
      next?.focus();
      next?.scrollIntoView({ block: 'nearest' });
    }}>
      <header>
        <h1>KinoWatch для webOS</h1>
        <small>v{__APP_VERSION__}</small>
      </header>
      {session && !settings ? <Catalog onSettings={() => setSettings(true)} /> : <>
        {settings && <button type="button" autoFocus onClick={() => setSettings(false)}>← К фильмам</button>}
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
