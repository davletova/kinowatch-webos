import { expect, it } from 'vitest';
import { describeAudioTracks, selectAudioTrack, type NativeAudioTracks } from '../src/audioTracks';

function fixture(): NativeAudioTracks {
  return Object.assign(new EventTarget(), [
    { label: 'Original', language: 'eng', enabled: true },
    { label: '', language: 'rus', enabled: false },
    { label: '', language: '', enabled: false },
  ], { length: 3 });
}

it('uses native track names and gives unnamed tracks distinct fallback labels', () => {
  expect(describeAudioTracks(fixture())).toEqual([
    { label: 'Original', enabled: true },
    { label: 'rus · Дорожка 2', enabled: false },
    { label: 'Дорожка 3', enabled: false },
  ]);
  expect(describeAudioTracks()).toEqual([]);
});

it('enables one track without replacing the video source', () => {
  const list = fixture();
  expect(selectAudioTrack(list, 1)).toBe(true);
  expect(Array.from(list, track => track.enabled)).toEqual([false, true, false]);
});

it('keeps the active track when the requested index is invalid', () => {
  const list = fixture();
  expect(selectAudioTrack(list, 3)).toBe(false);
  expect(list[0].enabled).toBe(true);
});
