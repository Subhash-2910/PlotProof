import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

const TEXT = '<p>Welcome to the pretend shop. This page exists only for the DataTrail tests.</p>';

/** Pages keyed by "host/path". Every host is made up and is served from this machine. */
const PAGES: Record<string, { status?: number; html?: string; js?: string; location?: string }> = {
  'shop.test/': {
    html: `<title>Pretend shop</title>${TEXT}
      <script src="http://cdn.shop.test/own.js"></script>
      <script src="http://ads.test/pixel.js?uid=secret-value"></script>
      <iframe src="http://widget.test/"></iframe>`,
  },
  'cdn.shop.test/own.js': { js: '' },
  'ads.test/pixel.js': { js: `setTimeout(() => fetch('http://stats.test/collect', { method: 'POST', mode: 'no-cors' }), 100)` },
  'stats.test/collect': { js: '' },
  'widget.test/': { html: '<img src="http://nested.test/p.gif">' },
  'nested.test/p.gif': { js: '' },
  'quiet.test/': { html: `<title>Quiet</title>${TEXT}` },
  'blocked.test/': { status: 403, html: 'Access denied' },
  'blank.test/': { html: '<title>Blank</title>' },
  'old.test/': { status: 302, location: 'http://shop.test/' },
};

export async function startFakeSite() {
  const server = createServer((req, res) => {
    const host = (req.headers.host ?? '').replace(/:\d+$/, '');
    const page = PAGES[host + new URL(req.url ?? '/', 'http://x').pathname];
    if (!page) return void res.writeHead(404).end();
    res.writeHead(page.status ?? 200, {
      'content-type': page.js === undefined ? 'text/html' : 'text/javascript',
      ...(page.location && { location: page.location }),
    });
    res.end(page.html ?? page.js ?? '');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    // Chrome sends every address, whatever its name, to this server. Nothing can reach the internet.
    chromeArgs: [`--host-resolver-rules=MAP * 127.0.0.1:${port}`, '--no-proxy-server'],
    close: () => {
      server.closeAllConnections();
      return new Promise((resolve) => server.close(resolve));
    },
  };
}
