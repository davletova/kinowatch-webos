// Local-only diagnostic: read playlists from stdin and keep them in memory.
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { isIPv4 } from 'node:net';

const [host, tv] = process.argv.slice(2);
const privateIp = address => isIPv4(address ?? '') && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(address);
if (!privateIp(host) || !privateIp(tv)) {
  console.error('Usage: pbpaste | node scripts/serve-hls-test.mjs <Mac LAN IP> <TV LAN IP>');
  process.exit(1);
}

let input = '';
process.stdin.setEncoding('utf8');
for await (const chunk of process.stdin) {
  input += chunk.toString();
  if (input.length > 1_000_000) { console.error('Playlist data is too large.'); process.exit(1); }
}
let control, filtered;
try { ({ control, filtered } = JSON.parse(input)); }
catch { console.error('Expected playlist JSON from the Inspector clipboard.'); process.exit(1); }
if (![control, filtered].every(text => typeof text === 'string' && text.startsWith('#EXTM3U'))) {
  console.error('Both HLS playlists are required.');
  process.exit(1);
}

const prefix = `/${randomUUID()}`;
const server = createServer((request, response) => {
  const playlist = request.url === `${prefix}/control.m3u8` ? control
    : request.url === `${prefix}/zhivov.m3u8` ? filtered : undefined;
  if (request.socket.remoteAddress !== tv || !playlist || !['GET', 'HEAD'].includes(request.method)) {
    response.writeHead(404).end();
    return;
  }
  console.log(`TV requested ${playlist === control ? 'control' : 'zhivov'} (${request.method})`);
  response.writeHead(200, {
    'Content-Type': 'application/vnd.apple.mpegurl',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
  }).end(request.method === 'HEAD' ? undefined : playlist);
});
server.on('error', () => { console.error('Cannot listen on the selected Mac IP.'); process.exit(1); });
server.listen(0, host, () => {
  const base = `http://${host}:${server.address().port}${prefix}`;
  console.log(`Control: ${base}/control.m3u8\nZhivov:  ${base}/zhivov.m3u8\nCtrl+C to stop; closes automatically after 10 minutes.`);
});
setTimeout(() => { server.closeAllConnections(); server.close(); }, 600_000).unref();
