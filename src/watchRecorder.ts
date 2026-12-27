import { watchProgress } from './watchProgress';

// Track real playback time, not the distance moved by a seek.
export function createWatchRecorder(send: (position: number) => void) {
  let previous: number | undefined;
  let played = 0;
  let sinceWrite = 0;
  let nearEnd = 0;
  let advancedSinceSeek = false;
  let position: number | undefined;
  let duration: number | undefined;
  let sent: number | undefined;

  function flush() {
    if (played < 1 || position === undefined) return;
    const seconds = Math.floor(position);
    if (sent !== seconds) {
      sent = seconds;
      sinceWrite = 0;
      send(seconds);
    }
    return watchProgress({ time: position }, duration);
  }

  function sample(time: number, length: number, playing: boolean) {
    if (!Number.isFinite(time) || time < 0) return;
    duration = Number.isFinite(length) && length > 0 ? length : undefined;
    const delta = playing && previous !== undefined ? time - previous : 0;
    const advanced = delta > 0 && delta <= 3;
    const ending = duration !== undefined && time >= duration * 0.95;
    if (advanced) {
      advancedSinceSeek = true;
      played += delta;
      sinceWrite += delta;
      if (ending) nearEnd += delta;
    }
    if (!ending || delta < 0 || delta > 3) nearEnd = 0;
    if (delta < 0 || delta > 3) advancedSinceSeek = false;
    previous = playing ? time : undefined;
    // Do not turn a seek to the credits into a completion by itself.
    if ((!ending && played >= 1) || (ending && nearEnd >= 2)) position = time;
    if ((sent === undefined && played >= 5) || sinceWrite >= 20) flush();
  }

  function seeking() { previous = undefined; nearEnd = 0; advancedSinceSeek = false; }

  function ended(time: number, length: number) {
    // A natural end advances from the last media sample. A direct seek to
    // duration resets the baseline via `seeking()` and is not completion.
    if (advancedSinceSeek && previous !== undefined && time >= previous && time - previous <= 3 && played >= 1 &&
      Number.isFinite(length) && length > 0 && time >= length - 1) {
      duration = length;
      position = Math.min(time, length);
    }
    return flush();
  }

  return { sample, flush, seeking, ended };
}
