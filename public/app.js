const $ = (id) => document.getElementById(id);
const SVG = 'http://www.w3.org/2000/svg';

const CATEGORIES = {
  advertising: 'Advertising',
  analytics: 'Analytics',
  engagement: 'Marketing messages',
  'tag-manager': 'Tag manager',
  infrastructure: 'Infrastructure',
  unknown: 'Not in our list',
};
const TRACKING = new Set(['advertising', 'analytics', 'engagement', 'tag-manager']);

// Slots on the map, filled in order. The outer rings have labels; the middle one holds the overflow.
const RINGS = [
  { count: 8, rx: 225, ry: 145, label: true },
  { count: 14, rx: 400, ry: 255, label: true },
  { count: 20, rx: 312, ry: 200, label: false },
];
const SLOTS = RINGS.flatMap(({ count, rx, ry, label }, ring) =>
  Array.from({ length: count }, (_, i) => {
    const step = count === 14 ? 5 : count === 20 ? 7 : 3; // spreads early arrivals around the ring
    const angle = (((i * step) % count) / count) * 2 * Math.PI + ring * 0.22 - Math.PI / 2;
    return { x: 500 + rx * Math.cos(angle), y: 310 + ry * Math.sin(angle), label };
  }),
);

/** What is on screen. `contacts` maps domain to contact, in order of arrival. */
let view = { site: '', status: null, statusReason: null, scanning: false, contacts: new Map(), selected: null };
let stream = null;

function make(tag, props = {}, ...children) {
  const element = Object.assign(document.createElement(tag), props);
  element.append(...children);
  return element;
}

function draw(tag, attributes = {}, text) {
  const element = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  if (text !== undefined) element.textContent = text;
  return element;
}

const shorten = (text, max) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);
const seconds = (ms) => `${(ms / 1000).toFixed(2)} s`;
const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

function resetMap() {
  const site = draw('g', { class: 'site' });
  site.append(
    draw('circle', { cx: 500, cy: 310, r: 74 }),
    draw('text', { x: 500, y: 315 }, shorten(view.site.replace(/\.[^.]+$/, ''), 15)),
  );
  // Lines sit under everything, so they never cross a dot or a label.
  $('map').replaceChildren(draw('g', { id: 'lines' }), draw('g', { id: 'nodes' }), site);
  $('contacts').replaceChildren();
}

function addContact(contact, isNew) {
  const index = view.contacts.size;
  const known = view.contacts.has(contact.domain);
  view.contacts.set(contact.domain, contact);
  if (known) {
    for (const element of document.querySelectorAll(`[data-domain="${CSS.escape(contact.domain)}"]`)) {
      element.classList.remove(...Object.keys(CATEGORIES));
      element.classList.add(contact.category);
      const detail = element.querySelector('small');
      if (detail) detail.textContent = describe(contact);
    }
    return;
  }

  const slot = SLOTS[index];
  if (slot) {
    const node = draw('g', { class: `node ${contact.category}${isNew ? ' is-new' : ''}`, 'data-domain': contact.domain });
    const line = draw('line', { x1: 500, y1: 310, x2: slot.x, y2: slot.y, 'data-domain': contact.domain });
    if (isNew) line.classList.add('is-new');
    $('lines').append(line);
    node.append(
      draw('circle', { cx: slot.x, cy: slot.y, r: slot.label ? 15 : 9 }),
      draw('title', {}, contact.domain),
    );
    if (slot.label) node.append(draw('text', { x: slot.x, y: slot.y + 33 }, shorten(contact.domain, 19)));
    node.addEventListener('click', () => select(contact.domain, true));
    $('nodes').append(node);
  }

  const button = make('button', { type: 'button', className: contact.category },
    make('span', { className: 'dot' }),
    make('strong', { textContent: contact.domain }),
    make('time', { textContent: seconds(contact.firstAtMs) }),
    make('small', { textContent: describe(contact) }),
  );
  button.dataset.domain = contact.domain;
  button.setAttribute('aria-pressed', 'false');
  button.addEventListener('click', () => select(contact.domain, true));
  $('contacts').append(make('li', {}, button));
}

function describe({ company, category }) {
  return company ? `${company}, ${CATEGORIES[category].toLowerCase()}` : CATEGORIES[category];
}

function renderHeadline() {
  const contacts = [...view.contacts.values()];
  const tracking = contacts.filter((contact) => TRACKING.has(contact.category)).length;
  const { site, scanning, status, statusReason } = view;

  if (scanning) {
    $('headline').textContent = `Watching ${site}`;
    $('subline').textContent = `${plural(contacts.length, 'outside domain')} contacted so far. Nothing has been clicked.`;
  } else if (status !== 'ok' && !contacts.length) {
    $('headline').textContent = `Could not scan ${site}`;
    $('subline').textContent = 'This is not a clean result. DataTrail could not see the page properly.';
  } else {
    $('headline').textContent = `${site} contacted ${plural(contacts.length, 'outside domain')} before any click`;
    if (!contacts.length) $('subline').textContent = 'Everything the page loaded came from the site itself.';
    else if (!tracking) $('subline').textContent = 'None of them is on our list of ad, analytics and marketing domains.';
    else $('subline').textContent = `${tracking} of them ${tracking === 1 ? 'is' : 'are'} mostly used for ads, analytics or marketing.`;
  }
  $('caveat').hidden = scanning || !statusReason;
  $('caveat').textContent = statusReason ?? '';
}

function select(domain, moveFocus) {
  view.selected = domain;
  for (const element of document.querySelectorAll('[data-domain]')) {
    const chosen = element.dataset.domain === domain;
    if (element.tagName === 'BUTTON') element.setAttribute('aria-pressed', String(chosen));
    else element.classList.toggle('is-selected', chosen);
  }
  const contact = view.contacts.get(domain);
  $('proof').hidden = !contact;
  if (!contact) return;

  $('proof-title').textContent = `Proof for ${contact.domain}`;
  $('proof-summary').textContent = view.scanning
    ? 'First request seen. The rest will appear when the scan ends.'
    : `${describe(contact)}. ${plural(contact.requestCount, 'request')} in total, showing the first ${contact.evidence.length}.`;
  $('proof-rows').replaceChildren(...contact.evidence.map((item) => make('tr', {},
    make('td', {}, make('time', { textContent: seconds(item.atMs) })),
    make('td', { textContent: `${item.method} ${item.url}` }),
    make('td', { textContent: item.params.join(', ') || 'None in the address' }),
  )));
  if (moveFocus) {
    $('proof').scrollIntoView({ block: 'nearest' });
    $('proof-title').focus({ preventScroll: true });
  }
}

function begin(site, scanning) {
  view = { site, status: null, statusReason: null, scanning, contacts: new Map(), selected: null };
  $('intro').hidden = true;
  $('result').hidden = false;
  resetMap();
  select(null);
  renderHeadline();
}

function showScan(scan) {
  const selected = view.selected;
  begin(scan.siteDomain, false);
  Object.assign(view, { status: scan.status, statusReason: scan.statusReason });
  for (const contact of scan.contacts) addContact(contact, false);
  renderHeadline();
  if (selected && view.contacts.has(selected)) select(selected);
  document.title = `${scan.siteDomain} | DataTrail`;
}

function showMessage(text) {
  $('message').textContent = text ?? '';
  $('message').hidden = !text;
}

function setBusy(busy) {
  $('scan-button').disabled = busy;
  $('scan-button').textContent = busy ? 'Scanning' : 'Scan';
}

async function api(path, options) {
  let response;
  try {
    response = await fetch(path, options);
  } catch {
    throw new Error('DataTrail is not running. Start it with "npm start" and try again.');
  }
  const body = await response.json();
  if (!response.ok) throw new Error(body.error);
  return body;
}

function stop(message) {
  stream?.close();
  stream = null;
  setBusy(false);
  if (message) {
    $('result').hidden = true;
    $('intro').hidden = false;
    showMessage(message);
  }
}

async function startScan(url) {
  showMessage(null);
  setBusy(true);
  let jobId;
  try {
    ({ jobId } = await api('/api/scans', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url }),
    }));
  } catch (error) {
    setBusy(false);
    showMessage(error.message);
    $('url').focus();
    return;
  }

  begin(url, true);
  stream = new EventSource(`/api/jobs/${jobId}/events`);
  stream.onmessage = ({ data }) => {
    const event = JSON.parse(data);
    if (event.type === 'started') begin(event.siteDomain, true);
    if (event.type === 'contact') {
      addContact(event.contact, true);
      renderHeadline();
    }
    if (event.type === 'error') stop(event.message);
    if (event.type === 'finished') {
      stop();
      showScan(event.scan);
      history.replaceState(null, '', `#${event.scan.id}`);
      loadSaved();
    }
  };
  stream.onerror = () => stop('The connection to DataTrail was lost. Start the scan again.');
}

async function loadSaved() {
  const scans = await api('/api/scans').catch(() => []);
  $('saved').hidden = !scans.length;
  $('saved-list').replaceChildren(...scans.map((scan) => make('li', {}, make('a', { href: `#${scan.id}` },
    make('strong', { textContent: scan.siteDomain }),
    make('span', {
      textContent: scan.status !== 'ok' && !scan.outside
        ? 'Could not scan'
        : `${plural(scan.outside, 'outside domain')}, ${scan.tracking} for ads, analytics or marketing`,
    }),
    make('time', {
      textContent: new Date(scan.startedAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }),
    }),
  ))));
}

async function openFromAddress() {
  const id = location.hash.slice(1);
  if (!id || stream) return;
  showMessage(null);
  try {
    showScan(await api(`/api/scans/${encodeURIComponent(id)}`));
    scrollTo(0, 0);
  } catch (error) {
    showMessage(error.message);
  }
}

$('scan-form').addEventListener('submit', (event) => {
  event.preventDefault();
  if (!stream) startScan($('url').value);
});
addEventListener('hashchange', openFromAddress);
$('legend').append(...Object.entries(CATEGORIES).map(([category, name]) =>
  make('li', { className: category }, make('span', { className: 'dot' }), name)));

loadSaved();
openFromAddress();
