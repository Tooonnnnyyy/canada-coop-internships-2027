#!/usr/bin/env node
// Reads every board in companies.json, keeps Canadian student / early-career roles, merges them with data/roles.json
// (so firstSeen dates survive between runs) and writes README.md + lists/*.md. Node 22+, zero dependencies.
//   node scripts/build.mjs           full run
//   node scripts/build.mjs --dry     fetch and report, write nothing
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchAny, boardKey, boardOwnHosts, validSmartRecruiters, pool } from './lib/boards.mjs';
import { cleanText, safeHttpsUrl, allowedHostsFor } from './lib/safe.mjs';
import { canadianPlaces, isOttawaArea, classifyTitle, classifyField, extractTerm } from './lib/classify.mjs';
import { renderAll } from './lib/render.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DRY = process.argv.includes('--dry');
const CONCURRENCY = Number(process.env.BUILD_CONCURRENCY ?? 12);
const now = process.env.BUILD_NOW ? new Date(process.env.BUILD_NOW) : new Date();
const today = now.toISOString().slice(0, 10);

const read = (p, fallback) => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8')); } catch { return fallback; } };
const write = (p, text) => { const f = path.join(ROOT, p); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };

// One comparable key per posting URL: lower-case host, no tracking parameters, no fragment, no trailing slash.
const TRACKING = /^(utm_[a-z_]+|gclid|fbclid|ref|referrer|source|src|trk|gh_src|lever-(source|origin|via)|mc_[ce]id)$/i;
export function urlKey(raw) {
  try {
    const u = new URL(raw);
    const q = [...u.searchParams.entries()].filter(([k]) => !TRACKING.test(k)).map(([k, v]) => `${k}=${v}`).sort().join('&');
    return `${u.hostname.toLowerCase().replace(/^www\./, '')}${u.pathname.replace(/\/+$/, '')}${q ? `?${q}` : ''}`;
  } catch { return String(raw); }
}

const GENERIC_PROVINCE = /^(ontario|british columbia|alberta|quebec|manitoba|saskatchewan|nova scotia|new brunswick|newfoundland and labrador|prince edward island|yukon|northwest territories|nunavut)$/i;
function placeText(places) {
  const parts = places.map(p => (p.province && p.city !== 'Canada' && !/^Remote/.test(p.city) && !GENERIC_PROVINCE.test(p.city) ? `${p.city}, ${p.province}` : p.city));
  return parts.length > 3 ? `${parts.slice(0, 3).join(' · ')} +${parts.length - 3}` : parts.join(' · ');
}

/** One board's postings -> kept roles + counts for the status file. */
export function keep(company, postings) {
  const out = [];
  let canadian = 0;
  const fallback = safeHttpsUrl(company.careersUrl);
  // A posting may link to the board's own system or to a host that this employer's own board returned, nowhere else.
  const allowed = allowedHostsFor(boardOwnHosts(company), postings.map(p => p.url).filter(Boolean));
  for (const p of postings) {
    const title = cleanText(p.title);
    if (!title || !p.url) continue;
    const places = canadianPlaces(p.locations);
    if (!places.length) continue;
    canadian++;
    const cls = classifyTitle(title);
    if (!cls) continue;
    const url = safeHttpsUrl(p.url, allowed) ?? fallback;
    if (!url) continue;
    out.push({
      company: cleanText(company.name, 80), boardKey: boardKey(company), careersUrl: fallback ?? url, title,
      location: cleanText(placeText(places), 120), city: cleanText(places[0].city, 60), province: places[0].province ?? null, ottawa: isOttawaArea(places),
      type: cls.type, field: classifyField(title, p.dept, company.name), term: extractTerm(`${title} ${p.locations.join(' ')}`),
      url, posted: p.posted ?? null,
    });
  }
  return { roles: out, canadian };
}

/** companies.json -> entries that are safe to use: known system, well-formed ids, https careers URL on a normal hostname. */
export function loadCompanies(list) {
  const ok = [];
  for (const c of Array.isArray(list) ? list : []) {
    const reason = !c || typeof c.name !== 'string' || !c.name.trim() ? 'no name'
      : !safeHttpsUrl(c.careersUrl) ? 'careersUrl is not a plain https URL'
      : c.ats === 'smartrecruiters' ? (validSmartRecruiters(c) ? null : 'bad smartrecruiters id')
      : ['greenhouse', 'lever', 'ashby'].includes(c.ats) ? (/^[A-Za-z0-9][A-Za-z0-9 ._-]{0,99}$/.test(c.token ?? '') ? null : 'bad token')
      : 'unknown ats';
    if (reason) console.error(`ignore companies.json entry ${JSON.stringify(c?.name ?? c)}: ${reason}`);
    else ok.push(c);
  }
  return ok;
}

async function main() {
  const companies = loadCompanies(read('companies.json', []));
  const prev = read('data/roles.json', null);
  const baselineDate = prev?.meta?.baselineDate ?? today;
  const prevByKey = new Map((prev?.roles ?? []).map(r => [urlKey(r.url), r]));

  const results = [];
  await pool(companies, CONCURRENCY, async c => {
    try {
      const postings = await fetchAny(c);
      results.push({ c, ok: true, total: postings.length, ...keep(c, postings) });
    } catch (e) {
      console.error(`skip ${c.name} (${boardKey(c)}): ${e.message}`);
      results.push({ c, ok: false, total: 0, roles: [], canadian: 0, error: String(e.message) });
    }
  });
  const ok = results.filter(r => r.ok);
  if (ok.length === 0) { console.error('no board answered; leaving files untouched'); process.exit(DRY ? 0 : 1); }

  // Roles of a board that failed this run stay as they were: an outage must not erase them or reset their dates.
  const failedKeys = new Set(results.filter(r => !r.ok).map(r => boardKey(r.c)));
  const merged = new Map();
  for (const r of results.filter(x => x.ok).flatMap(x => x.roles)) {
    const key = urlKey(r.url);
    if (merged.has(key)) continue;
    const old = prevByKey.get(key);
    merged.set(key, {
      ...r,
      posted: old?.posted ?? r.posted,
      firstSeen: old?.firstSeen ?? r.posted ?? today,
      baseline: old ? !!old.baseline : !prev && !r.posted,
    });
  }
  for (const old of prev?.roles ?? []) {
    if (failedKeys.has(old.boardKey) && !merged.has(urlKey(old.url))) merged.set(urlKey(old.url), old);
  }
  const roles = [...merged.values()].sort((a, b) =>
    a.company.localeCompare(b.company) || a.title.localeCompare(b.title) || a.url.localeCompare(b.url));

  const failed = results.filter(r => !r.ok);
  const stats = {
    boards: companies.length, ok: ok.length, failed: failed.length, roles: roles.length,
    ottawa: roles.filter(r => r.ottawa).length,
    byType: Object.fromEntries(['Co-op/Intern', 'New grad', 'Junior'].map(t => [t, roles.filter(r => r.type === t).length])),
  };
  console.log(`boards ${stats.ok}/${stats.boards} ok, ${stats.failed} failed; roles ${stats.roles} (Ottawa ${stats.ottawa}); ${JSON.stringify(stats.byType)}`);
  if (DRY) {
    for (const r of results.sort((a, b) => b.canadian - a.canadian)) console.log(`${String(r.canadian).padStart(4)} CA postings, ${String(r.roles.length).padStart(3)} kept, ${String(r.total).padStart(5)} total  ${r.c.name} (${r.c.ats})${r.ok ? '' : '  FAILED ' + r.error}`);
    return;
  }

  const files = renderAll(roles, { now, today, companies: companies.length, boardsOk: ok.length, boardsFailed: failed.length });
  // lists/ is fully generated: drop files that are no longer produced.
  const listsDir = path.join(ROOT, 'lists');
  fs.mkdirSync(listsDir, { recursive: true });
  for (const f of fs.readdirSync(listsDir)) if (f.endsWith('.md') && !files[`lists/${f}`]) fs.unlinkSync(path.join(listsDir, f));
  for (const [p, text] of Object.entries(files)) write(p, text);
  write('data/roles.json', `${JSON.stringify({ meta: { updatedAt: now.toISOString(), baselineDate, boards: stats.boards, boardsFailed: failed.map(f => boardKey(f.c)) }, roles }, null, 1)}\n`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
