import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';

const manifest = JSON.parse(readFileSync(new URL('./public/appinfo.json', import.meta.url), 'utf8'));

export default defineConfig({
  base: './',
  build: { target: 'chrome100' },
  define: { __APP_VERSION__: JSON.stringify(manifest.version) },
});
