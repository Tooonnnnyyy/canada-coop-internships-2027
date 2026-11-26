// Readers for the three public job-board APIs. Each returns postings in one shape:
// { title, url, locations: string[], dept, posted: 'YYYY-MM-DD' | null }
// Only official, unauthenticated JSON endpoints are called. Nothing else is fetched.

const UA = 'canada-coop-internships-2027 (public job-board reader; https://github.com)';

export function boardApiUrl(ats, token) {
  const t = encodeURIComponent(token);
  if (ats === 'greenhouse') return `https://boards-api.greenhouse.io/v1/boards/${t}/jobs?content=false`;
  if (ats === 'lever') return `https://api.lever.co/v0/postings/${t}?mode=json`;
  if (ats === 'ashby') return `https://api.ashbyhq.com/posting-api/job-board/${t}`;
  throw new Error(`unknown ats ${ats}`);
}

export function boardPublicUrl(ats, token) {
  if (ats === 'greenhouse') return `https://job-boards.greenhouse.io/${token}`;
  if (ats === 'lever') return `https://jobs.lever.co/${token}`;
  return `https://jobs.ashbyhq.com/${token}`;
}

const day = v => {
  if (!v) return null;
  const d = typeof v === 'number' ? new Date(v) : new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
};
const str = v => (typeof v === 'string' ? v : '');
const http = u => { try { const x = new URL(u); return x.protocol === 'https:' || x.protocol === 'http:' ? x.toString() : null; } catch { return null; } };

export function parseBoard(ats, body) {
  if (ats === 'greenhouse') {
    if (!Array.isArray(body?.jobs)) throw new Error('no jobs array');
    return body.jobs.map(j => ({
      title: str(j.title), url: http(j.absolute_url), locations: [str(j.location?.name)],
      dept: '', posted: day(j.first_published),
    }));
  }
  if (ats === 'lever') {
    if (!Array.isArray(body)) throw new Error('no postings array');
    return body.map(j => ({
      title: str(j.text), url: http(j.hostedUrl),
      locations: [str(j.categories?.location), ...(Array.isArray(j.categories?.allLocations) ? j.categories.allLocations.map(str) : []), j.country === 'CA' ? 'Canada' : ''],
      dept: [str(j.categories?.team), str(j.categories?.department)].filter(Boolean).join(' / '), posted: day(j.createdAt),
    }));
  }
  if (!Array.isArray(body?.jobs)) throw new Error('no jobs array');
  return body.jobs.filter(j => j.isListed !== false).map(j => ({
    title: str(j.title), url: http(j.jobUrl),
    locations: [
      str(j.location), ...(Array.isArray(j.secondaryLocations) ? j.secondaryLocations.map(l => str(l?.location ?? l)) : []),
      j.address?.postalAddress?.addressCountry === 'Canada' || j.address?.postalAddress?.addressCountry === 'CA' ? `${str(j.address.postalAddress.addressLocality)}, ${str(j.address.postalAddress.addressRegion)}, Canada` : '',
    ],
    dept: [str(j.department), str(j.team)].filter(Boolean).join(' / '), posted: day(j.publishedAt),
  }));
}

/** GET one board with a timeout and one retry on a network error or HTTP 5xx / 429. Throws on anything else. */
export async function fetchBoard({ ats, token }, { timeoutMs = 25_000, fetchImpl = fetch } = {}) {
  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetchImpl(boardApiUrl(ats, token), { signal: AbortSignal.timeout(timeoutMs), headers: { accept: 'application/json', 'user-agent': UA } });
      if (res.status === 429 || res.status >= 500) { lastErr = new Error(`HTTP ${res.status}`); await new Promise(r => setTimeout(r, 1500)); continue; }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return parseBoard(ats, await res.json());
    } catch (e) {
      lastErr = e;
      if (/^HTTP 4/.test(String(e.message))) throw e;
    }
  }
  throw lastErr;
}

/** Run fn over items with at most `limit` in flight. Never rejects: fn must catch its own errors. */
export async function pool(items, limit, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) { const item = items[i++]; await fn(item); }
  }));
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

/* ----------------------------------------------------------- SmartRecruiters */
// https://api.smartrecruiters.com/v1/companies/<id>/postings?country=ca&limit=100&offset=N  (public, no sign-in).
// An unknown company id answers 200 with zero postings, so "no postings" is treated as a failure when verifying an entry.

export const SR_MAX_PAGES = 15;
const SR_ID = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/;
export const validSmartRecruiters = c => SR_ID.test(c?.id ?? '');

export function parseSmartRecruitersPage(c, body) {
  if (!Array.isArray(body?.content)) throw new Error('no content array');
  return body.content.filter(j => j && typeof j.id === 'string' && /^[A-Za-z0-9_-]+$/.test(j.id)).map(j => {
    const l = j.location ?? {};
    const country = String(l.country ?? '').toLowerCase();
    return {
      title: typeof j.name === 'string' ? j.name : '',
      url: `https://jobs.smartrecruiters.com/${encodeURIComponent(c.id)}/${j.id}`,
      locations: [[l.city, l.region, country === 'ca' ? 'Canada' : l.country].filter(x => typeof x === 'string' && x).join(', ')],
      dept: [j.department?.label, j.function?.label].filter(x => typeof x === 'string' && x).join(' / '),
      posted: day(j.releasedDate),
    };
  });
}

export async function fetchSmartRecruiters(c, { timeoutMs = 25_000, fetchImpl = fetch, delayMs = 250 } = {}) {
  if (!validSmartRecruiters(c)) throw new Error('bad smartrecruiters entry');
  const out = [];
  for (let page = 0; page < SR_MAX_PAGES; page++) {
    if (page) await sleep(delayMs);
    const res = await fetchImpl(`https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(c.id)}/postings?country=ca&limit=100&offset=${page * 100}`, {
      signal: AbortSignal.timeout(timeoutMs), redirect: 'error', headers: { accept: 'application/json', 'user-agent': UA },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = await res.json();
    out.push(...parseSmartRecruitersPage(c, body));
    if (!body.content.length || (page + 1) * 100 >= (body.totalFound ?? 0)) break;
  }
  return out;
}

/* ----------------------------------------------------------------- dispatch */

/** Stable id of a board entry, whichever system it is on. */
export function boardKey(c) {
  if (c.ats === 'smartrecruiters') return `smartrecruiters:${c.id}`;
  return `${c.ats}:${c.token}`;
}

/** Hosts a posting of this board may legitimately link to (its own system). */
export function boardOwnHosts(c) {
  if (c.ats === 'greenhouse') return ['boards.greenhouse.io', 'job-boards.greenhouse.io', 'job-boards.eu.greenhouse.io', 'boards.eu.greenhouse.io'];
  if (c.ats === 'lever') return ['jobs.lever.co', 'jobs.eu.lever.co'];
  if (c.ats === 'ashby') return ['jobs.ashbyhq.com'];
  return ['jobs.smartrecruiters.com'];
}

export async function fetchAny(c, opts) {
  if (c.ats === 'smartrecruiters') return fetchSmartRecruiters(c, opts);
  return fetchBoard(c, opts);
}
