import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium, type BrowserContext, type Page } from 'playwright-core';
import { startPretendWeb } from '../demo/pretend-web.ts';
import { buildFiles } from '../scripts/build-extension.ts';

const FOLDER = fileURLToPath(new URL('../extension', import.meta.url));
declare const chrome: any; // only used inside the browser

test('the generated extension files are up to date', async () => {
  for (const [path, content] of await buildFiles()) {
    assert.equal(await readFile(join(FOLDER, path), 'utf8'), content, `${path}: run "npm run build:extension"`);
  }
});

/** Chrome with the extension loaded. Every address leads to the pretend web on this machine. */
async function openChrome(web: { chromeArgs: string[] }, allowPrivate: boolean) {
  const profile = await mkdtemp(join(tmpdir(), 'datatrail-chrome-'));
  const context = await chromium.launchPersistentContext(profile, {
    channel: 'chrome',
    headless: true,
    ignoreDefaultArgs: ['--disable-extensions'],
    args: [...web.chromeArgs, '--enable-unsafe-extension-debugging', '--disable-features=HttpsUpgrades,HttpsFirstBalancedMode,HttpsFirstBalancedModeAutoEnable,HttpsFirstModeIncognito'],
  });
  const session = await context.browser()!.newBrowserCDPSession();
  const { id } = await session.send('Extensions.loadUnpacked' as never, { path: FOLDER, enableInIncognito: allowPrivate } as never) as { id: string };
  return {
    context,
    base: `chrome-extension://${id}`,
    close: async () => {
      await context.close();
      await rm(profile, { recursive: true, force: true });
    },
  };
}

async function newPage(context: BrowserContext, url: string): Promise<{ page: Page; errors: string[] }> {
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  await page.goto(url);
  return { page, errors };
}

async function finished(page: Page) {
  await page.waitForFunction(() => location.hash.length > 30, undefined, { timeout: 30_000 });
  return page.evaluate(async () => {
    const key = `scan:${location.hash.slice(1)}`;
    return (await chrome.storage.local.get(key))[key];
  });
}
const type = async (page: Page, url: string) => {
  await page.evaluate(() => history.replaceState(null, '', location.pathname));
  await page.fill('#url', url);
  await page.click('#scan-button');
};
const privateWindows = (page: Page) =>
  page.evaluate(async () => (await chrome.windows.getAll()).filter((window: any) => window.incognito).length);

describe('extension in Chrome', { concurrency: 2, timeout: 90_000 }, () => {
  let web: Awaited<ReturnType<typeof startPretendWeb>>;
  before(async () => { web = await startPretendWeb(); });
  after(() => web.close());

  test('scans in a private window and compares with the policy', async () => {
    const chromeRun = await openChrome(web, true);
    try {
      const { page, errors } = await newPage(chromeRun.context, `${chromeRun.base}/index.html?site=${encodeURIComponent('http://greenleaf.test')}`);
      const scan = await finished(page);
      assert.equal(scan.status, 'ok', scan.statusReason);
      assert.equal(scan.freshVisit, true);
      assert.deepEqual(scan.contacts.map((c: any) => c.domain).sort(), ['criteo.net', 'jsdelivr.net', 'linkedin.com', 'mixpanel.com', 'moengage.com']);
      assert.deepEqual(scan.check.findings.map((f: any) => f.status), ['possible-mismatch', 'possible-mismatch', 'not-mentioned', 'cannot-check']);
      assert.match((await page.textContent('#headline'))!, /may not match its privacy policy/);
      assert.equal(await page.locator('.finding').count(), 4);
      assert.equal(await privateWindows(page), 0, 'the private window is closed');
      assert.doesNotMatch(page.url(), /site=/);

      const [download] = await Promise.all([page.waitForEvent('download'), page.click('#report')]);
      assert.match(download.suggestedFilename(), /^datatrail-greenleaf\.test-.*\.html$/);

      await type(page, 'http://blocked.test');
      const blocked = await finished(page);
      assert.equal(blocked.status, 'blocked', blocked.statusReason);
      assert.match((await page.textContent('#headline'))!, /Could not scan/);

      await type(page, 'http://nolink.test');
      assert.equal((await finished(page)).policy.url, 'http://nolink.test/privacy');

      await type(page, 'localhost');
      await page.waitForSelector('#message:not([hidden])');
      assert.match((await page.textContent('#message'))!, /public website/);
      assert.deepEqual(errors.filter((error) => !/blocked/.test(error)), []);
    } finally {
      await chromeRun.close();
    }
  });

  test('the side panel shows a short result and opens the full one', async () => {
    const chromeRun = await openChrome(web, true);
    try {
      const { page, errors } = await newPage(chromeRun.context, `${chromeRun.base}/index.html?panel=1&site=${encodeURIComponent('http://greenleaf.test')}`);
      await page.setViewportSize({ width: 360, height: 800 });
      const scan = await finished(page);
      assert.equal(await page.isVisible('#saved'), false);
      assert.equal(await page.locator('.finding').count(), 4);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'nothing is cut off');
      const [full] = await Promise.all([chromeRun.context.waitForEvent('page'), page.click('#open-full')]);
      await full.waitForSelector('.finding');
      assert.ok(full.url().endsWith(`/index.html#${scan.id}`));
      assert.equal(await full.isVisible('#saved'), true);
      assert.equal(await full.isVisible('#open-full'), false);
      assert.deepEqual(errors, []);
    } finally {
      await chromeRun.close();
    }
  });

  test('asks again when a site does not answer, and uses a page that never finishes', async () => {
    const chromeRun = await openChrome(web, true);
    try {
      const { page } = await newPage(chromeRun.context, `${chromeRun.base}/settings.html`);
      const run = (url: string, loadTimeoutMs: number) => page.evaluate(async ([url, loadTimeoutMs]) => {
        const path = '/scan-window.js';
        const { scanInWindow } = await import(path);
        return scanInWindow(url, { watchMs: 300, loadTimeoutMs, onEvent() {} });
      }, [url, loadTimeoutMs] as const);
      const stalled = await run('http://stalled.test', 15_000);
      assert.equal(stalled.status, 'ok', stalled.statusReason);
      const endless = await run('http://endless.test', 2000);
      assert.equal(endless.status, 'ok', endless.statusReason);
      assert.match(endless.statusReason, /never finished loading/);
      assert.deepEqual(endless.contacts.map((c: any) => c.domain), ['criteo.net']);
    } finally {
      await chromeRun.close();
    }
  });

  test('every private scan is a first visit, and an ordinary one says it is not', async () => {
    const chromeRun = await openChrome(web, true);
    try {
      const { page } = await newPage(chromeRun.context, `${chromeRun.base}/index.html`);
      for (let visit = 0; visit < 2; visit++) {
        await type(page, 'http://memory.test');
        assert.deepEqual((await finished(page)).contacts, []);
      }
      const ordinary = () => page.evaluate(async () => {
        const path = '/scan-window.js';
        const { scanInWindow } = await import(path);
        return scanInWindow('http://memory.test', { ordinary: true, watchMs: 500, onEvent() {} });
      });
      assert.deepEqual((await ordinary()).contacts, []);
      const second = await ordinary();
      assert.deepEqual(second.contacts.map((c: any) => c.domain), ['criteo.net']);
      assert.equal(second.freshVisit, false);

      // Another private window would share its cookies, so the scan must refuse to start.
      await page.evaluate(() => chrome.windows.create({ incognito: true, url: 'about:blank' }));
      await type(page, 'http://memory.test');
      await page.waitForSelector('#message:not([hidden])');
      assert.match((await page.textContent('#message'))!, /Close your other Incognito windows/);
    } finally {
      await chromeRun.close();
    }
  });

  test('closing the private window or the DataTrail tab ends the scan cleanly', async () => {
    const chromeRun = await openChrome(web, true);
    try {
      const { page } = await newPage(chromeRun.context, `${chromeRun.base}/index.html`);
      const opened = () => page.waitForFunction(async () => (await chrome.windows.getAll()).some((w: any) => w.incognito), undefined, { polling: 100 });
      await type(page, 'http://greenleaf.test');
      await opened();
      await page.waitForSelector('#contacts li');
      await page.evaluate(async () => {
        for (const window of await chrome.windows.getAll()) if (window.incognito) await chrome.windows.remove(window.id);
      });
      const scan = await finished(page);
      assert.equal(scan.status, 'failed');
      assert.match(scan.statusReason, /closed before the scan finished/);

      const { page: watcher } = await newPage(chromeRun.context, `${chromeRun.base}/settings.html`);
      await type(page, 'http://greenleaf.test');
      await page.waitForSelector('#contacts li');
      await page.close();
      await watcher.waitForFunction(async () => !(await chrome.windows.getAll()).some((w: any) => w.incognito), undefined, { polling: 100, timeout: 5000 });
    } finally {
      await chromeRun.close();
    }
  });

  test('explains when Chrome limits site access', async () => {
    const chromeRun = await openChrome(web, true);
    try {
      const { page: settings } = await newPage(chromeRun.context, 'chrome://extensions');
      await settings.evaluate((extensionId) =>
        chrome.developerPrivate.updateExtensionConfiguration({ extensionId, hostAccess: 'ON_CLICK' }), new URL(chromeRun.base).host);
      const { page } = await newPage(chromeRun.context, `${chromeRun.base}/index.html`);
      await type(page, 'http://greenleaf.test');
      await page.waitForSelector('#message button', { timeout: 5000 });
      assert.match((await page.textContent('#message'))!, /On all sites/);
      assert.equal(await privateWindows(page), 0);
    } finally {
      await chromeRun.close();
    }
  });

  test('explains the Incognito setting, and saves and removes an AI key', async () => {
    const chromeRun = await openChrome(web, false);
    try {
      const { page } = await newPage(chromeRun.context, `${chromeRun.base}/index.html`);
      await type(page, 'http://greenleaf.test');
      await page.waitForSelector('#message button');
      assert.match((await page.textContent('#message'))!, /Allow in Incognito/);
      await page.click('text=Use an ordinary window');
      const scan = await finished(page);
      assert.equal(scan.freshVisit, false);
      assert.equal(scan.check.findings.find((f: any) => /consent/.test(f.title)).status, 'cannot-check');
      assert.match((await page.textContent('#caveat'))!, /not a private visit/);

      await page.goto(`${chromeRun.base}/settings.html`);
      const key = () => page.evaluate(async () => (await chrome.storage.local.get('ai')).ai);
      await page.fill('#key', 'test-key');
      await page.click('text=Save key');
      await page.waitForFunction(() => /saved/.test(document.querySelector('#status')!.textContent!));
      assert.deepEqual(await key(), { service: 'ANTHROPIC_API_KEY', key: 'test-key' });
      await page.click('text=Remove key');
      await page.waitForFunction(() => /removed/.test(document.querySelector('#status')!.textContent!));
      assert.equal(await key(), undefined);
    } finally {
      await chromeRun.close();
    }
  });
});
