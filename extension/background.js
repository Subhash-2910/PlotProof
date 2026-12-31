// The icon opens DataTrail in a side panel next to the site. The scan itself runs in the page that opens.
chrome.action.onClicked.addListener((tab) => {
  if (!/^https?:/.test(tab.url ?? '')) {
    chrome.tabs.create({ url: 'index.html' }); // nothing to check here, such as on Chrome's own pages
    return;
  }
  // Only the site's front page is opened. The full address could hold private details.
  // The time makes every click a new scan, also when the panel is already open.
  const query = new URLSearchParams({ panel: '1', site: new URL(tab.url).origin, t: String(Date.now()) });
  // Chrome opens a panel only directly after a click, so do not wait for the first call to finish.
  chrome.sidePanel.setOptions({ tabId: tab.id, path: `index.html?${query}`, enabled: true });
  chrome.sidePanel.open({ tabId: tab.id });
});

// If DataTrail is closed in the middle of a scan, close the private window it opened too.
chrome.runtime.onConnect.addListener((port) => {
  let windowId;
  port.onMessage.addListener((message) => { windowId = message.windowId; });
  port.onDisconnect.addListener(() => {
    if (windowId !== undefined) chrome.windows.remove(windowId).catch(() => {});
  });
});
