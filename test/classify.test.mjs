// Run: node --test
import test from 'node:test';
import assert from 'node:assert/strict';
import { canadianPlace, canadianPlaces, classifyTitle, classifyField, extractTerm, isOttawaArea } from '../scripts/lib/classify.mjs';
import { parseBoard } from '../scripts/lib/boards.mjs';
import { keep, urlKey } from '../scripts/build.mjs';

test('Canadian locations are accepted', () => {
  for (const s of ['Toronto, ON', 'Toronto, Ontario, Canada', 'Remote - Canada', 'Remote (Canada)', 'Kanata', 'Montréal, QC', 'Vancouver', 'Vancouver, BC', 'London, ON', 'Waterloo, ON', 'Toronto, CAN', 'Canada - Toronto', 'Ottawa, Ontario'])
    assert.ok(canadianPlace(s), s);
});

test('look-alike places are rejected', () => {
  for (const s of ['Ontario, CA', 'Vancouver, WA', 'Vancouver, Washington', 'London', 'London, UK', 'Waterloo, Belgium', 'Ottawa, IL', 'Toronto, OH', 'Cambridge, MA', 'Victoria, Australia', 'Burlington, VT', 'Amsterdam, NL', 'San Francisco, CA', 'Remote - US', 'Canada Water, London', 'Hamilton, Bermuda', 'Halifax, UK'])
    assert.equal(canadianPlace(s), null, s);
});

test('multi-location strings keep the Canadian part', () => {
  assert.equal(canadianPlaces(['Seattle, WA / Vancouver, BC'])[0].city, 'Vancouver');
  assert.equal(canadianPlaces(['New York; Toronto'])[0].city, 'Toronto');
  assert.deepEqual(canadianPlaces(['London, UK', 'Boston, MA']), []);
});

test('Ottawa area', () => {
  assert.ok(isOttawaArea(canadianPlaces(['Ottawa, ON'])));
  assert.ok(isOttawaArea(canadianPlaces(['Kanata, Ontario'])));
  assert.ok(isOttawaArea(canadianPlaces(['Gatineau, Quebec'])));
  assert.ok(!isOttawaArea(canadianPlaces(['Toronto, ON'])));
});

test('student and early-career titles are kept with the right type', () => {
  const cases = {
    'Software Engineer Intern (Summer 2027)': 'Co-op/Intern', 'Machine Learning Co-op': 'Co-op/Intern', 'Product Manager Intern': 'Co-op/Intern',
    'Stagiaire en développement logiciel': 'Co-op/Intern', 'Summer Analyst, Investment Banking': 'Co-op/Intern',
    'New Grad Software Engineer, 2027': 'New grad', 'Graduate Software Developer': 'New grad', 'Early Career Hardware Engineer': 'New grad', 'Brex Rotational Program': 'New grad',
    'Junior Data Analyst': 'Junior', 'Associate Software Engineer': 'Junior', 'Associate Product Manager': 'Junior', 'Software Engineer I, Backend': 'Junior', 'Entry Level Account Executive': 'Junior',
  };
  for (const [t, type] of Object.entries(cases)) assert.equal(classifyTitle(t)?.type, type, t);
});

test('senior, programme-staff and look-alike titles are dropped', () => {
  for (const t of ['Senior Software Engineer', 'Staff Intern', 'Engineering Manager', 'University Recruiter', 'Campus Recruiter', 'Co-op Program Manager', 'Student Success Manager',
    'Internal Tools Engineer', 'International Payments Manager', 'Associate Director, Finance', 'Associate General Counsel', 'Sales Associate', 'Senior Software Engineer I',
    'Revenue Strategy Associate - AI Solutions Consulting', 'Early Talent Acquisition Specialist', 'Account Executive'])
    assert.equal(classifyTitle(t), null, t);
});

test('fields', () => {
  const f = {
    'Software Engineer Intern': 'Software', 'Machine Learning Intern': 'Data/AI', 'Data Science Intern': 'Data/AI', 'ASIC Design Engineer Co-op': 'Hardware/Electrical',
    'Mechanical Engineering Intern': 'Hardware/Electrical', 'Product Designer Intern': 'Product/Design', 'Marketing Co-op': 'Business/Finance/Ops', 'Accounting Co-Op': 'Business/Finance/Ops',
    'Quantitative Research Intern': 'Business/Finance/Ops', 'Game Project Coordinator Co-Op': 'Business/Finance/Ops', 'Associate Product Manager - Network MDM': 'Product/Design',
    'Applied Research Intern, Customer World Models': 'Data/AI', 'BDR - Canada - University Graduates': 'Business/Finance/Ops', 'Industrialization Engineer Intern': 'Hardware/Electrical', 'Junior Cybersecurity Specialist': 'Software', "Stagiaire en ing\u00e9nierie d'industrialisation": 'Hardware/Electrical',
  };
  for (const [t, field] of Object.entries(f)) assert.equal(classifyField(t), field, t);
});

test('research intern field depends on the employer', () => {
  assert.equal(classifyField('Research Internship (Winter 2027)', '', 'Cohere'), 'Data/AI');
  assert.notEqual(classifyField('Research Internship', '', 'Some Bank'), 'Data/AI');
});

test('terms', () => {
  assert.equal(extractTerm('Software Engineer Intern (Summer 2027)'), 'Summer 2027');
  assert.equal(extractTerm('Intern - Credit Risk, Winter 2027'), 'Winter 2027');
  assert.equal(extractTerm('Software Engineering Intern (January 2027)'), 'Winter 2027');
  assert.equal(extractTerm("Stagiaire (l'été 2027)"), 'Summer 2027');
  assert.equal(extractTerm('Software Engineer'), null);
});

test('board parsers', () => {
  const gh = parseBoard('greenhouse', { jobs: [{ title: 'A', absolute_url: 'https://x.test/1', location: { name: 'Toronto' }, first_published: '2026-11-02T10:00:00-05:00' }] });
  assert.deepEqual(gh[0], { title: 'A', url: 'https://x.test/1', locations: ['Toronto'], dept: '', posted: '2026-11-02' });
  const lv = parseBoard('lever', [{ text: 'B', hostedUrl: 'https://jobs.lever.co/x/1', categories: { location: 'Ottawa', allLocations: ['Ottawa'], team: 'Eng' }, createdAt: 1_760_000_000_000 }]);
  assert.equal(lv[0].dept, 'Eng');
  const ab = parseBoard('ashby', { jobs: [{ title: 'C', jobUrl: 'https://jobs.ashbyhq.com/x/1', location: 'Remote', secondaryLocations: [{ location: 'Toronto, Ontario, Canada' }], isListed: true }, { title: 'hidden', jobUrl: 'https://x.test/h', isListed: false }] });
  assert.equal(ab.length, 1);
  assert.ok(canadianPlaces(ab[0].locations).length);
  assert.throws(() => parseBoard('lever', { ok: false }));
});

test('keep() filters by location and title, urlKey ignores tracking', () => {
  const co = { name: 'X', ats: 'lever', token: 'x', careersUrl: 'https://jobs.lever.co/x' };
  const out = keep(co, [
    { title: 'Software Engineer Intern (Summer 2027)', url: 'https://j.test/1', locations: ['Toronto, ON'], dept: '', posted: null },
    { title: 'Software Engineer Intern (Summer 2027)', url: 'https://j.test/2', locations: ['Vancouver, WA'], dept: '', posted: null },
    { title: 'Senior Engineer', url: 'https://j.test/3', locations: ['Toronto, ON'], dept: '', posted: null },
  ]);
  assert.equal(out.roles.length, 1);
  assert.equal(out.canadian, 2);
  assert.equal(urlKey('https://www.a.test/x/?utm_source=z&gh_jid=5'), urlKey('https://a.test/x?gh_jid=5'));
});
