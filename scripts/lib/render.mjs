// Markdown output: README.md and lists/*.md from the role list. Pure functions: roles in, { path: text } out.

import { mdText, safeHttpsUrl } from './safe.mjs';

export const TYPES = ['Co-op/Intern', 'New grad', 'Junior'];
export const FIELDS = ['Software', 'Data/AI', 'Hardware/Electrical', 'Product/Design', 'Business/Finance/Ops', 'Other'];
export const CARILOT_URL = 'https://careeros-ca.vercel.app/?utm_source=github&utm_medium=list&utm_campaign=canada-coop-2027';
export const CTA = `**Track these roles, get a r\u00e9sum\u00e9 tailored to each one and let your own AI agent do the busywork: free with [Carilot](${CARILOT_URL}).**`;

const README_ROW_BUDGET = 560;
const INLINE_MAX = 30;
const NEW_MAX = 100;

const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const esc = s => mdText(s);
const bySeen = (a, b) => (b.firstSeen || '').localeCompare(a.firstSeen || '') || a.company.localeCompare(b.company) || a.title.localeCompare(b.title);
const byCompany = (a, b) => a.company.localeCompare(b.company) || bySeen(a, b);

function row(r, today) {
  // Defence in depth: build.mjs already validated these, but a hand-edited data/roles.json must not reach the README either.
  const apply = safeHttpsUrl(r.url);
  const careers = safeHttpsUrl(r.careersUrl);
  if (!apply) return null;
  const isNew = isNewRole(r, today);
  const when = (/^\d{4}-\d{2}-\d{2}$/.test(r.posted || r.firstSeen || '') ? (r.posted || r.firstSeen) : '') + (isNew ? ' **New**' : '');
  const company = careers ? `[${esc(r.company)}](${careers})` : esc(r.company);
  return `| ${company} | ${esc(r.title)} | ${esc(r.location)} | ${esc(r.type)}${r.term ? ` (${esc(r.term)})` : ''} | ${when} | [Apply](${apply}) |`;
}
const HEAD = '| Company | Role | Location | Type | Posted | Apply |\n| --- | --- | --- | --- | --- | --- |';
const table = (rs, today) => `${HEAD}\n${rs.map(r => row(r, today)).filter(Boolean).join('\n')}`;

export const daysBefore = (today, n) => new Date(Date.parse(`${today}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);
export const isNewRole = (r, today) => !r.baseline && (r.firstSeen || '') >= daysBefore(today, 7);

export function torontoStamp(date) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(date)
    .reduce((o, p) => (p.type === 'literal' ? o : { ...o, [p.type]: p.value }), {});
  const tz = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', timeZoneName: 'short' }).formatToParts(date).find(p => p.type === 'timeZoneName')?.value ?? '';
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour === '24' ? '00' : parts.hour}:${parts.minute} ${tz}`;
}

function listFile(title, intro, rs, today) {
  return `# ${title}\n\n${intro}\n\n${CTA}\n\n${rs.length} roles. [Back to the main list](../README.md)\n\n${table(rs, today)}\n\n[Back to the main list](../README.md)\n`;
}

/**
 * @param roles  kept roles, each with company, careersUrl, title, location, city, ottawa, type, field, term, url, posted, firstSeen, baseline
 * @param ctx    { now: Date, today: 'YYYY-MM-DD', companies: number, boardsOk: number, boardsFailed: number }
 * @returns { 'README.md': string, 'lists/x.md': string, ... }
 */
export function renderAll(roles, ctx) {
  const { today } = ctx;
  const files = {};
  const sorted = [...roles].sort(bySeen);
  const fresh = sorted.filter(r => isNewRole(r, today));
  const ottawa = sorted.filter(r => r.ottawa);

  // Row budget: README holds New + Ottawa + every type x field section that fits; the rest links to lists/.
  let budget = README_ROW_BUDGET - Math.min(fresh.length, NEW_MAX) - Math.min(ottawa.length, NEW_MAX);
  const sections = [];
  for (const type of TYPES) for (const field of FIELDS) {
    const rs = sorted.filter(r => r.type === type && r.field === field);
    if (rs.length) sections.push({ type, field, rs, file: `lists/${slug(type)}-${slug(field)}.md` });
  }
  for (const s of [...sections].sort((a, b) => a.rs.length - b.rs.length)) {
    if (s.rs.length <= INLINE_MAX && s.rs.length <= budget) { s.inline = true; budget -= s.rs.length; }
  }

  // lists/*
  if (fresh.length > NEW_MAX) files['lists/new-this-week.md'] = listFile('New this week', 'Roles first seen in the last 7 days.', fresh, today);
  if (ottawa.length > NEW_MAX) files['lists/ottawa-gatineau.md'] = listFile('Ottawa\u2013Gatineau', 'Co-op, internship and new-grad roles in Ottawa, Kanata and Gatineau.', ottawa, today);
  for (const s of sections) files[s.file] = listFile(`${s.type} \u2013 ${s.field}`, `${s.type} roles in Canada, field: ${s.field}.`, s.rs, today);
  const cityCount = new Map();
  for (const r of roles) cityCount.set(r.city, (cityCount.get(r.city) ?? 0) + 1);
  const cities = [...cityCount].filter(([c, n]) => n >= 8 && c && c !== 'Canada').sort((a, b) => b[1] - a[1]);
  for (const [c] of cities) files[`lists/city-${slug(c)}.md`] = listFile(esc(c), `All roles in ${esc(c)}.`, sorted.filter(r => r.city === c), today);
  files['lists/all-roles.md'] = listFile('All roles by company', 'Every role currently on the list, A to Z by company.', [...roles].sort(byCompany), today);

  const counts = Object.fromEntries(TYPES.map(t => [t, roles.filter(r => r.type === t).length]));
  const matrix = `| Field | ${TYPES.join(' | ')} |\n| --- | ${TYPES.map(() => '---').join(' | ')} |\n` + FIELDS.map(f => {
    const cells = TYPES.map(t => {
      const s = sections.find(x => x.type === t && x.field === f);
      if (!s) return '0';
      return s.inline ? `[${s.rs.length}](#${anchor(t, f)})` : `[${s.rs.length}](${s.file})`;
    });
    return `| ${f} | ${cells.join(' | ')} |`;
  }).join('\n');

  let md = `# Canada Co-op, Internship & New Grad Roles 2027

Co-op, internship, new-grad and junior roles in Canada, pulled straight from employers' own public career boards and refreshed by a bot every 4 hours. Co-op and non-CS roles are included, and Ottawa\u2013Gatineau has its own section.

${CTA}

**Last checked: ${torontoStamp(ctx.now)}** (America/Toronto) \u00b7 **${roles.length} open roles** from ${ctx.boardsOk} employers (${counts['Co-op/Intern']} co-op/intern, ${counts['New grad']} new grad, ${counts.Junior} junior) \u00b7 **${fresh.length} new this week** \u00b7 **${ottawa.length} in Ottawa\u2013Gatineau**

[New this week](#new-this-week) \u00b7 [Ottawa\u2013Gatineau](#ottawagatineau) \u00b7 [By type and field](#by-type-and-field) \u00b7 [By city](#by-city) \u00b7 [How this list works](#how-this-list-works) \u00b7 [\u7b80\u4f53\u4e2d\u6587](#\u7b80\u4f53\u4e2d\u6587) \u00b7 [Missing a company?](#missing-a-company)

## New this week

Roles first posted or first seen in the last 7 days.${fresh.length > NEW_MAX ? ` Showing the newest ${NEW_MAX} of ${fresh.length}; [see all](lists/new-this-week.md).` : ''}

${fresh.length ? table(fresh.slice(0, NEW_MAX), today) : '_Nothing new in the last 7 days._'}

## Ottawa\u2013Gatineau

Ottawa, Kanata, Gatineau and the National Capital Region.${ottawa.length > NEW_MAX ? ` Showing the newest ${NEW_MAX} of ${ottawa.length}; [see all](lists/ottawa-gatineau.md).` : ''}

${ottawa.length ? table(ottawa.slice(0, NEW_MAX), today) : '_No open Ottawa\u2013Gatineau roles on the tracked boards right now. Employers hiring there that use other systems: [ask us to add one](../../issues/new?template=add-company.yml)._'}

## By type and field

${matrix}

`;
  for (const type of TYPES) {
    const ts = sections.filter(s => s.type === type);
    if (!ts.length) continue;
    md += `### ${type}\n\n`;
    for (const s of ts) {
      md += `<a id="${anchor(type, s.field)}"></a>\n#### ${type} \u2013 ${s.field} (${s.rs.length})\n\n`;
      md += s.inline ? `${table(s.rs, today)}\n\n` : `${s.rs.length} roles: [open the full table](${s.file}).\n\n`;
    }
  }
  md += `## By city\n\n${cities.map(([c, n]) => `[${esc(c)} (${n})](lists/city-${slug(c)}.md)`).join(' \u00b7 ')}${cities.length ? ' \u00b7 ' : ''}[All roles A to Z](lists/all-roles.md)\n\n`;
  md += `## \u7b80\u4f53\u4e2d\u6587

\u8fd9\u662f\u4e00\u4e2a\u6bcf 4 \u5c0f\u65f6\u81ea\u52a8\u66f4\u65b0\u7684\u52a0\u62ff\u5927 2027 \u5e74 Co-op\u3001\u5b9e\u4e60\u548c\u5e94\u5c4a\u751f\u5c97\u4f4d\u5217\u8868\uff0c\u6240\u6709\u5c97\u4f4d\u90fd\u76f4\u63a5\u6765\u81ea\u96c7\u4e3b\u516c\u5f00\u7684\u62db\u8058\u9875\uff0c\u70b9\u201cApply\u201d\u5c31\u662f\u96c7\u4e3b\u539f\u59cb\u94fe\u63a5\u3002\u4e0d\u53ea\u6709\u8ba1\u7b97\u673a\u5c97\u4f4d\uff0c\u8fd8\u6709\u786c\u4ef6\u3001\u5546\u4e1a\u3001\u91d1\u878d\u7b49\u3002\u60f3\u4e00\u7ad9\u8ddf\u8e2a\u8fd9\u4e9b\u5c97\u4f4d\u3001\u62ff\u5230\u9488\u5bf9\u6bcf\u4e2a\u5c97\u4f4d\u5b9a\u5236\u7684\u7b80\u5386\uff0c\u5e76\u8ba9\u4f60\u81ea\u5df1\u7684 AI \u52a9\u624b\u5e2e\u4f60\u5904\u7406\u7e41\u7410\u7684\u7533\u8bf7\u5de5\u4f5c\uff1f[\u514d\u8d39\u4f7f\u7528 Carilot](${CARILOT_URL})\u3002

## How this list works

- **Sources are employers' own public job boards** (Greenhouse, Lever, Ashby and SmartRecruiters). The bot reads ${ctx.companies} boards listed in [companies.json](companies.json). It does not scrape LinkedIn, Indeed or any aggregator.
- **A role is kept** when its location is in Canada (city, province or "Remote, Canada") and its title says it is for students or early-career people: intern, co-op, stagiaire, student, new grad, graduate, entry level, junior, associate (junior sense), campus or university, early career. Senior, staff, principal, manager, director and lead titles are dropped.
- **Dates**: "Posted" is the date the employer published the role when its board says so, otherwise the day this bot first saw it. **New** means first posted or seen in the last 7 days. Roles that disappear from a board disappear from the list.
- **Apply links go straight to the employer's posting.** Nothing is appended to them.
- The bot runs every 4 hours. A board that fails to load is skipped for that run and its previous roles stay.
- Classification is by job title, so it can be wrong. Check the posting before you apply, and open an issue if a row is miscategorized.
- Code: [scripts/build.mjs](scripts/build.mjs). Data: [data/roles.json](data/roles.json).

## Missing a company?

Open an [issue](../../issues/new?template=add-company.yml) with the company name and its careers page URL. If the company uses a public Greenhouse, Lever, Ashby or SmartRecruiters board, it is added to [companies.json](companies.json).

${CTA}

---

The code is MIT licensed (see [LICENSE](LICENSE)). The job listings belong to their employers; this list only links to them. Not affiliated with any employer listed.
`;
  files['README.md'] = md;
  return files;
}

const anchor = (t, f) => `${slug(t)}-${slug(f)}`;
