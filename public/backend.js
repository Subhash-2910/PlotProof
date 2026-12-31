// How the page talks to DataTrail when it runs as a local app. The extension has its own version of this file.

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

const post = (path, body) => api(path, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

/** Starts a scan and passes on its events. Returns a function that stops listening. */
export async function start(url, onEvent) {
  const { jobId } = await post('/api/scans', { url });
  const stream = new EventSource(`/api/jobs/${jobId}/events`);
  stream.onmessage = ({ data }) => onEvent(JSON.parse(data));
  stream.onerror = () => onEvent({ type: 'error', message: 'The connection to DataTrail was lost. Start the scan again.' });
  return () => stream.close();
}

export const list = () => api('/api/scans');
export const get = (id) => api(`/api/scans/${encodeURIComponent(id)}`);
export const setPolicy = (id, text) => post(`/api/scans/${id}/policy`, { text });
export const reportLink = (scan) => ({ href: `/api/scans/${scan.id}/report` });
