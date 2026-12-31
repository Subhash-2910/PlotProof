import type { Category } from './types.ts';

interface Known {
  company: string;
  category: Category;
}

const entry = (company: string, category: Category): Known => ({ company, category });

/**
 * A small hand-written list. It names who runs a domain and what it is mostly used for.
 * It does not say what was sent, or that anything improper happened.
 */
const KNOWN: Record<string, Known> = {
  'doubleclick.net': entry('Google', 'advertising'),
  'googleadservices.com': entry('Google', 'advertising'),
  'googlesyndication.com': entry('Google', 'advertising'),
  'google-analytics.com': entry('Google', 'analytics'),
  'analytics.google.com': entry('Google', 'analytics'),
  'googletagmanager.com': entry('Google', 'tag-manager'),
  'fonts.googleapis.com': entry('Google', 'infrastructure'),
  'gstatic.com': entry('Google', 'infrastructure'),
  'facebook.net': entry('Meta', 'advertising'),
  'facebook.com': entry('Meta', 'advertising'),
  'clarity.ms': entry('Microsoft', 'analytics'),
  'bat.bing.com': entry('Microsoft', 'advertising'),
  'ads.linkedin.com': entry('LinkedIn', 'advertising'),
  'snap.licdn.com': entry('LinkedIn', 'advertising'),
  'sc-static.net': entry('Snap', 'advertising'),
  'tr.snapchat.com': entry('Snap', 'advertising'),
  'analytics.tiktok.com': entry('TikTok', 'advertising'),
  'ads-twitter.com': entry('X', 'advertising'),
  'ct.pinterest.com': entry('Pinterest', 'advertising'),
  'q.quora.com': entry('Quora', 'advertising'),
  'amazon-adsystem.com': entry('Amazon', 'advertising'),
  'criteo.com': entry('Criteo', 'advertising'),
  'criteo.net': entry('Criteo', 'advertising'),
  'taboola.com': entry('Taboola', 'advertising'),
  'outbrain.com': entry('Outbrain', 'advertising'),
  'adsrvr.org': entry('The Trade Desk', 'advertising'),
  'tapad.com': entry('Tapad', 'advertising'),
  'rubiconproject.com': entry('Magnite', 'advertising'),
  'pubmatic.com': entry('PubMatic', 'advertising'),
  'adnxs.com': entry('Microsoft', 'advertising'),
  'bat.bing.net': entry('Microsoft', 'advertising'),
  'merchant-center-analytics.goog': entry('Google', 'analytics'),
  'bidswitch.net': entry('BidSwitch', 'advertising'),
  'teads.tv': entry('Teads', 'advertising'),
  '3lift.com': entry('TripleLift', 'advertising'),
  'casalemedia.com': entry('Index Exchange', 'advertising'),
  '360yield.com': entry('Improve Digital', 'advertising'),
  'rlcdn.com': entry('LiveRamp', 'advertising'),
  '1rx.io': entry('Unruly', 'advertising'),
  'media.net': entry('Media.net', 'advertising'),
  'smartadserver.com': entry('Equativ', 'advertising'),
  'socdm.com': entry('Supership', 'advertising'),
  'clmbtech.com': entry('Colombia', 'advertising'),
  'creativecdn.com': entry('RTB House', 'advertising'),
  'artfut.com': entry('Admitad', 'advertising'),
  'trackier.com': entry('Trackier', 'advertising'),
  'affise.com': entry('Affise', 'advertising'),
  'mfilterit.net': entry('mFilterIt', 'advertising'),
  'openx.net': entry('OpenX', 'advertising'),
  'adform.net': entry('Adform', 'advertising'),
  'hotjar.com': entry('Hotjar', 'analytics'),
  'mxpnl.com': entry('Mixpanel', 'analytics'),
  'mixpanel.com': entry('Mixpanel', 'analytics'),
  'amplitude.com': entry('Amplitude', 'analytics'),
  'segment.com': entry('Segment', 'analytics'),
  'segment.io': entry('Segment', 'analytics'),
  'fullstory.com': entry('Fullstory', 'analytics'),
  'newrelic.com': entry('New Relic', 'analytics'),
  'cloudflareinsights.com': entry('Cloudflare', 'analytics'),
  'vercel-insights.com': entry('Vercel', 'analytics'),
  'nr-data.net': entry('New Relic', 'analytics'),
  'sentry.io': entry('Sentry', 'analytics'),
  'branch.io': entry('Branch', 'analytics'),
  'appsflyer.com': entry('AppsFlyer', 'analytics'),
  'clevertap.com': entry('CleverTap', 'engagement'),
  'clevertap-prod.com': entry('CleverTap', 'engagement'),
  'wzrkt.com': entry('CleverTap', 'engagement'),
  'moengage.com': entry('MoEngage', 'engagement'),
  'webengage.com': entry('WebEngage', 'engagement'),
  'webengage.co': entry('WebEngage', 'engagement'),
  'onesignal.com': entry('OneSignal', 'engagement'),
  'cloudfront.net': entry('Amazon', 'infrastructure'),
  'cloudflare.com': entry('Cloudflare', 'infrastructure'),
  'jsdelivr.net': entry('jsDelivr', 'infrastructure'),
  'unpkg.com': entry('unpkg', 'infrastructure'),
  'akamaized.net': entry('Akamai', 'infrastructure'),
};

/** Looks up a host by its longest known suffix, so "bat.bing.com" matches but "www.bing.com" does not. */
export function identify(host: string): { company: string | null; category: Category } {
  const labels = host.toLowerCase().split('.');
  for (let i = 0; i < labels.length - 1; i++) {
    const suffix = labels.slice(i).join('.');
    if (Object.hasOwn(KNOWN, suffix)) return KNOWN[suffix]!;
  }
  return { company: null, category: 'unknown' };
}

const TRACKING: ReadonlySet<Category> = new Set(['advertising', 'analytics', 'engagement', 'tag-manager']);

/** True for domains mostly used for ads, measurement or marketing. */
export function isTracking(category: Category): boolean {
  return TRACKING.has(category);
}
