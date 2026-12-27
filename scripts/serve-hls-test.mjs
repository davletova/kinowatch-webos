// Local-only diagnostic: accept playlists from the TV and keep them in memory.
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { isIPv4 } from 'node:net';

const [host, tv] = process.argv.slice(2);
const privateIp = address => isIPv4(address ?? '') && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(address);
if (!privateIp(host) || !privateIp(tv)) {
  console.error('Usage: node scripts/serve-hls-test.mjs <Mac LAN IP> <TV LAN IP>');
  process.exit(1);
}

const prefix = `/${randomUUID()}`;
const routes = new Map([
  [`${prefix}/control.m3u8`, 'control'],
  [`${prefix}/zhivov.m3u8`, 'filtered'],
]);
const upload = `${prefix}/upload`;
let data;
const server = createServer(async (request, response) => {
  if (request.socket.remoteAddress !== tv) {
    response.writeHead(404).end();
    return;
  }
  response.setHeader('Access-Control-Allow-Origin', '*');
  response.setHeader('Cache-Control', 'no-store');
  const name = routes.get(request.url);
  if (request.method === 'OPTIONS' && (name || request.url === upload)) {
    response.writeHead(204, {
      'Access-Control-Allow-Methods': 'GET, HEAD, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Allow-Private-Network': 'true',
    }).end();
    return;
  }
  if (request.url === upload && request.method === 'POST') {
    let input = '';
    try {
      request.setEncoding('utf8');
      for await (const chunk of request) {
        input += chunk;
        if (input.length > 1_000_000) { response.writeHead(413).end(); return; }
      }
      const { control, filtered } = JSON.parse(input);
      if (![control, filtered].every(text => typeof text === 'string' && text.startsWith('#EXTM3U'))) {
        response.writeHead(400).end();
        return;
      }
      data = { control, filtered };
      console.log('TV uploaded both playlists.');
      response.writeHead(204).end();
    } catch { if (!response.destroyed) response.writeHead(400).end(); }
    return;
  }
  if (!name || !['GET', 'HEAD'].includes(request.method)) {
    response.writeHead(404).end();
    return;
  }
  if (!data) { response.writeHead(409).end(); return; }
  console.log(`TV requested ${name === 'control' ? 'control' : 'zhivov'} (${request.method})`);
  response.writeHead(200, { 'Content-Type': 'application/vnd.apple.mpegurl' })
    .end(request.method === 'HEAD' ? undefined : data[name]);
});
server.on('error', () => { console.error('Cannot listen on the selected Mac IP.'); process.exit(1); });
server.listen(0, host, () => {
  const base = `http://${host}:${server.address().port}${prefix}`;
  console.log(`Upload:  ${base}/upload\nControl: ${base}/control.m3u8\nZhivov:  ${base}/zhivov.m3u8\nCtrl+C to stop; closes automatically after 10 minutes.`);
});
setTimeout(() => { server.closeAllConnections(); server.close(); }, 600_000).unref();
