import { createRoot } from 'react-dom/client';
import { ApiProbe } from './ApiProbe';
import { DeviceLogin } from './DeviceLogin';
import { MovieProbe } from './MovieProbe';
import { PlaybackProbe } from './PlaybackProbe';
import './styles.css';

declare const __APP_VERSION__: string;

function App() {
  return (
    <main onKeyDown={event => {
      const direction = { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -1, ArrowRight: 1 }[event.key];
      if (!direction) return;
      if (event.target instanceof HTMLInputElement && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) return;
      const controls = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button, input, summary'));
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
      <DeviceLogin />
      <MovieProbe />
      <ApiProbe />
      <PlaybackProbe />
    </main>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('Missing application root');
createRoot(root).render(<App />);
