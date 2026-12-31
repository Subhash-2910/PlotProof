// How the page works inside the extension: scans, saves and compares without any server.
import { createAiReader } from './lib/ai.js';
import { checkPolicy } from './lib/check.js';
import { parseScanUrl } from './lib/domains.js';
import { policyTextProblem } from './lib/policy-page.js';
import { renderReport, reportName } from './lib/report.js';
import { summarize } from './lib/summary.js';
import { scanInWindow } from './scan-window.js';

const PREFIX = 'scan:';
const save = (scan) => chrome.storage.local.set({ [PREFIX + scan.id]: scan });

async function aiReader() {
  const { ai } = await chrome.storage.local.get('ai');
  return ai?.key ? createAiReader({ [ai.service]: ai.key }) : null;
}

/** An error with buttons that solve it. */
const problem = (message, actions) => Object.assign(new Error(message), { actions });

export async function start(url, onEvent, { ordinary = false } = {}) {
  parseScanUrl(url); // reports a bad address before any window opens
  const details = { label: 'Open extension details', run: () => chrome.tabs.create({ url: `chrome://extensions/?id=${chrome.runtime.id}` }) };
  // With "On click", Chrome would hide everything the opened window does, and every scan would time out.
  if (!(await chrome.permissions.contains({ origins: ['<all_urls>'] }))) {
    throw problem('Chrome is limiting which sites DataTrail can see. In the extension details, set "Site access" to "On all sites".', [
      details,
      { label: 'Try again', scan: [url, { ordinary }] },
    ]);
  }
  if (!ordinary) {
    if (!(await chrome.extension.isAllowedIncognitoAccess())) {
      throw problem('DataTrail needs a private window, so the site treats you as a new visitor. In the extension details, turn on "Allow in Incognito".', [
        details,
        { label: 'Try again', scan: [url] },
        { label: 'Use an ordinary window', scan: [url, { ordinary: true }] },
      ]);
    }
    const windows = await chrome.windows.getAll();
    if (windows.some((window) => window.incognito)) {
      throw problem('Close your other Incognito windows first. They share cookies with the private window DataTrail opens.', [
        { label: 'Try again', scan: [url] },
      ]);
    }
  }

  void (async () => {
    try {
      const scan = await scanInWindow(url, { ordinary, onEvent });
      scan.check = await checkPolicy(scan, await aiReader());
      await save(scan);
      onEvent({ type: 'finished', scan });
    } catch (error) {
      console.error('Scan failed:', error);
      onEvent({ type: 'error', message: 'The scan could not run. Please try again.' });
    }
  })();
  return () => {};
}

export async function list() {
  const all = await chrome.storage.local.get(null);
  return Object.entries(all)
    .filter(([key]) => key.startsWith(PREFIX))
    .map(([, scan]) => summarize(scan))
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
}

export async function get(id) {
  const scan = (await chrome.storage.local.get(PREFIX + id))[PREFIX + id];
  if (!scan) throw new Error('Scan not found.');
  return scan;
}

export async function setPolicy(id, input) {
  const text = input.trim();
  const wrong = text ? policyTextProblem(text) : 'Paste the text of the privacy policy.';
  if (wrong) throw new Error(wrong);
  const scan = await get(id);
  scan.policy = { source: 'pasted', url: scan.policy?.url ?? null, text, problem: null };
  scan.check = await checkPolicy(scan, await aiReader());
  await save(scan);
  return scan;
}

export function reportLink(scan) {
  return { href: URL.createObjectURL(new Blob([renderReport(scan)], { type: 'text/html' })), download: reportName(scan) };
}

/** The site passed on by the toolbar icon. Removed from the address, so reloading does not scan again. */
export function requestedSite() {
  const site = new URLSearchParams(location.search).get('site');
  if (site) history.replaceState(null, '', location.pathname);
  return site;
}

const inPanel = new URLSearchParams(location.search).has('panel');
document.body.classList.toggle('panel', inPanel);

const nav = document.createElement('nav');
const settings = Object.assign(document.createElement('a'), { href: 'settings.html', textContent: 'Settings' });
const full = Object.assign(document.createElement('button'), { id: 'open-full', type: 'button', textContent: 'Open full results', hidden: true });
if (inPanel) settings.target = '_blank';
nav.append(settings);
document.querySelector('#result').prepend(full);

/** Called when a result is shown, or with null when a scan starts. The panel offers the wide page for the rest. */
export function onShown(scan) {
  full.hidden = !inPanel || !scan;
  full.onclick = () => chrome.tabs.create({ url: `index.html#${scan.id}` });
}

document.querySelector('header').append(nav);
