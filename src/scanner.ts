import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright-core';
import { parseScanUrl, siteDomain } from './domains.ts';
import { Recorder } from './recorder.ts';
import type { Scan, ScanEvent, ScanStatus } from './types.ts';

export interface ScanOptions {
  /** How long to watch after the page loads. */
  watchMs?: number;
  loadTimeoutMs?: number;
  onEvent?: (event: ScanEvent) => void;
  /** Extra Chrome flags. The tests use this to keep every request on this machine. */
  chromeArgs?: string[];
}

const BLOCKED_STATUS = new Set([401, 403, 429, 503]);
const MIN_VISIBLE_TEXT = 40;

/**
 * Opens a page in a fresh, temporary Chrome profile and records who it contacts.
 * It only watches: it never clicks, types, submits or tries to get past a block.
 */
export async function scan(input: string, options: ScanOptions = {}): Promise<Scan> {
  const { watchMs = 6000, loadTimeoutMs = 25_000, onEvent, chromeArgs = [] } = options;
  const target = parseScanUrl(input);
  const startedAt = new Date();
  let site = siteDomain(target.hostname)!;
  let recorder = new Recorder(site);

  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: chromeArgs });
  try {
    const context = await browser.newContext({
      acceptDownloads: false,
      serviceWorkers: 'block',
      locale: 'en-IN',
      viewport: { width: 1280, height: 850 },
    });
    const page = await context.newPage();
    const start = performance.now();
    onEvent?.({ type: 'started', siteDomain: site });

    const record = (url: string, method: string, type: string) => {
      const contact = recorder.add({ url, method, type, atMs: Math.round(performance.now() - start) });
      if (contact) onEvent?.({ type: 'contact', contact: structuredClone(contact) });
    };
    context.on('request', (request) => {
      // If the address redirects to another domain, that domain is the site being scanned.
      if (request.isNavigationRequest() && request.frame() === page.mainFrame()) {
        const landed = siteDomain(new URL(request.url()).hostname);
        if (landed && landed !== site) {
          site = landed;
          recorder = new Recorder(site);
          onEvent?.({ type: 'started', siteDomain: site });
        }
      }
      record(request.url(), request.method(), request.resourceType());
    });
    page.on('websocket', (socket) => record(socket.url(), 'GET', 'websocket'));

    let status: ScanStatus = 'ok';
    let statusReason: string | null = null;
    let title: string | null = null;
    let finalUrl: string | null = null;

    try {
      const response = await page.goto(target.href, { waitUntil: 'domcontentloaded', timeout: loadTimeoutMs });
      await page.waitForTimeout(watchMs);
      const code = response?.status() ?? 0;
      const landed = new URL(page.url());
      finalUrl = landed.origin + landed.pathname;
      title = (await page.title()) || null;
      const text = await page.evaluate(() => document.body?.innerText.trim().length ?? 0);
      if (BLOCKED_STATUS.has(code)) {
        status = 'blocked';
        statusReason = `The site refused the automated browser (HTTP ${code}).`;
      } else if (code >= 400) {
        status = 'failed';
        statusReason = `The site answered with an error (HTTP ${code}).`;
      } else if (text < MIN_VISIBLE_TEXT) {
        status = 'blank';
        statusReason = 'The page showed almost no text, so this scan may be incomplete.';
      }
    } catch (error) {
      status = 'failed';
      statusReason = explain(error);
    }

    const result: Scan = {
      id: randomUUID(),
      requestedUrl: target.origin + target.pathname,
      finalUrl,
      siteDomain: site,
      title,
      startedAt: startedAt.toISOString(),
      watchedMs: Math.round(performance.now() - start),
      status,
      statusReason,
      firstPartyRequests: recorder.firstPartyRequests,
      contacts: structuredClone(recorder.contacts()),
    };
    onEvent?.({ type: 'finished', scan: result });
    return result;
  } finally {
    await browser.close();
  }
}

function explain(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  if (/Timeout/i.test(message)) return 'The page took too long to load.';
  if (/ERR_NAME_NOT_RESOLVED/.test(message)) return 'No website was found at that address.';
  const code = /net::(ERR_[A-Z\d_]+)/.exec(message)?.[1];
  return code ? `The page could not be opened (${code}).` : 'The page could not be opened.';
}
