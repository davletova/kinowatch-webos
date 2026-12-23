// Paste the entire file into the Chrome Web Inspector Console with film 1399 playing.
(async () => {
  const video = document.querySelector('.fullscreen-player video');
  if (!video?.currentSrc) throw new Error('Сначала запусти фильм в полноэкранном режиме.');
  const response = await fetch(video.currentSrc).catch(() => null);
  if (!response?.ok) throw new Error('Не удалось прочитать исходный плейлист.');
  const base = response.url || video.currentSrc;
  const lines = (await response.text()).split(/\r?\n/);
  const isAudio = line => /^#EXT-X-MEDIA:.*\bTYPE=AUDIO(?:,|$)/.test(line);
  const isZhivov = line => /\bNAME="05\.[^"]*Живов[^"]*"/.test(line);
  if (!lines.some(line => isAudio(line) && isZhivov(line))) {
    throw new Error('Дорожка Живова не найдена. Проверь фильм 1399 и вариант HLS4.');
  }
  const absolute = line => {
    if (line && !line.startsWith('#')) return new URL(line.trim(), base).href;
    return line.replace(/\bURI="([^"]+)"/g, (_, uri) => `URI="${new URL(uri, base).href}"`);
  };
  const control = lines.map(absolute).join('\n');
  const filtered = lines.filter(line => !isAudio(line) || isZhivov(line)).map(line => absolute(isAudio(line)
    ? `${line.replace(/,(?:DEFAULT|AUTOSELECT)=(?:YES|NO)/g, '')},DEFAULT=YES,AUTOSELECT=YES` : line)).join('\n');
  copy(JSON.stringify({ control, filtered }));
  console.info('Два плейлиста скопированы. Не вставляй их в чат; используй pbpaste в Терминале.');
})().catch(error => console.warn(error.message));
