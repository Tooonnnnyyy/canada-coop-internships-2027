// Third-party text and URLs end up in a public README. Everything that comes from a job board passes through here first.

const MAX_TEXT = 160;
// C0/C1 controls, zero-width and bidi marks, line/paragraph separators, BOM. Built from a string so no raw separator sits in this file.
const CONTROL = new RegExp('[\\u0000-\\u001f\\u007f-\\u009f\\u200b-\\u200f\\u2028-\\u202e\\u2066-\\u2069\\ufeff]', 'g');
const HOSTNAME = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;

/** Plain text from a board -> one line, no control characters, capped. Markdown is NOT escaped here (see mdText). */
export function cleanText(s, max = MAX_TEXT) {
  const t = String(s ?? '')
    .replace(CONTROL, ' ')
    .replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
}

/** Text for a Markdown table cell: cleaned, then every Markdown / HTML control character is made literal. */
export function mdText(s, max = MAX_TEXT) {
  return cleanText(s, max)
    .replace(/&/g, '&amp;')
    .replace(/[\\`*_[\]()<>!#|~{}]/g, c => `\\${c}`)
    .replace(/:\/\//g, '\\:\\/\\/')
    .replace(/\bwww\./gi, 'www\\.')
    .replace(/@/g, '&#64;');
}

/** A normal public hostname: letters, digits, dots and hyphens, at least one dot, not an IP address. */
export const isHostname = h => typeof h === 'string' && HOSTNAME.test(h) && !/^\d+(\.\d+){3}$/.test(h) && !/^(localhost|.*\.local|.*\.internal)$/i.test(h);

/**
 * https URL -> a copy that is safe inside a Markdown link, else null.
 * Only https, a normal hostname, no credentials, no port. When allowedHosts is given the host must be in it.
 */
export function safeHttpsUrl(raw, allowedHosts = null) {
  let u;
  try { u = new URL(String(raw ?? '').trim()); } catch { return null; }
  if (u.protocol !== 'https:' || u.username || u.password || (u.port && u.port !== '443')) return null;
  const host = u.hostname.toLowerCase();
  if (!isHostname(host)) return null;
  if (allowedHosts && !allowedHosts.has(host)) return null;
  const out = u.toString().replace(/[()<>[\]|\s"'`\\]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`);
  return out.length > 2000 ? null : out;
}

/** Hosts a board is allowed to link to: its own API/public hosts plus the hosts its own postings point at. */
export function allowedHostsFor(ownHosts, postingUrls) {
  const set = new Set(ownHosts.map(h => h.toLowerCase()));
  for (const raw of postingUrls) {
    try { const h = new URL(raw).hostname.toLowerCase(); if (isHostname(h)) set.add(h); } catch { /* ignore */ }
  }
  return set;
}
