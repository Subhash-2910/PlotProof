const $ = (id) => document.getElementById(id);
const say = (text) => { $('status').textContent = text; };

async function refresh() {
  const allowed = await chrome.extension.isAllowedIncognitoAccess();
  $('incognito').textContent = allowed
    ? 'Ready. DataTrail can open private windows.'
    : 'Turn on "Allow in Incognito" in the extension details. Without it, a site may remember you, and DataTrail cannot judge promises about consent.';
  const { ai } = await chrome.storage.local.get('ai');
  if (ai) $('service').value = ai.service;
  $('key').placeholder = ai ? 'A key is saved' : 'No key saved';
  $('remove-key').disabled = !ai;
}

$('open-details').addEventListener('click', () => chrome.tabs.create({ url: `chrome://extensions/?id=${chrome.runtime.id}` }));

$('ai-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const key = $('key').value.trim();
  if (!key) return say('Paste a key first.');
  await chrome.storage.local.set({ ai: { service: $('service').value, key } });
  $('key').value = '';
  await refresh();
  say('Key saved. The next scan will use it.');
});

$('remove-key').addEventListener('click', async () => {
  await chrome.storage.local.remove('ai');
  await refresh();
  say('Key removed.');
});

$('delete-scans').addEventListener('click', async () => {
  if (!confirm('Delete all saved scans?')) return;
  const keys = Object.keys(await chrome.storage.local.get(null)).filter((key) => key.startsWith('scan:'));
  await chrome.storage.local.remove(keys);
  say(`Deleted ${keys.length} saved ${keys.length === 1 ? 'scan' : 'scans'}.`);
});

refresh();
