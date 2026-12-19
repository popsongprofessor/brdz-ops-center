// @ts-nocheck
/* Route-sheet stamper for the Daily Dispatch Board. Ported from Grok's Van Affinity overlay (tools/van-affinity/src/overlay.js),
   which is the stamp layout Clifford approved: Big Red logo, DRIVER, WAVE, PAD, VAN (#number + name), VIN last 4, a "Big Red Says" line.
   Changes from the original: DII4 12:00 PM = GREEN, and dispatch pad overrides (opts.padOverrides). */
/* VAOverlay: route-sheet PDF -> which route is on which page, and where the driver / van / VIN badge goes.
   Pure logic (no DOM, no network). pdf.js and pdf-lib are passed in by the caller, so the page and the Node tests run the same code. */
/* Untyped on purpose: the same plain-JS code as Grok's overlay, called with the shapes documented above each function. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const BoardStamp: any = (function () {
  'use strict';
  var MARGIN = 18;                       // never put the badge closer than this to the paper edge (pt)
  var SIZES_TOP = [13, 12, 11, 10];      // value font sizes tried first (bigger = easier to read)
  var SIZES_SMALL = [9, 8];

  /* "Big Red Says:" lines, from Clifford (Dec 13 2026), wording exactly as he wrote it. Edit this one list; one is picked at random per stamped page and wrapped to fit the box. */
  var SAYINGS = [
    "Don't do anything I wouldn't do.",
    'Keep it safe out there.',
    "Don't have too much fun.",
    'Buckle your seatbelt.',
    'Watch those speed limits.',
    'Check customer notes.',
    "It's not a race, but keep the pace.",
    'Missorts build character.',
    'Paradise is a state of mind.',
    "Look me in the eyes and tell me you're not having a great day.",
    'The weather could always be worse.',
    "What's on your mind?",
    'Keep the van clean for the next driver.',
    'Thanks for being here today.',
    'You make our team a better team.',
    'If you were late today, do five push-ups. If you were on time today, give yourself five high-fives.',
    'You got that dog in you?',
    "If you think that's a lot of packages, you should see the other guy.",
    'Would you like some more packages, or is this enough?'
  ];
  /* Big Red (bulldog in aviators) as outline art: black strokes only, no fill, to save ink. Traced from the company logo (potrace of the red shapes, Dec 13 2026). viewBox 0 0 700 603. */
  var LOGO = { w: 700, h: 603, d: 'M 163.8 1.5 C 117.5 9.1 76.8 55.3 64.5 114.3 C 59.9 136.4 57.8 155.3 59.8 156.8 C 60.7 157.5 64 159.9 67.2 162 C 70.3 164.2 74.8 168.6 77.2 171.9 L 81.7 177.7 87.9 165.1 C 125.5 89.5 179.5 31.4 226 16.5 C 233.6 14.1 233.8 13.6 228.2 11.2 C 207 2.1 182.7 -1.6 163.8 1.5 M 507.5 1.1 C 493.3 3 464.5 12.4 467.6 14.2 C 468.1 14.5 471 15.5 474 16.5 C 520.6 31.5 574.5 89.5 612 165.1 L 618.3 177.7 623 171.6 C 625.7 168 630.5 163.6 634.6 160.8 C 642.6 155.3 642.3 157.4 638.9 134.3 C 633.8 98.7 626.7 78.7 610.2 54 C 584.3 15 547.5 -3.9 507.5 1.1 M 95.5 16.4 C 54 31.1 25.1 54.1 11 83.5 C -7.1 121.4 -2 167.7 24.7 208.9 L 30.2 217.4 32.1 214.9 C 37.4 207.9 40.5 193.5 45.4 154.4 C 54 85 67.5 52.7 101.3 20.3 C 111.3 10.7 111.3 10.8 95.5 16.4 M 598.7 20.3 C 632.5 52.7 646 85 654.6 154.4 C 659.5 193.5 662.6 207.9 667.9 214.9 L 669.8 217.4 675.3 208.9 C 721.8 137.3 701.1 60.6 625.7 25 C 616.7 20.7 593.3 12 590.9 12 C 590.4 12 593.9 15.7 598.7 20.3 M 249.5 23.6 C 225.2 27.7 203.1 39.7 175.3 63.8 C 158.1 78.7 130.5 115.1 112.2 147 C 99.4 169.4 81.4 207.7 82.9 209.3 C 83.3 209.7 88.1 209.9 93.5 209.8 L 103.3 209.5 104.7 202.5 C 111.7 167.9 139.4 144 180 137.4 C 185.9 136.5 514.1 136.5 520 137.4 C 559.6 143.9 587.3 167.1 594.6 199.8 C 595.5 204.1 596.4 208.1 596.6 208.8 C 597 210.1 616.5 210.6 617.3 209.3 C 617.8 208.4 608.7 187.2 601.7 173 C 581.5 132 547.2 83.3 524.7 63.8 C 489.6 33.3 463.8 22 428.9 22 C 410 22 409.5 22.3 418.8 27.9 C 439.6 40.4 459.7 60.2 469.6 78 L 472.1 82.5 469.4 79 C 452.4 57.3 424.9 38.3 397.5 29.1 L 388.5 26.1 375 28 C 357.7 30.5 342.1 30.5 324.5 28 C 306.6 25.4 306.8 25.4 295.8 29.1 C 268.1 38.3 241.1 56.7 225.8 76.9 C 220.2 84.3 219.7 84.3 224.2 76.8 C 235 58.9 250.9 43 270.7 30.4 C 275.7 27.1 280.7 24 281.7 23.3 C 284.3 21.6 260 21.8 249.5 23.6 M 182.6 150.1 C 148.4 155.1 125.9 173.4 117.8 202.9 C 115 213.1 114.7 241.6 117.4 256 C 124.7 296.1 145 318.1 177.2 320.6 C 234.3 325 305.1 260 305.3 203 C 305.5 169.3 287.9 153.8 245.3 150.1 C 231.4 148.8 191.1 148.9 182.6 150.1 M 453.5 150.1 C 411.8 154.1 394.5 169.7 394.7 203 C 394.9 260 465.7 325 522.8 320.6 C 562.5 317.6 584.4 284.8 584.4 228.5 C 584.3 186 567.1 162.6 528.3 152.3 C 517.4 149.4 473.5 148.1 453.5 150.1 M 298 154.1 C 303 158.1 311.3 168.3 312.5 172 C 313.1 173.7 313.7 173.5 319.4 169.6 C 337.2 157.4 362.8 157.4 380.6 169.6 C 386.3 173.5 386.9 173.7 387.5 172 C 388.7 168.3 397 158.1 402 154.1 L 407.2 150 350 150 L 292.8 150 298 154.1 M 340.4 174.5 C 325.4 177.7 317.2 186.1 318.5 196.6 C 318.8 199.6 319.2 202 319.3 202 C 319.4 202 323.1 201.3 327.5 200.5 C 332.1 199.7 341.7 199.1 350 199.1 C 358.3 199.1 367.9 199.7 372.5 200.5 C 376.9 201.3 380.6 202 380.7 202 C 380.8 202 381.2 199.6 381.5 196.6 C 383.5 181.1 362.4 169.7 340.4 174.5 M 343.5 211.7 C 333 212.2 318.1 215.2 317.6 216.9 C 317.4 217.8 316.6 221 315.9 224 C 314.5 230.6 310.9 240.3 307.5 247 C 304.4 253.2 304.4 253.4 307.8 251.6 C 329.2 240.6 370.8 240.6 392.3 251.6 C 395.7 253.4 395.7 253.3 392.1 246.2 C 388.6 239.1 385.2 229.3 383.6 221.5 L 382.3 215.5 373.8 213.9 C 365 212.2 352.2 211.3 343.5 211.7 M 77 224 C 75.3 227.2 69.1 250.6 66.9 262.5 C 64.2 276.4 63.2 317.3 64.9 338.5 C 69.1 389.7 79 419.4 105 459 C 119.7 481.4 127.6 494.4 136.8 511.2 L 143.7 524 144.8 520.2 C 149 506 150.7 488.8 152.5 442.8 C 154.6 387.5 157.5 364.5 165.1 342 C 166.7 336.9 168 332.7 167.8 332.6 C 167.6 332.4 165 331.8 161.9 331.1 C 126.9 323.6 105.2 288.5 102.4 234.9 L 101.7 222 89.9 222 C 79.2 222 78 222.2 77 224 M 597.6 234.9 C 594.8 287.9 574.7 321.3 539.8 330.6 C 531.4 332.9 531.7 332.3 535.1 342.3 C 542.5 364.4 545.4 387.8 547.5 442.3 C 549.1 483 550 494.9 553 510 C 556 525.7 555.8 525.6 561.9 513.9 C 569.2 499.7 580.7 480.8 595 459 C 626.7 410.8 637.1 369.8 635.7 299 C 635.2 270.9 634 262.4 627.5 238.7 C 622.5 220.5 624.1 222 610.1 222 L 598.3 222 597.6 234.9 M 336.5 256.7 C 322.2 258.9 307.5 264.7 301.4 270.5 C 296.5 275.1 297.1 275.4 307.6 273.6 C 331.6 269.4 341 274.7 341 292.5 C 341 317 314.9 326.5 308.4 304.3 C 306.7 298.4 305.4 298.3 303 304 C 300.4 310.3 303.3 314.3 317.3 323.8 C 332.6 334.2 339.1 341.6 341.4 351.3 C 342 354 342.1 354 350 354 C 357.9 354 358 354 358.6 351.3 C 360.9 341.6 367.4 334.2 382.7 323.8 C 396.7 314.3 399.6 310.3 397 304 C 394.6 298.3 393.3 298.4 391.6 304.3 C 385.1 326.5 359 317 359 292.5 C 359 274.7 368.4 269.4 392.4 273.6 C 402.9 275.4 403.5 275.1 398.6 270.5 C 387.9 260.5 356.6 253.5 336.5 256.7 M 276.8 288.9 C 251.5 314.5 219.5 331 190.1 333.6 L 181.8 334.3 180 338.6 C 171.4 358.6 167.7 384.8 165.5 441.1 C 163.5 493.4 162.6 502.1 156.7 525 C 149.2 554.5 154.4 587 168.1 597 C 179.6 605.3 197.6 601.4 205.2 589 C 213.4 575.6 229.2 492.6 231 453.5 C 231.5 442.5 232.5 432.3 233.4 429.2 C 242.9 395.1 280.7 363.8 322 355.9 C 330 354.4 329.5 354.9 327.1 350.3 C 324.7 345.5 319.7 340.9 309.5 334 C 293.8 323.4 289.6 317.8 289.6 307.5 C 289.7 301 291.8 295.6 296.3 290.8 L 298.7 288.2 294.4 287.1 C 291.7 286.4 289.3 284.9 287.8 283.1 L 285.5 280.1 276.8 288.9 M 412.1 283 C 410.7 285 408.5 286.4 405.6 287.1 L 401.3 288.2 403.7 290.8 C 408.2 295.6 410.3 301 410.4 307.5 C 410.4 317.8 406.2 323.4 390.5 334 C 380.3 340.9 375.3 345.5 372.9 350.3 C 370.5 354.9 370 354.4 378 355.9 C 419.3 363.8 457.1 395.1 466.6 429.2 C 467.5 432.3 468.5 442.5 469 453.5 C 470.8 492.6 486.6 575.6 494.8 589 C 502.4 601.4 520.4 605.3 531.9 597 C 545.7 587 550.8 554.4 543.2 525 C 537.5 502.7 536.3 490 534 430 C 532.3 385 528.1 357.3 520 338.6 L 518.2 334.3 509.9 333.6 C 480.5 331 448.8 314.7 423.1 288.9 L 414.3 280.1 412.1 283 M 314.2 285.7 C 313.3 286 313.7 286.9 315.5 288.7 C 316.9 290.1 318.8 294 319.8 297.3 C 320.8 300.6 322.1 303.5 322.8 303.8 C 326.4 305 330 289.4 326.8 286.2 C 325.6 285 316.8 284.7 314.2 285.7 M 373.2 286.2 C 370 289.4 373.6 305 377.2 303.8 C 377.9 303.5 379.2 300.6 380.2 297.3 C 381.2 294 383.1 290.1 384.5 288.8 C 386.7 286.6 386.8 286.1 385.4 285.6 C 382.7 284.6 374.5 284.9 373.2 286.2 M 323 368.9 C 284.7 377.4 252.5 404.7 245.4 434.8 C 243.4 443.2 244 468.7 246.5 480 C 253.3 510.6 272.7 536.9 301.4 554.2 C 308 558.1 309.5 558.3 306.3 554.7 C 295.8 543.1 284.7 518.7 281.5 500.1 C 279.4 488.5 279.8 484.9 282 494 C 288.4 520 305.5 544.8 327.9 560.9 L 332.3 564 348.3 564 L 364.4 564 371.7 558.4 C 391.6 543.1 406.5 521.2 413.7 496.5 L 416 488.5 415.5 495.2 C 414.1 513.1 402.7 539.4 389.3 555.8 C 384.8 561.2 386.6 561.2 396.5 555.3 C 426.7 537.8 446.6 511.5 453.5 480 C 456 468.7 456.6 443.2 454.6 434.8 C 448 406.4 417.8 379.6 382 370 C 369.8 366.7 335.7 366.1 323 368.9 M 335.8 394 C 317.9 396.9 302.9 403.6 292 413.7 C 281.7 423.3 281.2 425.1 290.2 420.1 C 308 410.4 325.1 406.6 350 406.6 C 374.9 406.6 392 410.4 409.8 420.1 C 418.8 425.1 418.3 423.3 408 413.7 C 391.5 398.4 360.8 390 335.8 394 M 237.5 510.7 C 233.8 531.6 228.7 555.3 223.8 574 C 217.3 599.1 217.1 600.6 220.2 602.1 C 231.9 607.4 258.1 582.7 268.7 556.6 L 271.9 548.5 266.1 542.5 C 255.4 531.5 248.3 520.9 241.9 506.7 L 239.3 500.8 237.5 510.7 M 460.1 501.8 C 459.6 507.8 445.5 530.1 435.5 540.8 L 428.1 548.6 431.4 556.7 C 441.9 582.7 468.2 607.3 479.8 602.1 C 482.9 600.6 482.8 599.4 475.7 572 C 472.6 560.2 468.3 540.8 466 529 C 461.6 506 460.3 499.7 460.1 501.8' };
  /* Launch pads by wave time (Clifford Dec 13 2026). Waves come in groups of up to 3, 5 minutes apart; 1st/2nd/3rd of a group = names[0..2].
     known: confirmed times (they win over the group position). inferredBlank: a pad that comes only from the group position is NOT printed (listed for Lucy instead). */
  var PAD_RULES = {
    DII5: { names: ['X', 'Y', 'Z'], known: { '11:15 AM': 'X', '11:20 AM': 'Y', '11:25 AM': 'Z', '11:40 AM': 'X', '11:45 AM': 'Y', '11:50 AM': 'Z', '12:05 PM': 'X', '12:10 PM': 'Y' }, inferredBlank: false },
    DII4: { names: ['GREEN', 'ORANGE', 'BLUE'], known: { '12:00 PM': 'GREEN', '12:05 PM': 'ORANGE', '12:10 PM': 'BLUE' }, inferredBlank: true }   // 12:00 green confirmed by Clifford Dec 17 2026
  };
  var OCR_SCALE = 2, OCR_HEADER = 0.32;  // render at 144 dpi; the route heading lives in the top third of the page

  /* ---------- reading a page ---------- */
  function isFin(n) { return typeof n === 'number' && isFinite(n); }
  /* pdf.js text items -> lines, top to bottom, left to right. */
  function linesFromItems(items) {
    var its = [];
    (items || []).forEach(function (it) {
      if (!it || typeof it.str !== 'string' || !it.transform || !it.str.replace(/\s/g, '')) return;
      var h = Math.abs(it.height) || Math.abs(it.transform[3]) || 10;
      its.push({ str: it.str, x: it.transform[4], y: it.transform[5], w: isFin(it.width) ? it.width : it.str.length * h * 0.5, h: h });
    });
    its.sort(function (a, b) { return (b.y - a.y) || (a.x - b.x); });
    var lines = [];
    its.forEach(function (it) {
      var ln = lines.length ? lines[lines.length - 1] : null;
      if (ln && Math.abs(ln.y - it.y) <= Math.max(2.5, it.h * 0.35)) ln.items.push(it); else lines.push({ y: it.y, items: [it] });
    });
    lines.forEach(function (ln) {
      ln.items.sort(function (a, b) { return a.x - b.x; });
      var t = '', prevEnd = null;
      ln.items.forEach(function (it) {
        if (t && prevEnd !== null && it.x - prevEnd > 1 && !/\s$/.test(t) && !/^\s/.test(it.str)) t += ' ';
        t += it.str; prevEnd = it.x + it.w;
      });
      ln.text = t.replace(/\s+/g, ' ').trim();
    });
    return lines;
  }
  var MONTHS = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12 };
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  /* One page's text items -> { blank } or { code, stg, svc, station, date, cycle, wave }. */
  function parsePage(items) {
    var lines = linesFromItems(items);
    if (!lines.length) return { blank: true, lines: 0 };
    var out = { blank: false, lines: lines.length, code: '', stg: '', svc: '', station: '', date: '', cycle: '', wave: '' };
    var top = lines.slice(0, 12), i, m;
    for (i = 0; i < top.length; i++) {
      var t = top[i].text;
      if (!out.stg && /^STG\.[A-Z0-9.\-]+$/i.test(t)) out.stg = t;
      if (!out.code && (m = t.match(/^([A-Z]{1,3}\d{2,4})\s+BRDZ\b\s*\S?\s*(.*)$/) || t.match(/^([A-Z]{1,3}\d{2,4})\s+[A-Z]{3,6}\s*[^\w\s]\s*(.*(?:Parcel|Nursery|Van|Rivian|Route).*)$/i))) { out.code = m[1].toUpperCase(); out.svc = (m[2] || '').trim(); }
      if (!out.station && (m = t.match(/^(DII\d)\b.*?([A-Z]{3})\w*,?\s+([A-Z]{3})\w*\s+(\d{1,2}),?\s+(\d{4})\s*\S?\s*(CYCLE_?\s*\d+)?\s*\S?\s*(\d{1,2}:\d{2}\s*[AP]M)?/i))) {
        out.station = m[1].toUpperCase(); var mo = MONTHS[m[3].toUpperCase()];
        if (mo) out.date = m[5] + '-' + pad2(mo) + '-' + pad2(+m[4]);
        out.cycle = (m[6] || '').replace(/\s+/g, ''); out.wave = (m[7] || '').replace(/\s+/g, ' ');
      }
    }
    return out;
  }
  /* parsed pages -> one entry per page: stamp / skip-blank / no-route. A page with text but no route header continues the previous route. */
  function planPages(parsed) {
    var cur = '', out = [], inCheck = false;
    parsed.forEach(function (p, idx) {
      var e = { page: idx + 1, action: '', code: '', continued: false, stg: p.stg || '', svc: p.svc || '', station: p.station || '', date: p.date || '', cycle: p.cycle || '', wave: p.wave || '', ocr: !!p.ocr };
      if (p.blank) e.action = 'skip-blank';
      else if (p.check) { cur = ''; inCheck = true; e.action = 'check'; e.guess = p.guess || ''; e.why = p.why || ''; }        // text recognition not sure: never stamp
      else if (p.code) { cur = p.code; inCheck = false; e.code = p.code; e.action = 'stamp'; }
      else if (cur) { e.code = cur; e.continued = true; e.action = 'stamp'; }
      else if (inCheck) { e.action = 'check'; e.guess = ''; e.why = 'follows a page whose route could not be read'; }
      else e.action = 'no-route';
      out.push(e);
    });
    return out;
  }

  /* ---------- text recognition (image-only route sheets) ---------- */
  /* OCR read of a route code -> { code, kind: 'exact'|'trim'|'fuzzy'|'free' } against the routes on the list (codes). Tolerates O->0, I/l/|->1, S->5 and spaces. */
  function cleanOcr(s) { return String(s || '').toUpperCase().replace(/[\s.,'"\u2018\u2019\u201C\u201D\-_\u2013\u2014:;()\[\]{}\u00B0*~^]/g, ''); }
  function fixDigits(s) { return s.replace(/O|Q|D/g, '0').replace(/[IL|!]/g, '1').replace(/S/g, '5'); }
  function lev(a, b) { var d = [], i, j; for (i = 0; i <= a.length; i++) { d[i] = [i]; } for (j = 1; j <= b.length; j++) d[0][j] = j; for (i = 1; i <= a.length; i++) for (j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); return d[a.length][b.length]; }
  function matchCode(raw, codes) {
    var t = cleanOcr(raw), best = null; if (t.length < 3) return null;
    (codes || []).forEach(function (V) {
      var m = String(V).match(/^([A-Z]+)(\d+)$/); if (!m || t.length < V.length) return;
      var tail = t.slice(-V.length), junk = t.length - V.length;
      if (tail.slice(0, m[1].length) === m[1] && fixDigits(tail.slice(m[1].length)) === m[2] && junk <= 2 && (!best || V.length > best.code.length)) best = { code: V, kind: junk ? 'trim' : 'exact' };
    });
    if (best) return best;
    var g = t.match(/([A-Z]{1,3})([0-9OQDIL|!S]{2,4})$/), gen = g ? g[1] + fixDigits(g[2]) : t, near = [];
    (codes || []).forEach(function (V) { if (lev(gen, V) === 1 || lev(t, V) === 1) near.push(V); });
    if (near.length === 1) return { code: near[0], kind: 'fuzzy' };
    if (g && /^[A-Z]{1,3}\d{2,4}$/.test(gen) && t === g[0] && /\d.*\d/.test(g[2])) return { code: gen, kind: 'free' };
    return null;
  }
  /* Small header text -> station, date, cycle, wave, service (tolerates DIl4, missing spaces). */
  function parseOcrMeta(lines) {
    var o = { station: '', date: '', cycle: '', wave: '', svc: '' }, m;
    (lines || []).forEach(function (t) {
      if (!o.station && (m = t.match(/\bD[I1L|!][I1L|!]\s?(\d)\b/i))) o.station = 'DII' + m[1];
      if (!o.date && (m = t.match(/\b(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)[A-Z]*\.?[,.]?\s*(\d{1,2})[,.]?\s*(20\d\d)\b/i))) o.date = m[3] + '-' + pad2(MONTHS[m[1].toUpperCase()]) + '-' + pad2(+m[2]);
      if (!o.cycle && (m = t.match(/CYCLE[_\s]?(\d+)/i))) o.cycle = 'CYCLE_' + m[1];
      if (!o.wave && /D[I1L|!][I1L|!]|CYCLE/i.test(t) && (m = t.match(/\b(\d{1,2})[:.](\d{2})\s*([AP])\.?M\b/i))) o.wave = (+m[1]) + ':' + m[2] + ' ' + m[3].toUpperCase() + 'M';
      if (!o.svc && (m = t.match(/\bBRDZ\s*\S?\s*(.+)$/))) o.svc = m[1].replace(/\s+-\s+/g, ' - ').trim();
    });
    return o;
  }
  /* Grayscale render -> ink share and "no-go" rectangles in PDF points (text, rules, logos), so the box lands on blank paper. */
  function inkMap(img, view, cellPt) {
    var w = img.w, h = img.h, g = img.gray, sc = img.scale, cell = Math.max(2, Math.round((cellPt || 3) * sc)), cw = Math.ceil(w / cell), ch = Math.ceil(h / cell), occ = new Uint8Array(cw * ch), ink = 0, x, y;
    for (y = 0; y < h; y++) { var row = y * w, cy = (y / cell | 0) * cw; for (x = 0; x < w; x++) if (g[row + x] < 225) { ink++; occ[cy + (x / cell | 0)] = 1; } }
    var runs = [], open = {};
    for (y = 0; y < ch; y++) {
      var cur = {};
      for (x = 0; x < cw; x++) { if (!occ[y * cw + x]) continue; var x1 = x; while (x1 + 1 < cw && occ[y * cw + x1 + 1]) x1++; var k = x + ':' + x1; cur[k] = open[k] ? (open[k].y1 = y, open[k]) : { x0: x, x1: x1, y0: y, y1: y }; if (!open[k]) runs.push(cur[k]); x = x1; }
      open = cur;
    }
    var v0 = view ? view[0] : 0, top = view ? view[3] : h / sc;
    return { frac: ink / (w * h), rects: runs.map(function (r) { return { x0: v0 + r.x0 * cell / sc, x1: v0 + (r.x1 + 1) * cell / sc, y1: top - r.y0 * cell / sc, y0: top - (r.y1 + 1) * cell / sc }; }) };
  }
  /* Bands of ink rows in the heading area (left half), tall enough to be the big STG / route-code lines. Pixel coords. */
  function tallBands(img, yMax, xMax, minPx) {
    var w = img.w, g = img.gray, bands = [], b = null, gapRows = 0;
    for (var y = 0; y < yMax; y++) {
      var x0 = -1, x1 = -1, n = 0;
      for (var x = 0; x < xMax; x++) if (g[y * w + x] < 140) { n++; if (x0 < 0) x0 = x; x1 = x; }
      if (n >= 2) { if (!b) { b = { y0: y, y1: y, x0: x0, x1: x1 }; bands.push(b); } else { b.y1 = y; b.x0 = Math.min(b.x0, x0); b.x1 = Math.max(b.x1, x1); } gapRows = 0; }
      else if (b && ++gapRows > 2) b = null;
    }
    return bands.filter(function (r) { return r.y1 - r.y0 + 1 >= minPx; });
  }
  /* One image-only page -> parsed page (same shape as parsePage, plus ocr/check/guess/why/conf) and no-go rects.
     eng = { render(pg, pageNo, scale) -> {w,h,scale,gray}, recognize(img, rect, 'block'|'line', whitelist) -> {text, conf, words:[{text,conf,x0,y0,x1,y1}]} } */
  async function ocrReadPage(eng, pg, pageNo, codes) {
    var view = pg.view, img = await eng.render(pg, pageNo, OCR_SCALE), sc = img.scale;
    try {
      var ink = inkMap(img, view, 3);
      if (ink.frac < 0.0004) return { parsed: { blank: true, lines: 0, ocr: true }, occ: [] };
      var hh = Math.min(img.h, Math.round(img.h * OCR_HEADER)), half = Math.round(img.w * 0.5);
      var r1 = await eng.recognize(img, { left: 0, top: 0, width: img.w, height: hh }, 'block');
      var big = [], small = [], BIG = 14 * sc;
      (r1.words || []).forEach(function (w) { if (!String(w.text || '').trim()) return; (w.y1 - w.y0 >= BIG ? big : small).push(w); });
      function group(ws, tol) { var ls = []; ws.slice().sort(function (a, b) { return a.y0 - b.y0; }).forEach(function (w) { var c = (w.y0 + w.y1) / 2, l = ls.filter(function (l) { return Math.abs(l.c - c) < tol; })[0]; if (l) l.w.push(w); else ls.push({ c: c, w: [w] }); }); ls.forEach(function (l) { l.w.sort(function (a, b) { return a.x0 - b.x0; }); }); return ls; }
      var bigLines = group(big, 12 * sc), smallLines = group(small, 4 * sc).map(function (l) { return l.w.map(function (w) { return w.text; }).join(' '); });
      var meta = parseOcrMeta(smallLines), stg = '', cands = [];
      bigLines.forEach(function (l) {
        var t = l.w.map(function (w) { return w.text; }).join(''), conf = l.w.reduce(function (a, w) { return a + (w.conf || 0); }, 0) / l.w.length;
        if (/^[S5\$][TI1]?[G6C]/i.test(cleanOcr(t)) && /\./.test(t) || /^STG/i.test(t)) { if (!stg) stg = t.replace(/\s+/g, ''); return; }
        var mc = matchCode(t, codes); if (mc) cands.push({ src: 'block', raw: t, conf: conf, code: mc.code, kind: mc.kind });
      });
      /* smaller heading style: "CX293 BRDZ · ..." on one line */
      group(small, 4 * sc).forEach(function (l) { for (var k = 0; k + 1 < l.w.length; k++) if (/^BRDZ/i.test(l.w[k + 1].text)) { var mc = matchCode(l.w[k].text, codes); if (mc) cands.push({ src: 'block', raw: l.w[k].text, conf: l.w[k].conf || 0, code: mc.code, kind: mc.kind }); } });
      var wl = '0123456789' + (codes || []).join('').replace(/[0-9]/g, '').split('').filter(function (c, i, a) { return a.indexOf(c) === i; }).join('');
      var bands = tallBands(img, hh, half, 12 * sc);
      for (var bi = 0; bi < bands.length && bi < 3; bi++) {
        var bd = bands[bi], pad = Math.round(7 * sc), rect = { left: Math.max(0, bd.x0 - pad), top: Math.max(0, bd.y0 - pad) };
        rect.width = Math.min(img.w - rect.left, bd.x1 - bd.x0 + pad * 2 + Math.round(30 * sc)); rect.height = Math.min(hh - rect.top, bd.y1 - bd.y0 + pad * 2);
        var r2 = await eng.recognize(img, rect, 'line', wl), mc2 = matchCode(r2.text, codes);
        if (mc2) cands.push({ src: 'line', raw: String(r2.text || '').trim(), conf: r2.conf || 0, code: mc2.code, kind: mc2.kind });
      }
      var parsed = { blank: false, lines: smallLines.length + bigLines.length, code: '', stg: stg, svc: meta.svc, station: meta.station, date: meta.date, cycle: meta.cycle, wave: meta.wave, ocr: true, check: false, guess: '', why: '', conf: 0, reads: cands.map(function (c) { return c.src + ':' + c.raw + '(' + Math.round(c.conf) + ')'; }).join(' ') };
      var good = function (c) { return c.kind === 'exact' || c.kind === 'trim'; };
      var line = cands.filter(function (c) { return c.src === 'line' && good(c); }).sort(function (a, b) { return b.conf - a.conf; })[0];
      var blk = cands.filter(function (c) { return c.src === 'block' && good(c); })[0];
      var free = cands.filter(function (c) { return c.kind === 'free' && c.conf >= 85; })[0];
      var fuzzy = cands.filter(function (c) { return c.kind === 'fuzzy'; })[0];
      var pick = null;
      if (line && blk && line.code !== blk.code) { parsed.check = true; parsed.guess = line.code; parsed.why = 'two readings disagree (' + line.code + ' / ' + blk.code + ')'; }
      else if (line && (line.conf >= 60 || blk)) pick = line;
      else if (blk && blk.conf >= 60) pick = blk;
      else if (line || blk) { parsed.check = true; parsed.guess = (line || blk).code; parsed.why = 'low confidence'; }
      else if (free) pick = free;                                   // a clean read of a route that is not on the list: reported as unmatched, never stamped
      else if (fuzzy) { parsed.check = true; parsed.guess = fuzzy.code; parsed.why = 'route code only partly readable'; }
      else if (bands.length || bigLines.length) { parsed.check = true; parsed.why = 'route code not readable'; }
      if (pick) { parsed.code = pick.code; parsed.conf = Math.round(pick.conf); }
      var occ = ink.rects.concat((r1.words || []).map(function (w) { return { x0: view[0] + w.x0 / sc, x1: view[0] + w.x1 / sc, y1: view[3] - w.y0 / sc, y0: view[3] - w.y1 / sc }; }));
      return { parsed: parsed, occ: occ };
    } finally { if (eng.release) eng.release(img); }
  }
  /* ---------- assignments (live state from the Van Affinity table) ---------- */
  /* engine rows + byVin (+ vins: { vin4: fullVin } fallback) -> { CODE: { driver, van, vin, vin4, flags[] } } */
  function assignmentsFromRows(rows, byVin, vins) {
    var out = {};
    (rows || []).forEach(function (r) {
      var v = r.vin4 && byVin ? byVin[r.vin4] : null;
      var vin = v && v.vin ? v.vin : ((vins && r.vin4 && vins[r.vin4]) || '');
      if (vin && String(vin).slice(-4) !== String(r.vin4)) vin = '';
      out[String(r.code).toUpperCase()] = { code: r.code, driver: String(r.driver || '').trim(), van: v ? v.name : '', vanNo: v ? (v.vanNo || '') : '', vin4: r.vin4 || '', vin: vin };
    });
    return out;
  }
  /* Van number in front of the van name (Clifford t222u): "#12 BISHOP". Not added when the name already starts with that number. A van whose name
     is itself a #/number id (DII4 rentals and spares named "#644509") shows the sign-out number alone, "#22" (Clifford pt274u, Dec 14 2026);
     with no known sign-out number it keeps its current name. No known number: the name alone. */
  function vanWithNo(name, no) {
    name = String(name || '').trim(); no = String(no || '').trim().replace(/^#/, '');
    if (!/^\d+$/.test(no)) return name;
    if (/^#?\s*\d+$/.test(name)) return '#' + no;
    if (/^#/.test(name) || /^\d/.test(name)) return name;
    if (new RegExp('^#?\\s*0*' + no + '\\b').test(name)) return name;
    return '#' + no + ' ' + name;
  }
  /* a = assignment; x = { wave, pad } from the route sheet. VIN: last 4 only (Clifford t223u). */
  function stampFields(a, x) {
    x = x || {};
    return { driver: a.driver || 'NO DRIVER', wave: x.wave || '', pad: x.pad || '', van: a.vin4 ? vanWithNo(a.van || a.vin4, a.vanNo) : 'NO VAN ASSIGNED',
      vin: a.vin ? String(a.vin).slice(-4) : (a.vin4 ? 'NOT ON FILE' : '—') };
  }
  /* ---------- launch pads from wave times ---------- */
  function waveMin(w) { var m = String(w || '').match(/(\d{1,2})[:.](\d{2})\s*([AP])\.?M/i); if (!m) return null; return (+m[1] % 12 + (m[3].toUpperCase() === 'P' ? 12 : 0)) * 60 + (+m[2]); }
  function waveLabel(min) { var h = Math.floor(min / 60), mm = min % 60; return ((h % 12) || 12) + ':' + pad2(mm) + ' ' + (h >= 12 ? 'PM' : 'AM'); }
  /* station + the day's wave times -> { 'H:MM AM': { pad, guess, inferred, unknown } }. pad is what gets printed ('' when not sure). */
  function padsFor(station, waves, rules) {
    var rule = (rules || PAD_RULES)[station], out = {}, mins = [];
    (waves || []).forEach(function (w) { var t = waveMin(w); if (t !== null && mins.indexOf(t) < 0) mins.push(t); });
    mins.sort(function (a, b) { return a - b; });
    if (!rule) { mins.forEach(function (t) { out[waveLabel(t)] = { pad: '', guess: '', inferred: false, unknown: true }; }); return out; }
    var groups = [], g = null;
    mins.forEach(function (t) { if (!g || t - g[g.length - 1] > 5 || g.length >= 3) { g = [t]; groups.push(g); } else g.push(t); });
    groups.forEach(function (g) {
      var fits = g.every(function (t, i) { return !i || t - g[i - 1] === 5; }), off = 0, conflict = false, anchors = 0;
      g.forEach(function (t, i) { var k = rule.known[waveLabel(t)]; if (!k) return; var d = rule.names.indexOf(k) - i; if (anchors && d !== off) conflict = true; off = d; anchors++; });
      g.forEach(function (t, i) {
        var lab = waveLabel(t), k = rule.known[lab], pos = i + off;
        if (k) out[lab] = { pad: k, guess: k, inferred: false, unknown: false };
        else if (!fits || conflict || pos < 0 || pos >= rule.names.length) out[lab] = { pad: '', guess: '', inferred: false, unknown: true };
        else if (rule.inferredBlank) out[lab] = { pad: '', guess: rule.names[pos], inferred: true, unknown: false };
        else out[lab] = { pad: rule.names[pos], guess: rule.names[pos], inferred: false, unknown: false };
      });
    });
    return out;
  }
  /* plan + assignments -> { stamps:[{page,code,fields,...}], unmatched:[{page,code}], blanks:[page], noRoute:[page], missingVin:[{code,van}], noVan:[], noDriver:[], noSheet:[code], dup } */
  /* extra = { padOverrides: { 'H:MM AM': 'X' } } set by dispatch in the board; they win over PAD_RULES. */
  function match(plan, assignments, selected, extra) {
    var res = { stamps: [], unmatched: [], blanks: [], noRoute: [], missingVin: [], noVan: [], noDriver: [], noSheet: [], continued: [], check: [], ocrPages: [], pads: {}, padIssues: [], stationMismatch: '', dateSeen: '', stationSeen: '' };
    var seen = {}, waveOf = {}, waves = [];
    plan.forEach(function (e) {
      if (e.station && !res.stationSeen) res.stationSeen = e.station;
      if (e.date && !res.dateSeen) res.dateSeen = e.date;
      if (e.wave && e.code && !e.continued) { if (!waveOf[e.code]) waveOf[e.code] = e.wave; waves.push(e.wave); }
    });
    res.pads = padsFor(res.stationSeen || selected || '', waves);
    var po = (extra && extra.padOverrides) || {};
    Object.keys(po).forEach(function (w) { var t = waveMin(w); if (t === null || !po[w]) return; res.pads[waveLabel(t)] = { pad: String(po[w]).toUpperCase(), guess: String(po[w]).toUpperCase(), inferred: false, unknown: false, dispatch: true }; });
    res.waveOf = waveOf;
    Object.keys(res.pads).forEach(function (w) { var p = res.pads[w]; if (!p.pad) res.padIssues.push({ wave: w, guess: p.guess, inferred: p.inferred }); });
    plan.forEach(function (e) {
      if (e.ocr) res.ocrPages.push(e.page);
      if (e.action === 'skip-blank') { res.blanks.push(e.page); return; }
      if (e.action === 'no-route') { res.noRoute.push(e.page); return; }
      if (e.action === 'check') { res.check.push({ page: e.page, guess: e.guess || '', why: e.why || '' }); return; }
      var a = assignments[e.code];
      if (!a) { res.unmatched.push({ page: e.page, code: e.code }); return; }
      seen[e.code] = 1;
      if (e.continued) res.continued.push({ page: e.page, code: e.code });
      /* Slack day-of-ops wave (a.wave, Dec 19 2026) when the page itself shows none */
      if (!waveOf[e.code] && a.wave && !e.continued) waveOf[e.code] = a.wave;
      var wv = waveOf[e.code] || e.wave || a.wave || '', wl = waveMin(wv) === null ? wv : waveLabel(waveMin(wv)), pd = res.pads[wl];
      var f = stampFields(a, { wave: wl, pad: pd ? pd.pad : '' });
      res.stamps.push({ page: e.page, code: e.code, fields: f, continued: e.continued });
      if (!e.continued) {
        if (!a.vin4) res.noVan.push(e.code); else if (!a.vin) res.missingVin.push({ code: e.code, van: a.van });
        if (!a.driver) res.noDriver.push(e.code);
      }
    });
    Object.keys(assignments).forEach(function (c) { if (!seen[c]) res.noSheet.push(c); });
    res.noSheet.sort();
    if (selected && res.stationSeen && res.stationSeen !== selected) res.stationMismatch = res.stationSeen;
    return res;
  }
  function pages(n) { return n + ' page' + (n === 1 ? '' : 's'); }
  function summaryLine(m, total) {
    var routes = {}; m.stamps.forEach(function (s) { routes[s.code] = 1; });
    var ocr = m.ocrPages && m.ocrPages.length ? ' ' + pages(m.ocrPages.length) + ' read with text recognition' + (m.check && m.check.length ? ', ' + pages(m.check.length) + ' to check by hand' : '') + '.' : '';
    return m.stamps.length + ' of ' + total + ' pages stamped (' + Object.keys(routes).length + ' routes), ' + m.blanks.length + ' blank page' + (m.blanks.length === 1 ? '' : 's') + ' skipped, ' + m.unmatched.length + ' unmatched route' + (m.unmatched.length === 1 ? '' : 's') + '.' + ocr;
  }
  function fileName(m, selected, today) {
    var st = m.stationSeen || selected || 'routes', d = m.dateSeen || today || '';
    return st + '-route-sheets-assigned' + (d ? '-' + d : '') + '.pdf';
  }

  /* ---------- where the badge goes ---------- */
  function rectsFromItems(items) {
    var out = [];
    (items || []).forEach(function (it) {
      if (!it || typeof it.str !== 'string' || !it.transform || !it.str.replace(/\s/g, '')) return;
      var h = Math.abs(it.height) || Math.abs(it.transform[3]) || 10, w = isFin(it.width) ? it.width : it.str.length * h * 0.5;
      out.push({ x0: it.transform[4], y0: it.transform[5] - h * 0.3, x1: it.transform[4] + w, y1: it.transform[5] + h });
    });
    return out;
  }
  /* pdf.js operator list -> bounding boxes of images (logos, QR codes, barcodes) so the badge never sits on one. */
  function imageRects(opList, OPS) {
    var out = [], ctm = [1, 0, 0, 1, 0, 0], stack = [];
    function mul(m, n) { return [m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3], m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3], m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5]]; }
    var imgOps = {}; ['paintImageXObject', 'paintInlineImageXObject', 'paintImageMaskXObject', 'paintJpegXObject'].forEach(function (k) { if (OPS && OPS[k] !== undefined) imgOps[OPS[k]] = 1; });
    var fn = (opList && opList.fnArray) || [], ar = (opList && opList.argsArray) || [];
    for (var i = 0; i < fn.length; i++) {
      var f = fn[i];
      if (OPS && f === OPS.save) stack.push(ctm.slice());
      else if (OPS && f === OPS.restore) { if (stack.length) ctm = stack.pop(); }
      else if (OPS && f === OPS.transform) ctm = mul(ar[i], ctm);
      else if (imgOps[f]) {
        var xs = [], ys = [];
        [[0, 0], [1, 0], [0, 1], [1, 1]].forEach(function (p) { xs.push(ctm[0] * p[0] + ctm[2] * p[1] + ctm[4]); ys.push(ctm[1] * p[0] + ctm[3] * p[1] + ctm[5]); });
        var r = { x0: Math.min.apply(null, xs), y0: Math.min.apply(null, ys), x1: Math.max.apply(null, xs), y1: Math.max.apply(null, ys) };
        if (r.x1 - r.x0 > 4 && r.y1 - r.y0 > 4) out.push(r);
      }
    }
    return out;
  }
  function hits(r, occ, gap) {
    for (var i = 0; i < occ.length; i++) { var o = occ[i]; if (r.x0 < o.x1 + gap && r.x1 > o.x0 - gap && r.y0 < o.y1 + gap && r.y1 > o.y0 - gap) return true; }
    return false;
  }
  /* "Big Red Says: " + saying, greedy-wrapped to width. measure(text, kind, size). -> [[head?, text], ...] */
  function wrapSay(saying, width, size, measure) {
    var head = 'Big Red Says: ', words = String(saying || '').split(/\s+/).filter(Boolean), lines = [], cur = '', avail = width - measure(head, 'bold', size);
    words.forEach(function (w) {
      var t = cur ? cur + ' ' + w : w;
      if (!cur || measure(t, 'obl', size) <= avail) cur = t;
      else { lines.push(cur); cur = w; avail = width; }
    });
    if (cur || !lines.length) lines.push(cur);
    return lines;
  }
  /* Box layout (Clifford Dec 13 2026), all black on white:
       [Big Red outline]  DRIVER  name
                          WAVE    12:05 PM      PAD  ORANGE
                          VAN     #no van name  VIN  last 4
       ----------------------------------------------------
       Big Red Says: saying, wrapped to 1-3 lines
     measure(text, 'bold'|'mono'|'obl', size) -> width in pt. */
  function badgeSize(f, size, measure) {
    var pad = 5, lab = 7, rh = size + 5, s2 = Math.max(size - 1, 8), gap = 10;
    var labW = Math.max(measure('DRIVER', 'bold', lab), measure('WAVE', 'bold', lab), measure('VAN', 'bold', lab)) + 5;
    var lab2W = Math.max(measure('PAD', 'bold', lab), measure('VIN', 'bold', lab)) + 5;
    var r1 = labW + measure(f.driver || '', 'bold', size);
    var colA = labW + Math.max(measure(f.wave || '', 'bold', s2), measure(f.van || '', 'bold', s2), 44) + gap;
    var colB = lab2W + Math.max(measure(f.pad || '', 'bold', s2), measure(f.vin || '', 'mono', s2), 44);
    var logoH = rh * 3 - 5, logoW = logoH * LOGO.w / LOGO.h;
    var w = Math.max(pad + logoW + 7 + Math.max(r1, colA + colB) + pad, 210);
    var ss = 8, lines = [];
    if (f.saying) for (ss = 8; ss >= 6; ss -= 0.5) { lines = wrapSay(f.saying, w - pad * 2, ss, measure); if (lines.length <= 3) break; }
    var sayLH = ss + 2.4, sayH = lines.length ? lines.length * sayLH + 3 : 0;
    return { w: w, h: pad * 2 + rh * 3 + sayH, size: size, vs: s2, s2: s2, lab: lab, labW: labW, lab2W: lab2W, colA: colA, pad: pad, row: rh, logoH: logoH, logoW: logoW, ss: ss, sayLH: sayLH, lines: lines };
  }
  /* view = [x0, y0, x1, y1] (pdf.js page.view); occ = rects to stay clear of. */
  function placeBadge(view, occ, fields, measure) {
    var L = view[0] + MARGIN, R = view[2] - MARGIN, B = view[1] + MARGIN, T = view[3] - MARGIN, H = view[3] - view[1];
    var GAP = 5, STEP_Y = 3, STEP_X = 8;
    function tryAt(size, yFrom, yTo) {
      var b = badgeSize(fields, size, measure);
      if (b.w > R - L) return null;
      for (var yt = yFrom; yt - b.h >= Math.max(B, yTo); yt -= STEP_Y) {
        for (var xr = R; xr - b.w >= L; xr -= STEP_X) {
          var r = { x0: xr - b.w, y0: yt - b.h, x1: xr, y1: yt };
          if (!hits(r, occ, GAP)) return { x: r.x0, y: r.y0, w: b.w, h: b.h, size: size, b: b, covers: false };
        }
      }
      return null;
    }
    var i, p;
    for (i = 0; i < SIZES_TOP.length; i++) if ((p = tryAt(SIZES_TOP[i], T, T - H * 0.35))) return p;       // top third, right side first
    for (i = 0; i < SIZES_TOP.length; i++) if ((p = tryAt(SIZES_TOP[i], T, B))) return p;                    // anywhere on the page
    for (i = 0; i < SIZES_SMALL.length; i++) if ((p = tryAt(SIZES_SMALL[i], T, B))) return p;
    var b = badgeSize(fields, 10, measure);                                                                  // nothing is free: cover the top-right corner, flagged
    return { x: Math.max(L, R - b.w), y: T - b.h, w: b.w, h: b.h, size: 10, b: b, covers: true };
  }

  /* ---------- drawing ---------- */
  function winAnsi(font, s) {
    s = String(s == null ? '' : s).replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/[\u2013\u2014]/g, '-').replace(/\u2026/g, '...');
    var out = '';
    for (var i = 0; i < s.length; i++) { var ch = s[i]; try { font.widthOfTextAtSize(ch, 10); out += ch; } catch { var d = ch.normalize ? ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '') : ch; try { font.widthOfTextAtSize(d, 10); out += d; } catch { out += '?'; } } }
    return out;
  }
  /* Stamp the matched pages. pageInfo: { pageNo: { view, occ, rotate } }. opts.pickSaying(i) -> saying (default: random from SAYINGS). Returns { placed:[{page,code,x,y,size,covers,saying}] }. */
  async function stamp(PDFLib, pdfDoc, m, pageInfo, opts) {
    opts = opts || {};
    var SF = PDFLib.StandardFonts, rgb = PDFLib.rgb;
    var bold = await pdfDoc.embedFont(SF.HelveticaBold), mono = await pdfDoc.embedFont(SF.CourierBold), obl = await pdfDoc.embedFont(SF.HelveticaOblique);
    var black = rgb(0, 0, 0), white = rgb(1, 1, 1);
    var pgs = pdfDoc.getPages(), placed = [];
    var measure = function (t, kind, size) { return (kind === 'mono' ? mono : kind === 'obl' ? obl : bold).widthOfTextAtSize(t, size); };
    var pick = opts.pickSaying || function () { return SAYINGS[Math.floor(Math.random() * SAYINGS.length)]; };
    m.stamps.forEach(function (s, si) {
      var page = pgs[s.page - 1]; if (!page) return;
      var info = pageInfo[s.page] || {}, sz = page.getSize();
      var view = info.view || [0, 0, sz.width, sz.height];
      var say = pick(si, s) || '';
      var f = { driver: winAnsi(bold, s.fields.driver), wave: winAnsi(bold, s.fields.wave || ''), pad: winAnsi(bold, s.fields.pad || ''), van: winAnsi(bold, s.fields.van), vin: winAnsi(mono, s.fields.vin), saying: winAnsi(obl, say) };
      var p = placeBadge(view, info.occ || [], f, measure), b = p.b, top = p.y + p.h;
      page.drawRectangle({ x: p.x, y: p.y, width: p.w, height: p.h, color: white, borderColor: black, borderWidth: 1.4, opacity: 1, borderOpacity: 1 });
      var sc = b.logoH / LOGO.h;
      page.drawSvgPath(LOGO.d, { x: p.x + b.pad, y: top - b.pad - 1, scale: sc, borderColor: black, borderWidth: 0.6 / sc });
      var x0 = p.x + b.pad + b.logoW + 7, xB = x0 + b.colA;
      function row(i) { return top - b.pad - (i + 1) * b.row + 4; }
      function txt(t, x, y, size, font) { if (t) page.drawText(t, { x: x, y: y, size: size, font: font, color: black }); }
      txt('DRIVER', x0, row(0), b.lab, bold); txt(f.driver, x0 + b.labW, row(0) - (p.size - b.lab) * 0.12, p.size, bold);
      txt('WAVE', x0, row(1), b.lab, bold); txt(f.wave, x0 + b.labW, row(1) - (b.s2 - b.lab) * 0.12, b.s2, bold);
      txt('PAD', xB, row(1), b.lab, bold);
      if (f.pad) txt(f.pad, xB + b.lab2W, row(1) - (b.s2 - b.lab) * 0.12, b.s2, bold);
      else page.drawLine({ start: { x: xB + b.lab2W, y: row(1) - 2 }, end: { x: xB + b.lab2W + 40, y: row(1) - 2 }, thickness: 0.6, color: black });   // blank: write it in
      txt('VAN', x0, row(2), b.lab, bold); txt(f.van, x0 + b.labW, row(2) - (b.s2 - b.lab) * 0.12, b.s2, bold);
      txt('VIN', xB, row(2), b.lab, bold); txt(f.vin, xB + b.lab2W, row(2) - (b.s2 - b.lab) * 0.12, b.s2, mono);
      if (b.lines.length) {
        var sepY = top - b.pad - 3 * b.row;
        page.drawLine({ start: { x: p.x + b.pad, y: sepY }, end: { x: p.x + p.w - b.pad, y: sepY }, thickness: 0.6, color: black });
        b.lines.forEach(function (ln, i) {
          var y = sepY - 2 - (i + 1) * b.sayLH + 2.2, x = p.x + b.pad;
          if (!i) { txt('Big Red Says: ', x, y, b.ss, bold); x += measure('Big Red Says: ', 'bold', b.ss); }
          txt(ln, x, y, b.ss, obl);
        });
      }
      placed.push({ page: s.page, code: s.code, x: p.x, y: p.y, w: p.w, h: p.h, size: p.size, covers: p.covers, rotated: !!(info.rotate), saying: say, sayLines: b.lines.length });
    });
    return { placed: placed };
  }
  /* The whole job: read the PDF, find each page's route, stamp the matched pages, return the new PDF bytes.
     libs = { pdfjsLib, PDFLib }; assignments from assignmentsFromRows(); opts = { selected: 'DII5', today: 'YYYY-MM-DD', onProgress(i, n) } */
  async function run(libs, srcBytes, assignments, opts) {
    opts = opts || {};
    var task = libs.pdfjsLib.getDocument({ data: new Uint8Array(srcBytes).slice(), isEvalSupported: false, useSystemFonts: false, standardFontDataUrl: opts.standardFontDataUrl, verbosity: 0 });
    var doc = await task.promise, n = doc.numPages, parsed = [], info = {}, i;
    for (i = 1; i <= n; i++) {
      var pg = await doc.getPage(i), tc = await pg.getTextContent(), p = parsePage(tc.items);
      parsed.push(p);
      if (!p.blank) {
        var occ = rectsFromItems(tc.items);
        try { occ = occ.concat(imageRects(await pg.getOperatorList(), libs.pdfjsLib.OPS)); } catch { /* text-only avoidance */ }
        info[i] = { view: pg.view, occ: occ, rotate: pg.rotate || 0 };
      }
      if (opts.onProgress) opts.onProgress(i, n);
      if (pg.cleanup) pg.cleanup();
    }
    /* Image-only sheets: only when NO page has a route heading in its text layer (text PDFs never get text recognition). */
    /* Pages with no route heading in their text layer (blank, or only an earlier stamp's text) are read with text recognition. */
    var ocrCount = 0, textless = parsed.filter(function (p) { return !p.code; }).length;
    if (textless && opts.getOcr && !parsed.some(function (p) { return p.code; })) {
      if (opts.onProgress) opts.onProgress(0, n, 'ocr-load');
      var eng = await opts.getOcr(), codes = Object.keys(assignments), title = '';
      try { var md = await doc.getMetadata(); title = (md && md.info && md.info.Title) || ''; } catch { /* no title */ }
      for (i = 1; i <= n; i++) {
        if (parsed[i - 1].code) continue;
        if (opts.onProgress) opts.onProgress(i, n, 'ocr');
        var opg = await doc.getPage(i), o = await ocrReadPage(eng, opg, i, codes);
        parsed[i - 1] = o.parsed; ocrCount++;
        if (!o.parsed.blank) info[i] = { view: opg.view, occ: o.occ, rotate: opg.rotate || 0 };
        if (opg.cleanup) opg.cleanup();
      }
      /* the same route heading read on two pages: something is misread, check both by hand */
      var cnt = {}; parsed.forEach(function (p) { if (p.ocr && p.code) cnt[p.code] = (cnt[p.code] || 0) + 1; });
      parsed.forEach(function (p) { if (p.ocr && p.code && cnt[p.code] > 1) { p.check = true; p.guess = p.code; p.why = p.code + ' read on more than one page'; p.code = ''; } });
      /* station / date missing from every page: fall back to the PDF title ("Route Sheets - DII4 - CYCLE_1 - 12/13/2026") */
      var tm = String(title).match(/(DII\d)\b.*?(\d{1,2})\/(\d{1,2})\/(20\d\d)/i), first = parsed.filter(function (p) { return !p.blank; })[0];
      if (tm && first) { if (!parsed.some(function (p) { return p.station; })) first.station = tm[1].toUpperCase(); if (!parsed.some(function (p) { return p.date; })) first.date = tm[4] + '-' + pad2(+tm[2]) + '-' + pad2(+tm[3]); }
    }
    try { await doc.destroy(); } catch { /* ignore */ }
    var plan = planPages(parsed), m = match(plan, assignments, opts.selected, { padOverrides: opts.padOverrides });
    m.total = n; m.plan = plan; m.ocrCount = ocrCount; m.parsed = parsed; m.fileName = fileName(m, opts.selected, opts.today); m.summary = summaryLine(m, n);
    if (m.stationMismatch) { m.bytes = null; m.placed = []; return m; }          // wrong station's sheets: never stamp
    var pdfDoc = await libs.PDFLib.PDFDocument.load(new Uint8Array(srcBytes).slice(), { ignoreEncryption: true });
    var st = await stamp(libs.PDFLib, pdfDoc, m, info, { pickSaying: opts.pickSaying });
    m.placed = st.placed; m.covered = st.placed.filter(function (x) { return x.covers; }).map(function (x) { return x.page; });
    m.bytes = await pdfDoc.save();
    return m;
  }
  return { SAYINGS: SAYINGS, LOGO: LOGO, PAD_RULES: PAD_RULES, padsFor: padsFor, waveMin: waveMin, waveLabel: waveLabel, matchCode: matchCode, parseOcrMeta: parseOcrMeta, inkMap: inkMap, tallBands: tallBands, ocrReadPage: ocrReadPage, wrapSay: wrapSay,
    vanWithNo: vanWithNo, run: run, parsePage: parsePage, planPages: planPages, linesFromItems: linesFromItems, assignmentsFromRows: assignmentsFromRows, match: match, summaryLine: summaryLine, fileName: fileName,
    rectsFromItems: rectsFromItems, imageRects: imageRects, placeBadge: placeBadge, badgeSize: badgeSize, stamp: stamp, stampFields: stampFields, winAnsi: winAnsi };
})();
/*OVERLAY-END*/
