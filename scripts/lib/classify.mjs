// Location and title rules for the list. Pure functions, no I/O, so the audit tests can call them directly.
// Every rule here exists because a real posting broke the simpler version: see test/classify.test.mjs.

/* ---------------------------------------------------------------- location */

const PROVINCES = {
  ON: 'Ontario', BC: 'British Columbia', AB: 'Alberta', QC: 'Quebec', MB: 'Manitoba', SK: 'Saskatchewan',
  NS: 'Nova Scotia', NB: 'New Brunswick', NL: 'Newfoundland and Labrador', PE: 'Prince Edward Island',
  YT: 'Yukon', NT: 'Northwest Territories', NU: 'Nunavut',
};
// Codes that are safe on their own (", ON"); the others (SK, NL, PE, NT...) also mean South Korea, Netherlands, Peru... so they need "Canada".
const STRONG_CODES = new Set(['ON', 'BC', 'AB', 'QC', 'MB', 'NS', 'NB']);
const PROV_NAME_RE = /\b(ontario|british columbia|alberta|qu[eé]bec|manitoba|saskatchewan|nova scotia|new brunswick|newfoundland|prince edward island|yukon|northwest territories|nunavut)\b/i;
const PROV_NAME_CODE = { ontario: 'ON', 'british columbia': 'BC', alberta: 'AB', quebec: 'QC', 'québec': 'QC', manitoba: 'MB', saskatchewan: 'SK', 'nova scotia': 'NS', 'new brunswick': 'NB', newfoundland: 'NL', 'prince edward island': 'PE', yukon: 'YT', 'northwest territories': 'NT', nunavut: 'NU' };

// City -> province. "Safe" cities are Canadian wherever they appear; "ambiguous" ones need a province or "Canada".
const SAFE_CITIES = {
  toronto: 'ON', ottawa: 'ON', kanata: 'ON', gatineau: 'QC', nepean: 'ON', orleans: 'ON', stittsville: 'ON', mississauga: 'ON',
  markham: 'ON', brampton: 'ON', 'richmond hill': 'ON', vaughan: 'ON', oakville: 'ON', guelph: 'ON', kitchener: 'ON',
  'north york': 'ON', scarborough: 'ON', etobicoke: 'ON', oshawa: 'ON', barrie: 'ON', sudbury: 'ON', 'thunder bay': 'ON',
  pickering: 'ON', ajax: 'ON', whitby: 'ON', montreal: 'QC', 'montréal': 'QC', laval: 'QC', sherbrooke: 'QC',
  'quebec city': 'QC', 'québec city': 'QC', 'saint-laurent': 'QC', longueuil: 'QC', calgary: 'AB', edmonton: 'AB',
  'red deer': 'AB', lethbridge: 'AB', burnaby: 'BC', kelowna: 'BC', nanaimo: 'BC', 'north vancouver': 'BC',
  'new westminster': 'BC', coquitlam: 'BC', winnipeg: 'MB', saskatoon: 'SK', halifax: 'NS', dartmouth: 'NS',
  fredericton: 'NB', moncton: 'NB', "st. john's": 'NL', "st john's": 'NL', charlottetown: 'PE',
};
const AMBIGUOUS_CITIES = {
  vancouver: 'BC', waterloo: 'ON', london: 'ON', victoria: 'BC', hamilton: 'ON', burlington: 'ON', cambridge: 'ON',
  windsor: 'ON', kingston: 'ON', richmond: 'BC', surrey: 'BC', delta: 'BC', langley: 'BC', stratford: 'ON',
  regina: 'SK', 'saint john': 'NB', concord: 'ON',
};
const ALL_CITIES = { ...AMBIGUOUS_CITIES, ...SAFE_CITIES };
const CITY_NAMES = Object.keys(ALL_CITIES).sort((a, b) => b.length - a.length);
const CITY_DISPLAY = { 'montréal': 'Montreal', 'québec city': 'Quebec City', "st john's": "St. John's" };
const OTTAWA_AREA = new Set(['ottawa', 'kanata', 'gatineau', 'nepean', 'orleans', 'stittsville']);

// What follows a city name when it is a US / UK / other twin: "Vancouver, WA", "Ottawa, IL", "London, UK", "Waterloo, Belgium".
const TWIN_TAIL = /^\s*[,(-]?\s*(wa|washington|ma|massachusetts|ny|new york|tx|texas|nj|new jersey|il|illinois|ks|kansas|oh|ohio|or|oregon|ga|georgia|fl|florida|va|virginia|pa|pennsylvania|mo|missouri|ia|iowa|tn|tennessee|ky|kentucky|vt|vermont|nh|me|maine|ct|nc|sc|mn|mi|in|co|az|nv|ut|md|uk|u\.k\.|united kingdom|england|scotland|wales|nz|new zealand|belgium|germany|netherlands|australia|ireland|bermuda|jamaica|usa|us|u\.s\.|united states)\b/i;
const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const cityRe = name => new RegExp(`(^|[^a-zà-ÿ])(${escRe(name)})(?![a-zà-ÿ])`, 'i');

/**
 * One free-text location -> { city, province } when it is in Canada, else null.
 * "Ontario, CA" is California, "Vancouver, WA" is Washington, "London" is the UK, "Waterloo, Belgium" is not Canada.
 */
export function canadianPlace(raw) {
  const s = String(raw ?? '').replace(/\s+/g, ' ').trim();
  if (!s) return null;
  const hasCanada = (/\bcanada\b/i.test(s) && !/canada (water|square|bay)\b/i.test(s)) || (/\b(on|bc|ab|qc)\b/i.test(s) && /,\s*can\b/i.test(s));
  const codeMatch = s.match(/(?:^|[\s,(-])(ON|BC|AB|QC|MB|SK|NS|NB|NL|PE|PEI|YT|NT|NU)(?=$|[\s,;)/.-])/);
  let code = codeMatch ? (codeMatch[1] === 'PEI' ? 'PE' : codeMatch[1]) : null;
  if (code && !STRONG_CODES.has(code) && !hasCanada) code = null;
  const nameMatch = s.match(PROV_NAME_RE);
  const provName = nameMatch ? nameMatch[1].toLowerCase() : null;

  // "Ontario, CA" / "Ontario, California" / "Ontario, OR" are US cities, unless Canada is named too.
  if (!hasCanada && /\bontario\s*,?\s*(ca|california|or|oregon)\b/i.test(s)) return null;

  for (const name of CITY_NAMES) {
    const m = cityRe(name).exec(s);
    if (!m) continue;
    const safe = Object.prototype.hasOwnProperty.call(SAFE_CITIES, name);
    const tail = s.slice(m.index + m[0].length).split(/[;|]|\s\/\s/)[0];
    const twin = TWIN_TAIL.test(tail) && !hasCanada;
    if (twin) continue;
    const bareCa = /^\s*,\s*ca\b/i.test(tail) && !code && !provName && !hasCanada; // "Toronto, CA" is Canada, "Vancouver, CA" is not worth guessing
    if (!safe && bareCa) continue;
    const located = hasCanada || !!code || !!provName;
    if (!safe && !located && name !== 'vancouver' && name !== 'waterloo') continue; // Bare "Vancouver" is BC; "London", "Waterloo", "Victoria" need a province.
    const display = CITY_DISPLAY[name] || name.replace(/(^|[\s-])([a-zà-ÿ])/g, (_, a, b) => a + b.toUpperCase());
    return { city: display, province: code || PROV_NAME_CODE[provName] || ALL_CITIES[name] };
  }
  if (code && (hasCanada || /,\s*(ON|BC|AB|QC)\b/.test(s))) return { city: PROVINCES[code], province: code };
  if (provName) return { city: provName.replace(/\b[a-zà-ÿ]/g, c => c.toUpperCase()), province: PROV_NAME_CODE[provName] };
  if (hasCanada) return { city: /remote|anywhere|home|hybrid|virtual/i.test(s) ? 'Remote (Canada)' : 'Canada', province: null };
  return null;
}

const isGeneric = p => p.city === 'Canada' || p.city === 'Remote (Canada)' || Object.values(PROVINCES).some(v => v.toLowerCase() === String(p.city).toLowerCase());

/** All location strings of a posting -> the Canadian places found (deduped), [] when none is in Canada. */
export function canadianPlaces(locations) {
  const out = [];
  const seen = new Set();
  for (const raw of locations) {
    // "Toronto, Canada; Vancouver, Canada" and "Toronto / Montreal" hold several places in one string.
    const parts = String(raw ?? '').split(/;|\||\s\/\s|\band\b(?=\s+[A-Z])/);
    const candidates = parts.length > 1 ? [String(raw ?? ''), ...parts] : [String(raw ?? '')];
    for (const p of candidates) {
      const place = canadianPlace(p);
      if (!place) continue;
      const key = `${place.city}|${place.province}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(place);
    }
  }
  // A concrete place beats the generic "Canada" when both are present.
  const concrete = out.filter(p => !isGeneric(p));
  return concrete.length ? concrete : out;
}

export const isOttawaArea = places => places.some(p => OTTAWA_AREA.has(String(p.city).toLowerCase()) || /^(ottawa|kanata|gatineau)/i.test(p.city));

/* ------------------------------------------------------------------- title */

const STRONG = [
  /\binterns?\b/i, /\binternships?\b/i, /\bco-?\s?ops?\b/i, /\bstagiaires?\b/i, /^stage\b|\bstage (en|de|d['’])\b/i,
  /\bnew[- ]?grads?\b/i, /\bnew graduates?\b/i, /\bgraduates?\b(?!\s+(degree|school|studies))/i, /\bgrad\b/i, /\bstudents?\b/i,
  /\bsummer analyst\b/i, /\b(summer|winter|fall|spring|autumn)\s+(20(2[5-9]))\b/i, /\b20(2[5-9])\s+(summer|winter|fall|spring)\b/i,
  /\bcampus\b/i, /\buniversity\b/i, /\bearly[- ](career|talent)\b/i, /\bemerging talent\b/i, /\brotational\b/i, /\bplacement\b/i,
  /\bundergrad(uate)?s?\b/i,
];
const ROLE_NOUN = '(software|engineer|developer|analyst|designer|consultant|scientist|researcher|product manager|program manager|data|machine learning|security|qa|test|sre|devops|backend|front[- ]?end|full[- ]?stack|ux|ui)';
const JUNIOR = [
  /\bjunior\b/i, /\bjr\.?(?=[\s,])/i, /\bentry[- ]level\b/i,
  new RegExp(`\\bassociate\\s+(?:[\\w/&.]+\\s+){0,2}?${ROLE_NOUN}\\b`, 'i'),
  new RegExp(`\\b${ROLE_NOUN}\\s+associate\\b`, 'i'),
  // "Software Engineer I" is the entry rung of a levelled ladder. Upper case only: "Engineer i" is not a level.
  /\b(Engineer|Developer|Scientist|SWE|SDE)\s+(I|1)(?![\w-])(?!\s*\/\s*(II|2))/,
];
// Not early-career whatever else the title says.
const SENIOR = /\b(senior|sr\.?|staff|principal|lead|director|head of|vp|vice president|chief|distinguished|fellow|architect|president|svp|evp|partner)\b/i;
const SENIOR_WEAK_ONLY = /\b(manager|supervisor|specialist ii|ii|iii|iv)\b/i; // blocks Junior/Associate titles, not Intern titles
// Staff who run intern/co-op/campus programmes, and student-facing (not student) jobs.
const PROGRAMME_STAFF = /\b(recruit(er|ers|ing|ment)|sourcer|talent|relations|partnerships?|coordinator|programs?|programme|ambassador|experience|success|services?|support|life|affairs|advisor|counsel+or|loan|records?|information|housing|enrol+ment|admissions?|outreach|engagement|marketing|owner)\b/i;
const STUDENT_FACING = /\bstudent\s+(success|services?|support|life|affairs|advisor|experience|data|information|loan|record|engagement|housing|enrol+ment|admissions?|outreach|owner|health|care|facing|accounts?|ops|operations|conduct|achievement|advocate|educat)/i;

function hasStrong(t) { return STRONG.some(re => re.test(t)); }
function hasJunior(t) { return JUNIOR.some(re => re.test(t)); }

/**
 * Title -> { type } when it marks a student / early-career role, else null.
 * type: "Co-op/Intern" | "New grad" | "Junior".
 */
export function classifyTitle(title) {
  const t = String(title ?? '').replace(/\s+/g, ' ').trim();
  if (!t) return null;
  const strong = hasStrong(t);
  const junior = !strong && hasJunior(t);
  if (!strong && !junior) return null;
  if (SENIOR.test(t) && !/\b(intern|internship|co-?op|stagiaire|student)\b/i.test(t)) return null;
  if (/\b(senior|sr\.?|staff|principal|director|head of|vp|vice president|chief)\b/i.test(t)) return null;
  if (junior && SENIOR_WEAK_ONLY.test(t.replace(/\bassociate (product|program|project) manager\b/i, 'associate pm'))) return null;
  if (strong) {
    if (STUDENT_FACING.test(t)) return null;
    // "University Recruiter", "Co-op Program Manager", "Campus Marketing Lead" run programmes: they are not student roles.
    const onlyWeakStrong = !STRONG.slice(0, 5).some(re => re.test(t)) && !/\b(new[- ]?grad|new graduate|graduate|grad|students?|undergrad|rotational)/i.test(t);
    if (onlyWeakStrong && PROGRAMME_STAFF.test(t)) return null;
    if (/\b(intern|internship|co-?op|student|campus|university|graduate|grad)\b/i.test(t) && /\b(recruit(er|ers|ing|ment)|sourcer|talent acquisition|programs? (manager|lead|coordinator|owner)|programme (manager|lead|coordinator)|program manager|coordinator)\b/i.test(t) && !/\b(intern|co-?op|student)s?\s*,?\s*(program|programme)?\s*$/i.test(t) && /\b(recruit|sourcer|talent acquisition|program manager|programs? (manager|lead|owner)|coordinator)/i.test(t)) return null;
  }
  // Interns who study something are still interns: "Graduate Student Researcher Intern" -> Co-op/Intern.
  if (/\b(interns?|internships?|co-?\s?ops?|stagiaires?|students?|summer analyst|placement|undergrad(uate)?s?)\b/i.test(t) || /^stage\b|\bstage (en|de|d['’])\b/i.test(t)) return { type: 'Co-op/Intern' };
  if (/\b(summer|winter|fall|spring|autumn)\s+20(2[5-9])\b|\b20(2[5-9])\s+(summer|winter|fall|spring)\b/i.test(t) && !/\bgrad/i.test(t)) return { type: 'Co-op/Intern' };
  if (strong) return { type: 'New grad' };
  return { type: 'Junior' };
}

/* ------------------------------------------------------------------- field */

const HARDWARE = /\b(hardware|electrical|electronics?|firmware|embedded|asic|fpga|rtl|vlsi|silicon|chip|circuit|pcb|mechanical|mechatronics?|robotics?|photonics?|optical|optics|semiconductor|analog|rf|antenna|dsp|soc|manufacturing|power electronics|design verification|physical design|dft|layout|signal integrity|thermal|aerospace|avionics|propulsion|structures?|systems? integration|field applications|test engineer(ing)?|process engineer|reliability|mems|packaging|metrology|lithography|wafer|cleanroom|battery|powertrain|automotive|civil|industrial engineer|quantum hardware|cryo|lidar|radar|satellite)\b/i;
const DATA_AI = /\b(machine learning|ml|ai|a\.i\.|artificial intelligence|data scien(ce|tist)|data engineer(ing)?|data analy(st|tics)|analytics|deep learning|nlp|computer vision|llm|genai|generative|research (scientist|engineer)|applied scientist|applied research|data|business intelligence|bi|statistic(s|ian)|quantitative research|mlops|perception|autonomy|reinforcement|neural|speech|vision)\b/i;
const SOFTWARE = /\b(software|developer|swe|sde|sdet|programmer|front[- ]?end|back[- ]?end|full[- ]?stack|web|mobile|ios|android|devops|sre|site reliability|platform|infrastructure|cloud|security|cyber|cybersecurity|qa|quality assurance|test automation|application|systems? (engineer|developer|administrator|analyst)|network|information technology|it\b|technical|computer science|solutions? (engineer|architect)|support engineer|production engineer|game|unreal|unity|graphics|compiler|kernel|blockchain|smart contract|crypto engineer|engineering|engineer|developer experience|dev)\b/i;
const PRODUCT_DESIGN = /\b(product (manager|management|design|designer|owner|operations|analyst|marketing)|designer|design|ux|ui|user (experience|research|interface)|researcher|creative|graphic|motion|brand design|industrial design|architecture|apm|program(me)? manager|product)\b/i;
const BUSINESS = /\b(bdr|sdr|financ(e|ial)|account(ing|ant|s)?|audit|tax|treasury|investment|investor|trading|trader|quant|risk|actuar(y|ial)|underwriting|credit|compliance|aml|fraud|legal|counsel|paralegal|marketing|sales|business|bd|biz dev|partnerships?|growth|revenue|strategy|consult(ing|ant)|operations|ops|people|hr|human resources|talent|recruit(ing|er)|communications?|content|social media|brand|customer|support|success|supply chain|procurement|logistics|administration|administrative|coordinator|analyst|associate|payments|lending|banking|wealth|portfolio|equity|research analyst|market|commercial|pricing|policy|government|public affairs|events?|community|education|training|enablement|operations)\b/i;

/** Title (+ optional department/team text) -> one of the field names used in the lists. */
const AI_EMPLOYER = /^(cohere|anthropic|openai|waabi|perplexity|scale ai|deepgram|elevenlabs|sierra|decagon|harvey|cognition|glean|midjourney|stability ai|together ai|cerebras|tenstorrent|georgian|mistral|mila|vector institute|layer 6|borealis ai|character\.ai|abridge|modal|anyscale)\b/i;

export function classifyField(title, dept = '', company = '') {
  const t = String(title ?? '');
  const d = String(dept ?? '');
  const both = `${t} ${d}`;
  const titleOnly = t.replace(/\b(d[e\u00e9]velopp\w*|logiciels?|informatique)\b/gi, 'software').replace(/\b(donn[e\u00e9]es)\b/gi, 'data').replace(/\bing[e\u00e9]nieur(e)?\b/gi, 'engineer').replace(/\bquantitative\b/gi, 'quant').replace(/\b(intern(ship)?|co-?op|student|new grad|graduate|junior|associate|summer|winter|fall|spring|20\d\d|early career|stagiaire)\b/gi, ' ');
  if (/\bproduct (manager|management|owner)\b/i.test(titleOnly) && !/\bengineer/i.test(titleOnly)) return 'Product/Design';
  // "Research Internship" at an AI lab is machine-learning research; at a bank it is something else.
  if (AI_EMPLOYER.test(String(company)) && /\bresearch\b/i.test(titleOnly) && !/\b(sales|marketing|policy|finance|legal|people|recruit)\b/i.test(titleOnly)) return 'Data/AI';
  // Software wins over hardware words that are really employer or product nouns ("Software Engineer, Hardware Systems" stays Hardware).
  if (/\b(firmware|embedded|hardware|electrical|electronics?|asic|fpga|rtl|vlsi|silicon|mechanical|mechatronics?|photonics?|optics|semiconductor|analog|antenna|circuit|pcb|aerospace|avionics|propulsion|mems|wafer|lidar|radar|mat[e\u00e9]riel|industriali[sz]ation|manufacturing)\b/i.test(titleOnly)) return 'Hardware/Electrical';
  if (/\b(machine learning|ml|ai|artificial intelligence|data scien(ce|tist)|data engineer(ing)?|data analy(st|tics)|analytics|deep learning|nlp|computer vision|llm|genai|research (scientist|engineer)|applied scientist|mlops|business intelligence|applied research|world models?|data)\b/i.test(titleOnly)) {
    if (!/\b(sales|marketing|customer|finance|financial|account|legal|people|recruit)\b/i.test(titleOnly) || /\b(machine learning|ai|data scien|data engineer|llm|applied research|world models?)\b/i.test(titleOnly)) return 'Data/AI';
  }
  if (/\b(software|developer|swe|sde|sdet|programmer|front[- ]?end|back[- ]?end|full[- ]?stack|mobile|ios|android|devops|sre|site reliability|cloud|cyber|cybersecurity|security|qa|quality assurance|test automation|platform|infrastructure|network|game (developer|engineer|programmer|designer)|compiler|kernel|graphics|blockchain)\b/i.test(titleOnly) && !/\b(sales|account executive|customer success|marketing|recruit|finance|legal)\b/i.test(titleOnly)) return 'Software';
  if (/\b(product (manager|management|design|designer|owner|operations|analyst|marketing)|designer|design|ux|ui|user (experience|research|interface)|user researcher|creative|graphic|motion|brand design|industrial design|apm|product)\b/i.test(titleOnly)) {
    if (!/\b(product marketing|sales|account|finance)\b/i.test(titleOnly)) return 'Product/Design';
  }
  if (BUSINESS.test(titleOnly) && !/\bengineer(ing)?\b/i.test(titleOnly)) return 'Business/Finance/Ops';
  if (/\b(engineer(ing)?|technical|it|computer|systems?|data|science)\b/i.test(titleOnly)) {
    if (HARDWARE.test(titleOnly)) return 'Hardware/Electrical';
    return 'Software';
  }
  if (BUSINESS.test(both)) return 'Business/Finance/Ops';
  if (HARDWARE.test(both)) return 'Hardware/Electrical';
  return 'Other';
}

/* -------------------------------------------------------------------- term */

const MONTHS = { jan: 0, january: 0, feb: 1, february: 1, mar: 2, march: 2, apr: 3, april: 3, may: 4, jun: 5, june: 5, jul: 6, july: 6, aug: 7, august: 7, sep: 8, sept: 8, september: 8, oct: 9, october: 9, nov: 10, november: 10, dec: 11, december: 11 };
const seasonOfMonth = m => (m <= 3 ? 'Winter' : m <= 7 ? 'Summer' : 'Fall');

/** "Summer 2027", "Winter 2027" ... from the title (and location text) when it says so, else null. */
export function extractTerm(text) {
  const s = String(text ?? '');
  let m = s.match(/(?<![a-zà-ÿ])(summer|winter|fall|spring|autumn|été|hiver|automne|printemps)(?![a-zà-ÿ])[\s,'’-]*((?:20)?\d\d)\b/i);
  if (m) {
    const y = m[2].length === 2 ? `20${m[2]}` : m[2];
    return `${seasonName(m[1])} ${y}`;
  }
  m = s.match(/\b(20\d\d)\s+(summer|winter|fall|spring|autumn)\b/i);
  if (m) return `${seasonName(m[2])} ${m[1]}`;
  m = s.match(/\b(summer|winter|fall|spring|autumn)\b[^0-9]{0,12}\b(20\d\d)\b/i);
  if (m) return `${seasonName(m[1])} ${m[2]}`;
  m = s.match(/\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s*(?:[-–—]|to)?\s*(?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s*)?(20\d\d)\b/i);
  if (m) return `${seasonOfMonth(MONTHS[m[1].toLowerCase().replace(/\.$/, '')])} ${m[2]}`;
  // "Summer Intern" / "Winter co-op" with no year.
  m = s.match(/\b(summer|winter|fall)\b\s+(intern|co-?op|student|analyst|internship)/i);
  if (m) return seasonName(m[1]);
  return null;
}
function seasonName(w) {
  const x = w.toLowerCase();
  if (x === 'été') return 'Summer';
  if (x === 'hiver') return 'Winter';
  if (x === 'automne' || x === 'autumn') return 'Fall';
  if (x === 'printemps') return 'Spring';
  return x[0].toUpperCase() + x.slice(1);
}
