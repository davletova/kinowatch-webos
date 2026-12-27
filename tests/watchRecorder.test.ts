import { expect, it, vi } from 'vitest';
import { createWatchRecorder } from '../src/watchRecorder';

it('reports playback after five seconds, every twenty seconds, and at exit', () => {
  const send = vi.fn();
  const recorder = createWatchRecorder(send);
  for (let time = 30; time <= 56; time++) recorder.sample(time, 100, true);
  expect(send.mock.calls).toEqual([[35], [55]]);
  expect(recorder.flush()).toMatchObject({ state: 'partial', position: 56 });
  recorder.flush();
  expect(send.mock.calls).toEqual([[35], [55], [56]]);
});

it('records the latest position, even if it is behind the previous report', () => {
  const send = vi.fn();
  const recorder = createWatchRecorder(send);
  for (let time = 30; time <= 35; time++) recorder.sample(time, 100, true);
  recorder.seeking();
  recorder.sample(12, 100, true);
  expect(recorder.flush()?.position).toBe(12);
  expect(send.mock.calls).toEqual([[35], [12]]);
});

it('does not report a direct seek past 95% as completion', () => {
  const send = vi.fn();
  const recorder = createWatchRecorder(send);
  for (let time = 30; time <= 35; time++) recorder.sample(time, 100, true);
  recorder.seeking();
  recorder.sample(100, 100, true);
  expect(recorder.ended(100, 100)?.state).toBe('partial');
  expect(send.mock.calls).toEqual([[35]]);
});

it('records completion after playback near the end', () => {
  const send = vi.fn();
  const recorder = createWatchRecorder(send);
  for (let time = 90; time < 100; time++) recorder.sample(time, 100, true);
  expect(recorder.ended(100, 100)).toMatchObject({ state: 'watched', position: 100 });
  expect(send).toHaveBeenLastCalledWith(100);
});

it('does not write when merely opening a film without watching it', () => {
  const send = vi.fn();
  const recorder = createWatchRecorder(send);
  recorder.sample(45, 100, true);
  recorder.flush();
  expect(send).not.toHaveBeenCalled();
});
