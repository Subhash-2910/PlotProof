import { fileURLToPath } from 'node:url';
import { scan } from '../src/scanner.ts';
import { createApp } from '../src/server.ts';
import { ScanStore } from '../src/store.ts';
import { startPretendWeb } from './pretend-web.ts';

// Runs the real scanner and the real comparison on a pretend web. Nothing leaves this computer.
const web = await startPretendWeb();
const port = Number(process.env.PORT ?? 4300);
const store = new ScanStore(fileURLToPath(new URL('../data/demo-scans', import.meta.url)));
createApp({
  store,
  scan: (url, options) => scan(url.replace(/^https:/, 'http:'), { ...options, watchMs: 2500, chromeArgs: web.chromeArgs }),
}).listen(port, '127.0.0.1', () => {
  console.log(`DataTrail demo is running at http://localhost:${port}`);
  console.log('These websites are made up. Try: greenleaf.test, honestbooks.test, quiet.test, blocked.test');
});
