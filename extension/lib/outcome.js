// Generated from src/outcome.ts by "npm run build:extension".


const BLOCKED_STATUS = new Set([401, 403, 429, 503]);
const MIN_VISIBLE_TEXT = 40;

/** Decides whether a loaded page can be trusted as a result. */
export function judgePage(httpStatus        , textLength        )                                                      {
  if (BLOCKED_STATUS.has(httpStatus)) {
    return { status: 'blocked', statusReason: `The site refused the visit (HTTP ${httpStatus}).` };
  }
  if (httpStatus >= 400) return { status: 'failed', statusReason: `The site answered with an error (HTTP ${httpStatus}).` };
  if (textLength < MIN_VISIBLE_TEXT) {
    return { status: 'blank', statusReason: 'The page showed almost no text, so this scan may be incomplete.' };
  }
  return { status: 'ok', statusReason: null };
}

/** Explains a browser error such as "net::ERR_NAME_NOT_RESOLVED". */
export function explainLoadError(message        )         {
  if (/Timeout/i.test(message)) return 'The page took too long to load.';
  if (/ERR_NAME_NOT_RESOLVED/.test(message)) return 'No website was found at that address.';
  const code = /net::(ERR_[A-Z\d_]+)/.exec(message)?.[1];
  return code ? `The page could not be opened (${code}).` : 'The page could not be opened.';
}
