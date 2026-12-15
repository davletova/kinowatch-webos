import { mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

mkdirSync('artifacts', { recursive: true });
// npm adds the project's node_modules/.bin to PATH.
const result = spawnSync('ares-package', ['dist', '-o', 'artifacts'], {
  stdio: 'inherit',
  shell: process.platform === 'win32',
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
