export type NativeAudioTrack = { label: string; language: string; enabled: boolean };
export type NativeAudioTracks = EventTarget & ArrayLike<NativeAudioTrack>;

export function nativeAudioTracks(video: HTMLVideoElement): NativeAudioTracks | undefined {
  return (video as HTMLVideoElement & { audioTracks?: NativeAudioTracks }).audioTracks;
}

export function describeAudioTracks(list?: NativeAudioTracks) {
  return Array.from(list ?? [], (track, index) => {
    const label = track.label?.trim();
    const language = track.language?.trim();
    return { label: label || (language ? `${language} · Дорожка ${index + 1}` : `Дорожка ${index + 1}`), enabled: track.enabled };
  });
}

export function selectAudioTrack(list: NativeAudioTracks | undefined, index: number) {
  const target = list?.[index];
  if (!list || !target) return false;
  target.enabled = true;
  if (!target.enabled) return false;
  for (let i = 0; i < list.length; i++) {
    if (i !== index && list[i].enabled) list[i].enabled = false;
  }
  return target.enabled;
}
