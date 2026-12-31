import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { fileURLToPath } from 'node:url';
import { createAiReader, type AiReader } from './ai.ts';
import { checkPolicy } from './check.ts';
import { InvalidUrlError, parseScanUrl } from './domains.ts';
import { policyTextProblem } from './policy-page.ts';
import { renderReport, reportName } from './report.ts';
import { scan as realScan, type ScanOptions } from './scanner.ts';
import { ScanStore } from './store.ts';
import type { Scan, ScanEvent } from './types.ts';

const MAX_RUNNING = 2;
const MAX_URL_BODY = 4096;
const MAX_POLICY_BODY = 1_000_000;
const KEEP_JOB_MS = 5 * 60_000;

const PAGES: Record<string, [file: string, type: string]> = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/index.html': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/backend.js': ['backend.js', 'text/javascript; charset=utf-8'],
  '/icon.svg': ['icon.svg', 'image/svg+xml'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
};

/** A scan in progress. Events are kept so that a page which connects late still sees all of them. */
interface Job {
  events: ScanEvent[];
  listeners: Set<ServerResponse>;
  done: boolean;
}

export interface AppOptions {
  store: ScanStore;
  scan?: (url: string, options: ScanOptions) => Promise<Scan>;
  /** Labels policy sentences. Without one, the basic word rules are used. */
  ai?: AiReader | null;
}

export function createApp({ store, scan = realScan, ai = null }: AppOptions): Server {
  const jobs = new Map<string, Job>();

  function start(url: string): string {
    const jobId = randomUUID();
    const job: Job = { events: [], listeners: new Set(), done: false };
    jobs.set(jobId, job);

    const emit = (event: ScanEvent) => {
      job.events.push(event);
      job.done ||= event.type === 'finished' || event.type === 'error';
      for (const listener of job.listeners) {
        sendEvent(listener, event);
        if (job.done) listener.end();
      }
    };

    void (async () => {
      try {
        // Save first: "finished" then always means the scan can be reopened.
        const result = await scan(url, { onEvent: (event) => event.type !== 'finished' && emit(event) });
        result.check = await checkPolicy(result, ai);
        await store.save(result);
        emit({ type: 'finished', scan: result });
      } catch (error) {
        console.error('Scan failed:', error);
        emit({ type: 'error', message: 'The scan could not run. Check that Google Chrome is installed.' });
      }
      setTimeout(() => jobs.delete(jobId), KEEP_JOB_MS).unref();
    })();
    return jobId;
  }

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    // Only answer pages opened from this machine, so other websites cannot start scans.
    const host = (req.headers.host ?? '').replace(/:\d+$/, '');
    if (host !== 'localhost' && host !== '127.0.0.1') return sendJson(res, 403, { error: 'Forbidden' });

    const path = new URL(req.url ?? '/', 'http://localhost').pathname;
    const page = PAGES[path];
    if (req.method === 'GET' && page) {
      const body = await readFile(new URL(`../public/${page[0]}`, import.meta.url));
      res.writeHead(200, {
        'content-type': page[1],
        'cache-control': 'no-cache',
        'content-security-policy': "default-src 'self'; base-uri 'none'; frame-ancestors 'none'",
        'x-content-type-options': 'nosniff',
      });
      res.end(body);
      return;
    }

    if (req.method === 'POST' && path === '/api/scans') {
      if (!req.headers['content-type']?.startsWith('application/json')) {
        return sendJson(res, 415, { error: 'Send JSON.' });
      }
      const url = await readField(req, 'url', MAX_URL_BODY);
      if (url === null) return sendJson(res, 400, { error: 'Enter a website address.' });
      const target = parseScanUrl(url);
      const running = [...jobs.values()].filter((job) => !job.done).length;
      if (running >= MAX_RUNNING) {
        return sendJson(res, 429, { error: 'Two scans are already running. Try again in a few seconds.' });
      }
      return sendJson(res, 202, { jobId: start(target.href) });
    }

    if (req.method === 'GET' && path === '/api/scans') return sendJson(res, 200, await store.list());

    const events = /^\/api\/jobs\/([\da-f-]+)\/events$/.exec(path);
    if (req.method === 'GET' && events) {
      const job = jobs.get(events[1]!);
      if (!job) return sendJson(res, 404, { error: 'That scan is no longer running.' });
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
      for (const event of job.events) sendEvent(res, event);
      if (job.done) {
        res.end();
      } else {
        job.listeners.add(res);
        res.on('close', () => job.listeners.delete(res));
      }
      return;
    }

    const pasted = /^\/api\/scans\/([\da-f-]+)\/policy$/.exec(path);
    if (req.method === 'POST' && pasted) {
      if (!req.headers['content-type']?.startsWith('application/json')) {
        return sendJson(res, 415, { error: 'Send JSON.' });
      }
      const found = await store.get(pasted[1]!);
      if (!found) return sendJson(res, 404, { error: 'Scan not found.' });
      if (found.status !== 'ok' && found.status !== 'blank') {
        return sendJson(res, 409, { error: 'The page could not be scanned, so there is nothing to compare.' });
      }
      const text = (await readField(req, 'text', MAX_POLICY_BODY))?.trim();
      const problem = text ? policyTextProblem(text) : 'Paste the text of the privacy policy (up to 1 MB).';
      if (problem) return sendJson(res, 400, { error: problem });
      found.policy = { source: 'pasted', url: found.policy?.url ?? null, text: text!, problem: null };
      found.check = await checkPolicy(found, ai);
      await store.save(found);
      return sendJson(res, 200, found);
    }

    const report = /^\/api\/scans\/([\da-f-]+)\/report$/.exec(path);
    if (req.method === 'GET' && report) {
      const found = await store.get(report[1]!);
      if (!found) return sendJson(res, 404, { error: 'Scan not found.' });
      res.writeHead(200, {
        'content-type': 'text/html; charset=utf-8',
        'content-disposition': `attachment; filename="${reportName(found)}"`,
        'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'",
        'cache-control': 'no-store',
      });
      res.end(renderReport(found));
      return;
    }

    const saved = /^\/api\/scans\/([\da-f-]+)$/.exec(path);
    if (req.method === 'GET' && saved) {
      const found = await store.get(saved[1]!);
      return found ? sendJson(res, 200, found) : sendJson(res, 404, { error: 'Scan not found.' });
    }
    sendJson(res, 404, { error: 'Not found.' });
  }

  return createServer((req, res) => {
    handle(req, res).catch((error: unknown) => {
      if (error instanceof InvalidUrlError) return sendJson(res, 400, { error: error.message });
      console.error(error);
      if (res.headersSent) res.end();
      else sendJson(res, 500, { error: 'Something went wrong.' });
    });
  });
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

function sendEvent(res: ServerResponse, event: ScanEvent): void {
  res.write(`data: ${JSON.stringify(event)}\n\n`);
}

/** Reads one text field from a small JSON body. Null when it is missing or the body is too big. */
async function readField(req: IncomingMessage, field: string, maxBody: number): Promise<string | null> {
  let text = '';
  for await (const chunk of req.setEncoding('utf8')) {
    text += chunk;
    if (text.length > maxBody) return null;
  }
  try {
    const body: unknown = JSON.parse(text);
    const value = body && typeof body === 'object' ? (body as Record<string, unknown>)[field] : null;
    return typeof value === 'string' ? value : null;
  } catch {
    return null;
  }
}

if (import.meta.main ?? process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT ?? 4300);
  const store = new ScanStore(fileURLToPath(new URL('../data/scans', import.meta.url)));
  const ai = createAiReader(process.env);
  createApp({ store, ai }).listen(port, '127.0.0.1', () => {
    console.log(`DataTrail is running at http://localhost:${port}`);
    console.log(`Policy reader: ${ai?.name ?? 'basic word rules (add an AI key to .env for better reading)'}`);
  });
}
