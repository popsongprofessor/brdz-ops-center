// Fake people only (no real candidates) for UI screenshots.
const STEPS = ['Contact Made', 'Loaded into Portal', 'DT Scheduled', 'DT Passed', 'DT Updated in Cortex', 'BGC Started', 'BGC Passed', 'Badge Photo "acceptable"', 'Offer Letters Signed', 'SSN Acquired', 'Logged into Email/Amazon Learn', 'PROGRESS BAR', 'TRAINING DATE', 'Onboarded to ADP', 'Documents Uploaded', 'Offer Letters Saved', 'DT Results Saved', 'I-9 Section 2', 'I-9 Verified', 'Classroom Completed'];
// [name, offer date, how many leading steps done, training date, extra true steps]
const PEOPLE = {
  DII5: [['Avery Lindqvist', 'November 18, 2026', 11, 'December 3, 2026', ['Onboarded to ADP']], ['Bennett Okafor', 'November 20, 2026', 11, 'December 14, 2026'], ['Carmen Delacroix', 'November 24, 2026', 9, '', ['Offer Letters Signed']],
    ['Dmitri Halvorsen', 'November 23, 2026', 7, ''], ['Esme Takahashi', 'December 1, 2026', 4, ''], ['Felix Abernathy', 'November 25, 2026', 2, ''],
    ['Gwen Marchetti', 'December 5, 2026', 1, ''], ['Hector Villanueva', 'December 6, 2026', 0, ''], ['Ines Kowalczyk', 'November 27, 2026', 11, ''], ['Nora Ellison', 'November 30, 2026', 8, '']],
  DII4: [['Jonah Whitcombe', 'November 20, 2026', 12, 'December 7, 2026'], ['Kira Montague', 'November 28, 2026', 6, ''], ['Lucas Pemberton', 'December 2, 2026', 3, ''], ['Maya Ostrowski', 'December 4, 2026', 1, '']]
};
function grid(station) {
  const g = [['', '', ''], ['', station + ' BIG RED LLC'], ['', 'INTERVIEWEE', '', ''], ['', 'FTE', '', ''], ['', 'OFFER DATE', '', ''], ['', 'INTERVIEWER', '', '']].concat(STEPS.map(s => ['', '', s, '']));
  PEOPLE[station].forEach(([n, offer, k, train, extra], i) => {
    const c = 4 + i; g[2][c] = n; g[3][c] = '1'; g[4][c] = offer; g[5][c] = 'C';
    let done = 0;
    STEPS.forEach((s, j) => {
      if (s === 'PROGRESS BAR') g[6 + j][c] = '';
      else if (s === 'TRAINING DATE') g[6 + j][c] = train || '';
      else { const yes = (done < k && s !== 'Badge Photo "acceptable"') || (extra || []).includes(s); if (s !== 'Badge Photo "acceptable"') done++; g[6 + j][c] = yes ? 'TRUE' : 'FALSE'; }
    });
  });
  return g;
}
module.exports = { grid, PEOPLE };
