import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseSmartRecruitersPage, fetchSmartRecruiters, boardKey } from '../scripts/lib/boards.mjs';
import { canadianPlaces } from '../scripts/lib/classify.mjs';

const fx = n => JSON.parse(fs.readFileSync(new URL(`./fixtures/${n}`, import.meta.url), 'utf8'));

test('smartrecruiters: parse, paginate, skip junk ids', async () => {
  const sr = { name: 'ExampleCo', ats: 'smartrecruiters', id: 'ExampleCo', careersUrl: 'https://jobs.smartrecruiters.com/ExampleCo' };
  const rows = parseSmartRecruitersPage(sr, fx('smartrecruiters-page.json'));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].url, 'https://jobs.smartrecruiters.com/ExampleCo/744000012345678');
  assert.equal(rows[0].posted, '2026-11-10');
  assert.ok(canadianPlaces(rows[0].locations).length);
  const urls = [];
  const fetchImpl = async url => { urls.push(url); return { ok: true, status: 200, json: async () => ({ ...fx('smartrecruiters-page.json'), totalFound: 150 }) }; };
  await fetchSmartRecruiters(sr, { fetchImpl, delayMs: 0 });
  assert.equal(urls.length, 2);
  assert.match(urls[0], /country=ca&limit=100&offset=0$/);
  assert.match(urls[1], /offset=100$/);
  for (const status of [403, 429, 500]) await assert.rejects(fetchSmartRecruiters(sr, { fetchImpl: async () => ({ ok: false, status }), delayMs: 0 }), new RegExp(`HTTP ${status}`));
  assert.equal(boardKey(sr), 'smartrecruiters:ExampleCo');
});
