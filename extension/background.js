// Opens DataTrail for the site in the current tab. The scan itself runs in the page that opens.
chrome.action.onClicked.addListener((tab) => {
  const page = new URL(chrome.runtime.getURL('index.html'));
  // Only the site's front page is opened. The full address could hold private details.
  if (/^https?:/.test(tab.url ?? '')) page.searchParams.set('site', new URL(tab.url).origin);
  chrome.tabs.create({ url: page.href });
});

// If the DataTrail tab is closed in the middle of a scan, close the window it opened too.
chrome.tabs.onRemoved.addListener(async (tabId) => {
  const { running } = await chrome.storage.session.get('running');
  if (running?.ownerTab !== tabId) return;
  await chrome.storage.session.remove('running');
  await chrome.windows.remove(running.windowId).catch(() => {});
});
