/* Route plan stand-up matching (Clifford, Dec 12 2026): match each Cortex driver name to the DA NAME rows of the station's
   Google Sign-Out Sheet (TODAY tab) and read that row's STAND UP TIME. Pure functions, no I/O.
   Deterministic and conservative: a name is matched only when exactly one sheet row (or several rows with the same time) fits,
   and a sheet row is never given to two different drivers. Anything uncertain stays unmatched -> the post shows '*'.
   Rows whose STAND UP TIME cell is blank are kept (blank: true) so a driver found with no time is reported as "blank", not guessed. */
'use strict';

const SUFFIX = ['jr', 'sr', 'ii', 'iii', 'iv', 'v'];
const PLACEHOLDER = /^(extra|extras|bag+\?*|keys?\??|open|\?+|n\/a|none)$/i;
// Nickname groups (first names). A name can be in several groups (chris = christopher / christian).
const NICK_GROUPS = [
  ['michael', 'mike', 'mikey'], ['christopher', 'chris', 'topher'], ['christian', 'chris'], ['anthony', 'tony', 'antony'],
  ['william', 'will', 'bill', 'billy', 'liam'], ['robert', 'rob', 'bob', 'bobby'], ['richard', 'rick', 'ricky', 'rich'],
  ['james', 'jim', 'jimmy', 'jamie'], ['john', 'johnny', 'jack'], ['jonathan', 'jonathon', 'jon', 'johnathan', 'johnathon'],
  ['joseph', 'joe', 'joey'], ['matthew', 'matt', 'matty'], ['nicholas', 'nick', 'nicky'], ['daniel', 'dan', 'danny'],
  ['david', 'dave', 'davey'], ['thomas', 'tom', 'tommy'], ['steven', 'stephen', 'steve'], ['edward', 'ed', 'eddie', 'ted'],
  ['charles', 'chuck', 'charlie'], ['benjamin', 'ben', 'benny'], ['samuel', 'sam', 'sammy'], ['alexander', 'alex'],
  ['andrew', 'andy', 'drew'], ['gregory', 'greg'], ['kenneth', 'ken', 'kenny'], ['ronald', 'ron', 'ronnie'], ['raymond', 'ray'],
  ['patrick', 'pat'], ['timothy', 'tim', 'timmy'], ['philip', 'phillip', 'phil'], ['vincent', 'vince'], ['joshua', 'josh'],
  ['nathan', 'nate'], ['nathaniel', 'nathan', 'nate'], ['zachary', 'zach', 'zack'], ['jacob', 'jake'], ['gabriel', 'gabe'],
  ['antonio', 'tony'], ['frederick', 'fred', 'freddy', 'freddie'], ['jeffrey', 'jeffery', 'jeff', 'geoffrey'],
  ['gerald', 'jerry'], ['lawrence', 'larry'], ['douglas', 'doug'], ['peter', 'pete'], ['donald', 'don', 'donnie'],
  ['katherine', 'katelyn', 'katelynn', 'kathryn', 'catherine', 'kate', 'katie', 'kat', 'kati', 'cathy'], ['kathleen', 'kathy', 'kate'],
  ['katiushka', 'kati', 'katia', 'kat'], ['jennifer', 'jen', 'jenny'], ['jessica', 'jess'], ['elizabeth', 'liz', 'beth', 'lizzy'],
  ['samantha', 'sam', 'sammy'], ['patricia', 'pat', 'patty', 'trish'], ['deborah', 'deb', 'debbie'], ['susan', 'sue', 'susie'],
  ['victoria', 'vicki', 'vicky'], ['abigail', 'abby'], ['amanda', 'mandy'], ['alexandra', 'alex'], ['christina', 'christine', 'chris', 'tina'],
  ['rebecca', 'becky'], ['brianne', 'bree', 'bri', 'brianna'], ['brianna', 'bri', 'bree'], ['abraham', 'abe'],
  ['theodore', 'ted', 'teddy', 'theo'], ['mitchell', 'mitch'], ['russell', 'russ'], ['wesley', 'wes'], ['leonard', 'leo'], ['clifford', 'cliff']
];
const NICK = {};
NICK_GROUPS.forEach(g => g.forEach(n => { NICK[n] = Array.from(new Set((NICK[n] || []).concat(g))); }));

function tokens(n) {
  return String(n || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/['\u2019\u0060]/g, '')
    .replace(/[^a-z]+/g, ' ').trim().split(/\s+/).filter(Boolean);
}
function levenshtein(a, b) {
  if (a === b) return 0; if (!a) return b.length; if (!b) return a.length;
  let prev = []; for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = a[i - 1] === b[j - 1] ? prev[j - 1] : 1 + Math.min(prev[j - 1], prev[j], cur[j - 1]);
    prev = cur;
  }
  return prev[b.length];
}
// First names: equal, nicknames of each other, or one a short form / prefix of the other (Jon / Jonathon, Kat / Katelynn), 3+ letters.
function firstScore(a, b) {
  if (!a || !b) return 0;
  if (a === b) return 3;
  if ((NICK[a] && NICK[a].indexOf(b) >= 0) || (NICK[b] && NICK[b].indexOf(a) >= 0)) return 2;
  const s = a.length < b.length ? a : b, l = a.length < b.length ? b : a;
  if (s.length >= 3 && l.indexOf(s) === 0) return 2;
  return 0;
}
// Like firstScore, plus a one-letter typo for names of 5+ letters (lowest tier).
function firstLoose(a, b) { const s = firstScore(a, b); if (s) return s; return a && b && a[0] === b[0] && Math.min(a.length, b.length) >= 5 && levenshtein(a, b) <= 2 ? 1 : 0;   }   // e.g. Nevaeh / Neveah
function suffixOf(t) { const l = t[t.length - 1]; return SUFFIX.indexOf(l) >= 0 ? l : ''; }
function surnames(t) { const u = t.slice(1); return suffixOf(t) ? u.slice(0, -1) : u; }
// Surname agreement between Cortex tokens d and sheet tokens s:
//  3 = same last token, or one side's whole surname list equals the other's (hyphen / spacing variants)
//  2 = the sheet's last name is one of the Cortex surnames (Cortex adds a middle name or second surname), or vice versa
//  1 = one-letter typo on the last name (5+ letters)
function lastScore(d, s) {
  const D = surnames(d), S = surnames(s);
  if (!D.length || !S.length) return 0;
  const dl = D[D.length - 1], sl = S[S.length - 1];
  if (dl === sl) return 3;
  if (D.join('') === S.join('')) return 3;
  if (D.indexOf(sl) >= 0 || S.indexOf(dl) >= 0) return 2;
  if (Math.min(dl.length, sl.length) >= 5 && levenshtein(dl, sl) <= 1) return 1;
  return 0;
}

/* Parse the TODAY tab rows (array of arrays, as parseCsv gives). Keeps rows with a blank STAND UP TIME (blank: true).
   Stops at the second table (its own DA NAME header). Splits "A / B" cells into two names. */
function parseSignoutRows(rows) {
  if (!rows || !rows.length) return null;
  const norm = x => String(x || '').replace(/\s+/g, ' ').trim().toUpperCase();
  let hr = -1;
  for (let r = 0; r < Math.min(6, rows.length); r++) if (rows[r].some(x => /STAND UP TIME/i.test(x))) { hr = r; break; }
  if (hr < 0) return null;
  const h = rows[hr].map(norm), cn = h.findIndex(x => x.indexOf('DA NAME') === 0), cs = h.findIndex(x => x.indexOf('STAND UP TIME') === 0), cw = h.findIndex(x => x.indexOf('WAVE TIME') === 0);
  if (cn < 0 || cs < 0) return null;
  const out = [];
  for (let i = hr + 1; i < rows.length; i++) {
    const row = rows[i] || [], name = String(row[cn] || '').trim();
    if (row.some(x => norm(x) === 'DA NAME')) break;
    if (!name || PLACEHOLDER.test(name.replace(/\s+/g, ''))) continue;
    const su = String(row[cs] || '').replace(/\s+/g, ' ').trim();
    const hasTime = /\d{1,2}:\d{2}/.test(su);
    name.split(/\s*[\/&]\s*|\s+and\s+/i).map(x => x.trim()).filter(Boolean).forEach(n => {
      if (!tokens(n).length) return;
      out.push({ name: n, standup: hasTime ? su : null, blank: !hasTime, wave: cw >= 0 ? String(row[cw] || '').replace(/\s+/g, ' ').trim() : '', row: i + 1 });
    });
  }
  return out;
}

/* Match Cortex driver names to sign-out rows.
   drivers: [{ key, name }] (key = route code or any unique id); rows: parseSignoutRows() output; otherNames: { name: [alt, ...] } optional.
   Returns { [key]: { status: 'matched'|'blank'|'ambiguous'|'unmatched', standup, sheetName, by } } */
function matchStandups(drivers, rows, otherNames) {
  otherNames = otherNames || {};
  const res = {};
  const R = (rows || []).map((r, i) => ({ r, i, tok: tokens(r.name) })).filter(x => x.tok.length);
  drivers.forEach(d => { res[d.key] = { status: 'unmatched', standup: null, sheetName: null, by: null }; });
  const D = drivers.filter(d => d.name && String(d.name).indexOf(' + ') < 0 && tokens(d.name).length)
    .map(d => ({ key: d.key, name: d.name, tok: tokens(d.name), alts: (otherNames[d.name] || []).map(tokens).filter(t => t.length) }));
  const cands = {};                                   // key -> [{ i, tier, score, by }]
  const add = (key, i, tier, score, by) => { (cands[key] = cands[key] || []).push({ i, tier, score, by }); };
  const pairScore = (dt, st) => {
    const ls = lastScore(dt, st); if (!ls) return null;
    const fs = ls === 1 ? firstScore(dt[0], st[0]) : firstLoose(dt[0], st[0]);
    if (!fs) return null;
    if (ls === 1 && fs < 3) return null;              // a typo on the last name needs the exact first name
    const sd = suffixOf(dt), ss = suffixOf(st);
    if (sd && ss && sd !== ss) return null;            // Jr vs Sr: different people
    const tier = ls === 3 && fs === 3 && sd === ss ? 0 : (ls >= 2 && fs >= 2 ? 1 : 2);
    return { tier, score: ls + fs, by: tier === 0 ? 'name' : ls === 2 ? 'middle name / second surname' : fs === 2 ? 'nickname / short first name' : 'spelling' };
  };
  D.forEach(d => R.forEach(x => {
    let best = null;
    [d.tok].concat(d.alts).forEach((dt, k) => { const p = pairScore(dt, x.tok); if (p && (!best || p.tier < best.tier || (p.tier === best.tier && p.score > best.score))) best = Object.assign({}, p, k ? { by: 'scorecard other name' } : {}); });
    if (best) add(d.key, x.i, best.tier, best.score, best.by);
  }));
  // Tier 3: first-name initial + last name ("J Smith"), or a sheet entry with the first name only.
  D.forEach(d => R.forEach(x => {
    if ((cands[d.key] || []).some(c => c.i === x.i)) return;
    if (x.tok.length === 1) { if (firstScore(d.tok[0], x.tok[0])) add(d.key, x.i, 3, 1, 'first name only'); return; }
    const sl = x.tok[x.tok.length - 1];
    if (x.tok[0].length === 1 && x.tok[0] === d.tok[0].charAt(0) && surnames(d.tok).indexOf(sl) >= 0) add(d.key, x.i, 3, 1, 'first initial + last');
    else if (d.tok.length >= 2 && d.tok[0].length === 1 && d.tok[0] === x.tok[0].charAt(0) && surnames(x.tok).indexOf(d.tok[d.tok.length - 1]) >= 0) add(d.key, x.i, 3, 1, 'first initial + last');
  }));

  const assigned = {}, rowOwner = {};                 // key -> candidate rows ; row index -> driver name that owns it
  const timeOf = x => x.r.blank ? '' : String(x.r.standup).toUpperCase().replace(/\s+/g, ' ');
  for (let tier = 0; tier <= 3; tier++) {
    const open = D.filter(d => !assigned[d.key]);
    const opts = {};
    open.forEach(d => {
      let cs = (cands[d.key] || []).filter(c => c.tier === tier && (!rowOwner[c.i] || rowOwner[c.i] === d.name));
      if (!cs.length) return;
      const top = Math.max.apply(null, cs.map(c => c.score));
      opts[d.key] = cs.filter(c => c.score === top);
    });
    const claims = {};                                // row -> set of driver names claiming it at this tier
    Object.keys(opts).forEach(k => { const nm = D.find(d => d.key === k).name; opts[k].forEach(c => { (claims[c.i] = claims[c.i] || new Set()).add(nm); }); });
    Object.keys(opts).forEach(k => {
      const d = D.find(x => x.key === k);
      const cs = opts[k].filter(c => Array.from(claims[c.i]).every(n => n === d.name));
      if (!cs.length) { res[k] = { status: 'ambiguous', standup: null, sheetName: null, by: 'row claimed by another driver' }; return; }
      const times = Array.from(new Set(cs.map(c => timeOf(R[c.i]))));
      if (times.length > 1) { res[k] = { status: 'ambiguous', standup: null, sheetName: cs.map(c => R[c.i].r.name).join(' / '), by: 'several rows with different stand-up times' }; assigned[k] = 'amb'; return; }
      assigned[k] = cs; cs.forEach(c => { rowOwner[c.i] = d.name; });
      const x = R[cs[0].i];
      res[k] = times[0] === '' ? { status: 'blank', standup: null, sheetName: x.r.name, by: cs[0].by }
        : { status: 'matched', standup: x.r.standup, sheetName: x.r.name, by: cs[0].by };
    });
  }
  return res;
}

module.exports = { tokens, parseSignoutRows, matchStandups, firstScore, lastScore, NICK };
