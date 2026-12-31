import * as backend from './backend.js';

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
const STATUS = {
  'possible-mismatch': 'Possible mismatch',
  'not-mentioned': 'Not found in policy',
  unclear: 'Needs a person to judge',
  consistent: 'No conflict seen',
  'cannot-check': 'Cannot be checked',
};
const DISCLOSURE = { named: 'named in the policy', described: 'use described in the policy', 'not-found': 'not found in the policy' };
const MAX_COMPARE = 4;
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
let view = { scan: null, site: '', scanning: false, readingPolicy: false, contacts: new Map(), selected: null };
/** Ends the scan that is running, or null. */
let closeStream = null;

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
const plural = (count, word) => `${count} ${word}${count === 1 ? '' : /(ch|s)$/.test(word) ? 'es' : 's'}`;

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

function describe({ domain, company, category }) {
  const use = company ? `${company}, ${CATEGORIES[category].toLowerCase()}` : CATEGORIES[category];
  const disclosure = view.scan?.check?.disclosures.find((item) => item.domain === domain);
  return disclosure ? `${use}, ${DISCLOSURE[disclosure.status]}` : use;
}

function renderHeadline() {
  const contacts = [...view.contacts.values()];
  const tracking = contacts.filter((contact) => TRACKING.has(contact.category)).length;
  const { site, scanning, scan } = view;
  const { status, statusReason } = scan ?? {};
  const mismatches = countMismatches(scan);
  const contacted = `${plural(contacts.length, 'outside domain')} before any click`;

  if (scanning && view.readingPolicy) {
    $('headline').textContent = `Reading the privacy policy of ${site}`;
    $('subline').textContent = `It contacted ${contacted}. Now comparing that with what the policy says.`;
  } else if (scanning) {
    $('headline').textContent = `Watching ${site}`;
    $('subline').textContent = `${plural(contacts.length, 'outside domain')} contacted so far. Nothing has been clicked.`;
  } else if (status !== 'ok' && !contacts.length) {
    $('headline').textContent = `Could not scan ${site}`;
    $('subline').textContent = 'This is not a clean result. DataTrail could not see the page properly.';
  } else {
    $('headline').textContent = mismatches
      ? `${site} may not match its privacy policy`
      : `${site} contacted ${contacted}`;
    const lead = mismatches ? `${plural(mismatches, 'possible mismatch')}. It contacted ${contacted}. ` : '';
    if (!contacts.length) $('subline').textContent = lead + 'Everything the page loaded came from the site itself.';
    else if (!tracking) $('subline').textContent = lead + 'None of them is on our list of ad, analytics and marketing domains.';
    else $('subline').textContent = `${lead}${tracking} of them ${tracking === 1 ? 'is' : 'are'} mostly used for ads, analytics or marketing.`;
  }
  const caveat = statusReason ?? (scan && !scan.freshVisit
    ? 'This was not a private visit. The site may have remembered you or an earlier cookie choice.'
    : null);
  $('caveat').hidden = scanning || !caveat;
  $('caveat').textContent = caveat ?? '';
  $('watching').hidden = !scanning;
}

function countMismatches(scan) {
  return scan?.check?.findings.filter((finding) => finding.status === 'possible-mismatch').length ?? 0;
}

function renderCheck() {
  const { scan } = view;
  const usable = scan && (scan.status === 'ok' || scan.status === 'blank');
  $('check').hidden = !usable;
  if (!usable) return;

  const { check, policy } = scan;
  Object.assign($('report'), backend.reportLink(scan));
  const source = policy?.source === 'pasted' ? 'the text you pasted' : (policy?.url ?? '');
  $('check-source').textContent = check
    ? [`Compared with ${source}. Read by: ${check.reader}.`, check.note].filter(Boolean).join(' ')
    : (policy?.problem ?? 'The privacy policy was not read.');
  $('findings').replaceChildren(...(check?.findings ?? []).map(renderFinding));
  if (check && !check.findings.length) {
    $('findings').append(make('p', { textContent: 'We found no promises to compare in this policy.' }));
  }
  $('paste-form').hidden = Boolean(check);
}

function renderFinding({ status, title, detail, quotes, domains }) {
  const policySide = make('div', {}, make('h4', { textContent: 'The policy says' }),
    ...(quotes.length
      ? quotes.map((quote) => make('blockquote', { textContent: quote }))
      : [make('p', { textContent: 'Nothing that we could find.' })]));
  const sawSide = make('div', {}, make('h4', { textContent: 'What we saw' }), make('p', { textContent: detail }));
  if (domains.length) {
    sawSide.append(make('div', { className: 'chips' }, ...domains.map((domain) => {
      const chip = make('button', { type: 'button', textContent: domain, title: 'Show the proof' });
      chip.addEventListener('click', () => select(domain, true));
      return chip;
    })));
  }
  return make('article', { className: `finding ${status}` },
    make('h3', {}, make('span', { textContent: STATUS[status] }), title), policySide, sawSide);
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

function begin(site, scanning, scan = null) {
  view = { scan, site, scanning, readingPolicy: false, contacts: new Map(), selected: null };
  $('intro').hidden = true;
  $('comparison').hidden = true;
  $('result').hidden = false;
  backend.onShown?.(scan);
  resetMap();
  select(null);
  renderCheck();
  renderHeadline();
}

function showScan(scan) {
  const selected = view.selected;
  begin(scan.siteDomain, false, scan);
  for (const contact of scan.contacts) addContact(contact, false);
  renderHeadline();
  if (selected && view.contacts.has(selected)) select(selected);
  document.title = `${scan.siteDomain} | DataTrail`;
}

/** Each action is a button: { label, run } or { label, scan: [url, options] }. */
function showMessage(text, actions = []) {
  $('message').replaceChildren(text ?? '', ...actions.map(({ label, run, scan }) => {
    const button = make('button', { type: 'button', textContent: label });
    button.addEventListener('click', () => (scan ? startScan(...scan) : run()));
    return button;
  }));
  $('message').hidden = !text;
}

function setBusy(busy) {
  $('scan-button').disabled = busy;
  $('scan-button').textContent = busy ? 'Scanning' : 'Scan';
}

function stop(message) {
  closeStream?.();
  closeStream = null;
  setBusy(false);
  if (message) {
    $('result').hidden = true;
    $('intro').hidden = false;
    showMessage(message);
  }
}

async function startScan(url, options) {
  showMessage(null);
  setBusy(true);
  try {
    closeStream = await backend.start(url, onScanEvent, options);
  } catch (error) {
    setBusy(false);
    showMessage(error.message, error.actions);
    return;
  }
  if (view.site !== url && !view.scanning) begin(url, true);
}

function onScanEvent(event) {
  if (event.type === 'started') begin(event.siteDomain, true);
  if (event.type === 'contact') {
    addContact(event.contact, true);
    renderHeadline();
  }
  if (event.type === 'reading-policy') {
    view.readingPolicy = true;
    renderHeadline();
  }
  if (event.type === 'error') stop(event.message);
  if (event.type === 'finished') {
    stop();
    showScan(event.scan);
    history.replaceState(null, '', `#${event.scan.id}`);
    loadSaved();
  }
}

async function loadSaved() {
  const scans = await backend.list().catch(() => []);
  $('saved').hidden = !scans.length;
  $('saved-list').replaceChildren(...scans.map((scan) => make('li', {}, pickBox(scan), make('a', { href: `#${scan.id}` },
    make('strong', { textContent: scan.siteDomain }),
    make('span', {
      textContent: scan.status !== 'ok' && !scan.outside
        ? 'Could not scan'
        : [
            scan.mismatches ? plural(scan.mismatches, 'possible mismatch') : null,
            plural(scan.outside, 'outside domain'),
            `${scan.tracking} for ads, analytics or marketing`,
          ].filter(Boolean).join(', '),
    }),
    make('time', {
      textContent: new Date(scan.startedAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }),
    }),
  ))));
  updateCompareButton();
}

function pickBox(scan) {
  const box = make('input', { type: 'checkbox', value: scan.id, disabled: scan.status !== 'ok' && scan.status !== 'blank' });
  box.setAttribute('aria-label', `Compare ${scan.siteDomain}`);
  box.addEventListener('change', updateCompareButton);
  return box;
}

const picked = () => [...document.querySelectorAll('#saved-list input:checked')].map((box) => box.value);

function updateCompareButton() {
  $('compare-button').disabled = picked().length < 2 || picked().length > MAX_COMPARE;
}

async function showComparison(ids) {
  const scans = await Promise.all(ids.slice(0, MAX_COMPARE).map((id) => backend.get(id)));
  $('intro').hidden = true;
  $('result').hidden = true;
  $('comparison').hidden = false;
  document.title = 'Compare sites | DataTrail';

  const tracking = (scan) => scan.contacts.filter((contact) => TRACKING.has(contact.category));
  const least = Math.min(...scans.map((scan) => tracking(scan).length));
  const winners = scans.filter((scan) => tracking(scan).length === least);
  $('comparison-title').textContent = winners.length === 1
    ? `${winners[0].siteDomain} contacted the fewest tracking domains`
    : `Comparing ${scans.length} scans`;
  $('comparison-summary').textContent = 'Each column is one visit, before any click.';

  const rows = {
    'Possible mismatches with its policy': (scan) => (scan.check ? countMismatches(scan) : 'Policy not read'),
    'Not found in its policy': (scan) => (scan.check
      ? scan.check.disclosures.filter((item) => item.status === 'not-found').length
      : 'Policy not read'),
    'For ads, analytics or marketing': (scan) => tracking(scan).length,
    'All outside domains': (scan) => scan.contacts.length,
    'Watched for': (scan) => seconds(scan.watchedMs),
    Note: (scan) => scan.statusReason ?? 'None',
  };
  $('comparison-table').replaceChildren(
    make('thead', {}, make('tr', {}, make('td'), ...scans.map((scan) =>
      make('th', { scope: 'col' }, make('a', { href: `#${scan.id}`, textContent: scan.siteDomain }))))),
    make('tbody', {}, ...Object.entries(rows).map(([name, value]) => make('tr', {},
      make('th', { scope: 'row', textContent: name }),
      ...scans.map((scan) => make('td', { textContent: String(value(scan)) }))))),
  );

  // One company on several sites could connect visits, so this is worth its own list.
  const sitesByCompany = new Map();
  for (const scan of scans) {
    for (const { company } of tracking(scan)) {
      if (company) sitesByCompany.set(company, (sitesByCompany.get(company) ?? new Set()).add(scan.siteDomain));
    }
  }
  const shared = [...sitesByCompany].filter(([, sites]) => sites.size > 1).sort((a, b) => b[1].size - a[1].size);
  $('shared').replaceChildren(
    make('h2', { textContent: 'Companies contacted by more than one of these sites' }),
    shared.length
      ? make('ul', {}, ...shared.map(([company, sites]) => make('li', { textContent: `${company}: ${[...sites].join(', ')}` })))
      : make('p', { className: 'hint', textContent: 'None that we know of.' }),
  );
  scrollTo(0, 0);
}

async function comparePasted(text) {
  const { scan } = view;
  $('paste-button').disabled = true;
  showMessage(null);
  try {
    const updated = await backend.setPolicy(scan.id, text);
    $('policy-text').value = '';
    if (view.scan?.id === scan.id) showScan(updated);
    loadSaved();
  } catch (error) {
    showMessage(error.message);
    $('message').scrollIntoView({ block: 'center' });
  } finally {
    $('paste-button').disabled = false;
  }
}

async function openFromAddress() {
  const id = location.hash.slice(1);
  if (!id || closeStream) return;
  showMessage(null);
  try {
    if (id.startsWith('compare=')) return await showComparison(id.slice(8).split(','));
    showScan(await backend.get(id));
    scrollTo(0, 0);
  } catch (error) {
    showMessage(error.message);
  }
}

$('scan-form').addEventListener('submit', (event) => {
  event.preventDefault();
  if (!$('scan-button').disabled) startScan($('url').value);
});
$('paste-form').addEventListener('submit', (event) => {
  event.preventDefault();
  comparePasted($('policy-text').value);
});
$('compare-button').addEventListener('click', () => {
  location.hash = `compare=${picked().join(',')}`;
});
addEventListener('hashchange', openFromAddress);
$('legend').append(...Object.entries(CATEGORIES).map(([category, name]) =>
  make('li', { className: category }, make('span', { className: 'dot' }), name)));

loadSaved();
const requested = backend.requestedSite?.();
if (requested) {
  $('url').value = requested;
  startScan(requested);
} else {
  openFromAddress();
}
