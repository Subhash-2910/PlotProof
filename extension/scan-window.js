import { parseScanUrl, siteDomain } from './lib/domains.js';
import { explainLoadError, judgePage } from './lib/outcome.js';
import { choosePolicyLink, commonPolicyAddresses, extractText, isClearlyPolicy, policyTextProblem } from './lib/policy-page.js';
import { Recorder } from './lib/recorder.js';

const NO_ANSWER_MS = 8000;
const URLS = ['<all_urls>', 'ws://*/*', 'wss://*/*'];
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Opens a site in a private window and records who it contacts. It watches only the one tab it opened.
 * With { ordinary: true } it uses an ordinary window, where the site may remember the person.
 */
export async function scanInWindow(input, { ordinary = false, watchMs = 6000, loadTimeoutMs = 25_000, onEvent }) {
  const target = parseScanUrl(input);
  const startedAt = new Date();
  let site = siteDomain(target.hostname);
  let recorder = new Recorder(site);

  await closeLeftover();
  const blank = watchBlankPages();
  const opened = await chrome.windows.create({ url: 'about:blank', incognito: !ordinary, focused: false, width: 1100, height: 800 });
  const tabId = opened.tabs[0].id;
  await chrome.storage.session.set({ running: { windowId: opened.id } });
  const release = holdWindow(opened.id);

  const start = performance.now();
  let watching = true;
  let lastRequestAt = start;
  let httpStatus = 0;
  let closed = false;

  const onRequest = (request) => {
    lastRequestAt = performance.now();
    if (!watching) return;
    if (request.type === 'main_frame') {
      // If the address redirects to another domain, that domain is the site being scanned.
      const landed = siteDomain(new URL(request.url).hostname);
      if (landed && landed !== site) {
        site = landed;
        recorder = new Recorder(site);
        onEvent({ type: 'started', siteDomain: site });
      }
    }
    const contact = recorder.add({ url: request.url, method: request.method, type: request.type, atMs: Math.round(performance.now() - start) });
    if (contact) onEvent({ type: 'contact', contact: structuredClone(contact) });
  };
  const onCompleted = (request) => {
    if (request.type === 'main_frame') httpStatus = request.statusCode;
  };
  const onRemoved = (id) => { if (id === tabId) closed = true; };
  chrome.webRequest.onBeforeRequest.addListener(onRequest, { urls: URLS, tabId });
  chrome.webRequest.onCompleted.addListener(onCompleted, { urls: URLS, tabId });
  chrome.tabs.onRemoved.addListener(onRemoved);

  /** Runs a function inside the page and returns its result. */
  const inPage = async (func) => {
    const frozen = wait(15_000).then(() => { throw new Error('Timeout'); }); // a page can be too busy to answer
    return (await Promise.race([chrome.scripting.executeScript({ target: { tabId }, func, injectImmediately: true }), frozen]))[0].result;
  };
  const open = async (url) => {
    const loaded = pageReady(tabId, url, loadTimeoutMs);
    httpStatus = 0;
    await chrome.tabs.update(tabId, { url });
    return loaded;
  };

  const readPolicy = async (link) => {
    const missing = (url, problem) => ({ source: 'found', url, text: null, problem });
    if (!link) return missing(null, 'We found no link to a privacy policy on this page.');
    let url;
    try {
      url = parseScanUrl(link);
    } catch {
      return missing(null, 'The privacy policy link does not lead to a public web page.');
    }
    const shown = url.origin + url.pathname;
    try {
      await open(url.href);
      if (httpStatus >= 400) return missing(shown, `The privacy policy could not be opened (HTTP ${httpStatus}).`);
      // Some sites fill the page in with JavaScript. Wait until it goes quiet, but not for long.
      const giveUpAt = performance.now() + 6000;
      do await wait(200); while (performance.now() - lastRequestAt < 700 && performance.now() < giveUpAt);
      const text = await inPage(extractText);
      const problem = policyTextProblem(text);
      return problem ? missing(shown, problem) : { source: 'found', url: shown, text, problem: null };
    } catch {
      return missing(shown, 'The privacy policy could not be opened.');
    }
  };

  let status = 'ok';
  let statusReason = null;
  let title = null;
  let finalUrl = null;
  let policy = null;
  let watchedMs = 0;
  try {
    onEvent({ type: 'started', siteDomain: site });
    await blank.ready(tabId);
    const complete = await open(target.href);
    await keepVisible(opened.id, inPage);
    await inPage(noticeTouch);
    await wait(watchMs);
    watching = false; // the policy page must not add to what this page did
    watchedMs = Math.round(performance.now() - start);

    const page = await inPage(readPage);
    finalUrl = page.url;
    title = page.title;
    ({ status, statusReason } = judgePage(httpStatus, page.textLength));
    if (!complete && status === 'ok') {
      statusReason = 'The page never finished loading, so this scan may be incomplete.';
    }
    if (page.touched && status === 'ok') {
      statusReason = 'Someone clicked or typed in the window during this scan, so "before any click" may not hold. Scan again to be sure.';
    }
    if (status === 'ok' || status === 'blank') {
      const link = choosePolicyLink(page.links);
      if (link) onEvent({ type: 'reading-policy' });
      policy = await readPolicy(link);
      for (const address of link ? [] : commonPolicyAddresses(finalUrl)) {
        const guess = await readPolicy(address);
        if (!guess.text || !isClearlyPolicy(guess.text)) continue;
        policy = guess;
        break;
      }
    }
  } catch (error) {
    // The page can disappear a moment before Chrome tells us that its window closed.
    closed ||= await chrome.tabs.get(tabId).then(() => false, () => true);
    status = 'failed';
    statusReason = closed ? 'The window was closed before the scan finished.' : explainLoadError(String(error?.message ?? error));
  } finally {
    watching = false;
    chrome.webRequest.onBeforeRequest.removeListener(onRequest);
    chrome.webRequest.onCompleted.removeListener(onCompleted);
    chrome.tabs.onRemoved.removeListener(onRemoved);
    await closeLeftover();
    release();
  }

  return {
    id: crypto.randomUUID(),
    requestedUrl: target.origin + target.pathname,
    finalUrl,
    siteDomain: site,
    title,
    startedAt: startedAt.toISOString(),
    watchedMs: watchedMs || Math.round(performance.now() - start),
    freshVisit: !ordinary,
    status,
    statusReason,
    firstPartyRequests: recorder.firstPartyRequests,
    contacts: structuredClone(recorder.contacts()),
    policy,
    check: null,
  };
}

/** Lets the background script close the window if this page disappears. Repeating the message keeps that script awake. */
function holdWindow(windowId) {
  const port = chrome.runtime.connect();
  port.postMessage({ windowId });
  const timer = setInterval(() => port.postMessage({ windowId }), 20_000);
  return () => {
    clearInterval(timer);
    port.disconnect();
  };
}

/** Closes the window of the last scan, if it is still open. */
async function closeLeftover() {
  const { running } = await chrome.storage.session.get('running');
  if (!running) return;
  await chrome.storage.session.remove('running');
  await chrome.windows.remove(running.windowId).catch(() => {});
}

/** Tells when the empty page of a new window is done. If it finishes after our own page starts, Chrome cancels ours. */
function watchBlankPages() {
  const done = new Set();
  const onReady = ({ tabId, url }) => { if (url === 'about:blank') done.add(tabId); };
  chrome.webNavigation.onDOMContentLoaded.addListener(onReady);
  return {
    ready: async (tabId) => {
      for (let tries = 0; tries < 60 && !done.has(tabId); tries++) await wait(50);
      chrome.webNavigation.onDOMContentLoaded.removeListener(onReady);
    },
  };
}

/**
 * Resolves with true when the tab's page has loaded its HTML, or with false when it opened but never finished.
 * Rejects when the page cannot be opened. If the site does not answer at all, it is asked once more.
 */
function pageReady(tabId, address, timeoutMs) {
  return new Promise((resolve, reject) => {
    const mine = (details) => details.tabId === tabId && details.frameId === 0 && details.url !== 'about:blank';
    let errorTimer;
    let opened = false;
    let askedAgain = false;
    const finish = (settle, value) => {
      clearTimeout(timer);
      clearTimeout(noAnswer);
      clearTimeout(errorTimer);
      chrome.webNavigation.onCommitted.removeListener(onOpened);
      chrome.webNavigation.onDOMContentLoaded.removeListener(onReady);
      chrome.webNavigation.onErrorOccurred.removeListener(onError);
      chrome.webNavigation.onBeforeNavigate.removeListener(onRetry);
      chrome.tabs.onRemoved.removeListener(onRemoved);
      settle(value);
    };
    const onReady = (details) => mine(details) && finish(resolve, true);
    const onOpened = (details) => { if (mine(details)) opened = true; };
    // Chrome may try https first and then http, so give it a moment before calling it a failure.
    const onError = (details) => {
      if (!mine(details)) return;
      if (askedAgain && details.error === 'net::ERR_ABORTED') return; // the first attempt, which we replaced
      clearTimeout(errorTimer);
      errorTimer = setTimeout(() => finish(reject, new Error(details.error)), 1500);
    };
    const onRetry = (details) => mine(details) && clearTimeout(errorTimer);
    const onRemoved = (id) => id === tabId && finish(reject, new Error('closed'));
    const timer = setTimeout(() => (opened ? finish(resolve, false) : finish(reject, new Error('Timeout'))), timeoutMs);
    const noAnswer = setTimeout(() => {
      if (opened) return;
      askedAgain = true;
      chrome.tabs.update(tabId, { url: address }).catch(() => {});
    }, NO_ANSWER_MS);
    chrome.webNavigation.onCommitted.addListener(onOpened);
    chrome.webNavigation.onDOMContentLoaded.addListener(onReady);
    chrome.webNavigation.onErrorOccurred.addListener(onError);
    chrome.webNavigation.onBeforeNavigate.addListener(onRetry);
    chrome.tabs.onRemoved.addListener(onRemoved);
  });
}

/** Some sites hold back trackers while a page is hidden. If the window is fully covered, bring it forward. */
async function keepVisible(windowId, inPage) {
  if ((await inPage(() => document.visibilityState)) === 'hidden') await chrome.windows.update(windowId, { focused: true });
}

// The functions below run inside the scanned page, so they cannot use anything else from this file.

function noticeTouch() {
  for (const type of ['pointerdown', 'keydown']) {
    addEventListener(type, (event) => { if (event.isTrusted) globalThis.dataTrailTouched = true; }, true);
  }
}

function readPage() {
  return {
    url: location.origin + location.pathname,
    title: document.title || null,
    textLength: document.body?.innerText.trim().length ?? 0,
    touched: Boolean(globalThis.dataTrailTouched),
    links: [...document.querySelectorAll('a[href]')].map((a) => ({ href: a.href, text: a.textContent ?? '' })),
  };
}
