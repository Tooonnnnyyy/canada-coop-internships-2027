import test from 'node:test';
import assert from 'node:assert/strict';
import { mdText, cleanText, safeHttpsUrl, allowedHostsFor } from '../scripts/lib/safe.mjs';
import { renderAll } from '../scripts/lib/render.mjs';
import { keep, loadCompanies } from '../scripts/build.mjs';

const EVIL = 'Intern [x](javascript:alert(1)) <img src=x onerror=alert(1)> | **bold** `code` ![i](https://e.test/p.png) www.evil.test http://evil.test @user';

test('hostile titles render inert', () => {
  const t = mdText(EVIL);
  assert.ok(!/(^|[^\\])[[\]()<>|*`!]/.test(t.replace(/&amp;|&#64;/g, '')), t); // every control character is preceded by a backslash
  assert.ok(!/\n|\r/.test(mdText('a\nb\r\nc d\u0000e')));
  assert.equal(cleanText('x'.repeat(500)).length, 160);
  assert.equal(cleanText('a\u0007b‮c'), 'a b c');
});

test('URLs: https only, normal host, no credentials, encoded', () => {
  assert.equal(safeHttpsUrl('javascript:alert(1)'), null);
  assert.equal(safeHttpsUrl('http://jobs.lever.co/x/1'), null);
  assert.equal(safeHttpsUrl('//jobs.lever.co/x'), null);
  assert.equal(safeHttpsUrl('https://user:pw@jobs.lever.co/x'), null);
  assert.equal(safeHttpsUrl('https://127.0.0.1/x'), null);
  assert.equal(safeHttpsUrl('https://localhost/x'), null);
  assert.equal(safeHttpsUrl('https://example/x'), null);
  assert.equal(safeHttpsUrl('https://jobs.lever.co:8443/x'), null);
  assert.equal(safeHttpsUrl('not a url'), null);
  assert.equal(safeHttpsUrl('data:text/html,<script>'), null);
  assert.equal(safeHttpsUrl('https://a.test/x', new Set(['b.test'])), null);
  const u = safeHttpsUrl('https://jobs.lever.co/x/a (b) <c> [d] e|f');
  assert.ok(u && !/[()<>[\]| ]/.test(u.replace(/^https:\/\//, '')), u);
  assert.ok(allowedHostsFor(['a.test'], ['https://b.test/1', 'javascript:x', 'https://bad_host/']).has('b.test'));
});

test('keep() and render: bad apply URLs fall back to the careers URL, no URL drops the role', () => {
  const co = { name: 'Evil [Co](http://x.test)', ats: 'lever', token: 'x', careersUrl: 'https://jobs.lever.co/x' };
  const mk = (title, url) => ({ title, url, locations: ['Toronto, ON'], dept: '', posted: null });
  const { roles } = keep(co, [mk(EVIL, 'https://jobs.lever.co/x/1'), mk('Software Engineer Intern A', 'javascript:alert(1)'), mk('Software Engineer Intern B', 'http://x.test/1'),
    mk('Software Engineer Intern C', 'https://bad host/1'), mk('Software Engineer Intern D', null)]);
  assert.equal(roles.length, 4);
  assert.deepEqual(roles.filter(r => r.title.endsWith(' A') || r.title.endsWith(' B') || r.title.endsWith(' C')).map(r => r.url), ['https://jobs.lever.co/x', 'https://jobs.lever.co/x', 'https://jobs.lever.co/x']);
  const files = renderAll(roles.map(r => ({ ...r, firstSeen: '2026-11-25', baseline: false })), { now: new Date('2026-11-26T12:00:00Z'), today: '2026-11-26', companies: 1, boardsOk: 1, boardsFailed: 0 });
  const md = Object.values(files).join('\n');
  assert.ok(!/\]\(javascript:/.test(md));
  assert.ok(!/\]\(http:/.test(md));
  assert.ok(!/(^|[^\\])<img/.test(md));
  assert.ok(!md.includes('](http://x.test)'));
  // a role whose stored URL is bad is dropped at render time as well
  const bad = renderAll([{ ...roles[0], url: 'javascript:alert(1)', firstSeen: '2026-11-25', baseline: false }], { now: new Date('2026-11-26T12:00:00Z'), today: '2026-11-26', companies: 1, boardsOk: 1, boardsFailed: 0 });
  assert.ok(!Object.values(bad).join('\n').includes('](javascript:'));
});

test('companies.json entries need an https careers URL and a normal host', () => {
  const ok = { name: 'A', ats: 'lever', token: 'a', careersUrl: 'https://jobs.lever.co/a' };
  const origErr = console.error; console.error = () => {};
  const out = loadCompanies([ok, { ...ok, careersUrl: 'http://jobs.lever.co/a' }, { ...ok, careersUrl: 'javascript:alert(1)' }, { ...ok, careersUrl: 'https://localhost/a' }, { ...ok, ats: 'nope' }, null]);
  console.error = origErr;
  assert.deepEqual(out, [ok]);
});
