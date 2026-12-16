#!/usr/bin/env python3
"""
fill-9mo-detail.py — build rows for the "9mo Detail" tab of the BRDZ Driver Ranking Scorecard
(spreadsheet 1EX9EWfViKG-AOSGJrzkrUOVlSdmRZUdR3E4gy27Wtkc) from 9mo.ai weekly scorecard Excel exports.

Target tab layout (what apps-script.gs → dtNineDetail_ reads; one row per driver per week):
  Driver ID | Week Start | FICO | Seatbelt | Speeding | Distraction | Following Distance | Signs/Signals |
  Safety Def | CDF Def | DSB Def | DC Def | PSB Def

Source mapping (export sheet "Driver Scorecard"; row 1 = group labels, row 2 = column headers):
  Driver ID          ← "Transporter ID" (last column). Same Amazon transporter ID the scorecard's Drivers tab uses.
  Week Start         ← Sunday of the (Year, Week) on the export's "Company Scorecard" sheet
                        (= ISO-week Monday minus 1 day; W48 2026 → 2026-11-22, matching the scorecard).
  FICO               ← "Current Week" FICO. The export leaves it 0 for almost every driver (no score), so 0 is
                        written as blank: the tool treats any FICO < 800 as bad.
  Seatbelt           ← Safety ▸ Seatbelt
  Speeding           ← Safety ▸ Speeding
  Distraction        ← Safety ▸ Distracted Driving
  Following Distance ← Safety ▸ Following Distance
  Signs/Signals      ← Safety ▸ U-Turn + Stop Sign (7+ mph) + Stop Sign (1-6mph) + Red Light
  Safety Def … PSB Def ← the "Current Week" columns (NOT the "6 week" block, which would be counted 6 times
                        because the tool sums the weekly rows).
  All "Current Week" safety-breakdown columns (31–38) add up exactly to "Current Week" Safety Def.

Rules:
  * One row per Driver ID + Week Start. A driver who appears in both the DII4 and DII5 export for the same
    week (they worked both stations) is merged into ONE row with the counts summed; FICO is the average of
    the non-zero values.
  * No duplicates: pass the tab's current contents with --existing; rows whose Driver ID + Week Start is
    already there are not emitted. Existing rows whose values differ are listed for review, never changed.
  * Nothing is written to Google Sheets by this script. It writes CSV/JSON files that are then written to the
    tab (e.g. with the Google Sheets connector) starting at the first empty row.

Usage:
  python3 fill-9mo-detail.py EXPORT.xlsx [EXPORT.xlsx ...] [--existing existing-9mo-detail.csv]
        [--scorecard-drivers drivers.csv] [--out-dir DIR]
  --existing            CSV of the current "9mo Detail" tab (with header) — used for de-duplication.
  --scorecard-drivers   CSV of the scorecard's Drivers tab (with header) — used to report unmatched IDs.

Outputs (in --out-dir, default ./9mo-detail-out):
  9mo-detail-new-rows.csv    rows to append (no header)
  9mo-detail-full.csv        header + existing rows + new rows (what the tab should contain afterwards)
  9mo-detail-new-rows.json   new rows as a JSON array of arrays (handy for a Sheets write call; Week Start
                             as a serial number so Sheets stores a real date)
  report.json                counts per station/week, merged cross-station driver-weeks, skipped duplicates,
                             conflicts, unmatched IDs
"""
import argparse, csv, datetime, json, os, re, sys
from collections import defaultdict

HEADER = ['Driver ID', 'Week Start', 'FICO', 'Seatbelt', 'Speeding', 'Distraction', 'Following Distance',
          'Signs/Signals', 'Safety Def', 'CDF Def', 'DSB Def', 'DC Def', 'PSB Def']
COUNT_COLS = HEADER[3:]
SIGNS_PARTS = ['U-Turn', 'Stop Sign (7+ mph)', 'Stop Sign (1-6mph)', 'Red Light']
SHEETS_EPOCH = datetime.date(1899, 12, 30)


def serial(d):
    return (d - SHEETS_EPOCH).days


def week_start(year, week):
    """Sunday that starts Amazon week `week` of `year` (Sunday before the ISO-week Monday)."""
    return datetime.date.fromisocalendar(int(year), int(week), 1) - datetime.timedelta(days=1)


def num(v):
    if v is None or v == '':
        return 0
    if isinstance(v, (int, float)):
        return v
    try:
        return float(str(v).replace(',', ''))
    except ValueError:
        return 0


def clean(n):
    return int(n) if float(n).is_integer() else round(float(n), 2)


def parse_export(path):
    import openpyxl
    wb = openpyxl.load_workbook(path, data_only=True, read_only=True)
    if 'Driver Scorecard' not in wb.sheetnames:
        raise SystemExit(f'{path}: no "Driver Scorecard" sheet')
    # Station + week: from the Company Scorecard sheet, falling back to the file name (DII5-W48.xlsx)
    year = week = None
    if 'Company Scorecard' in wb.sheetnames:
        cs = list(wb['Company Scorecard'].iter_rows(values_only=True))
        for i, r in enumerate(cs):
            if r and 'Year' in r and 'Week' in r and i + 1 < len(cs):
                year, week = cs[i + 1][r.index('Year')], cs[i + 1][r.index('Week')]
                break
    m = re.search(r'(DI[A-Z]\d)-W(\d+)', os.path.basename(path), re.I)
    station = m.group(1).upper() if m else '?'
    if week is None and m:
        week = int(m.group(2))
    if year is None:
        year = 2026
    if week is None:
        raise SystemExit(f'{path}: cannot determine the week')

    rows = list(wb['Driver Scorecard'].iter_rows(values_only=True))
    # header row = the one containing "Transporter ID"
    hi = next(i for i, r in enumerate(rows) if r and 'Transporter ID' in r)
    hdr = list(rows[hi])
    groups = list(rows[hi - 1]) if hi > 0 else [None] * len(hdr)

    def col(name, group=None, occurrence=0):
        hits = []
        cur_group = None
        g = []
        for j, x in enumerate(groups):
            if x not in (None, ''):
                cur_group = x
            g.append(cur_group)
        for j, h in enumerate(hdr):
            if h == name and (group is None or g[j] == group):
                hits.append(j)
        if len(hits) <= occurrence:
            return None
        return hits[occurrence]

    c = {
        'id': col('Transporter ID'),
        'name': col('Name'),
        'fico': col('FICO', 'Current Week'),
        'safety': col('Safety Def', 'Current Week'),
        'cdf': col('CDF Def', 'Current Week'),
        'dsb': col('DSB Def', 'Current Week'),
        'dc': col('DC Def', 'Current Week'),
        'psb': col('PSB Def', 'Current Week'),
        'seatbelt': col('Seatbelt', 'Safety'),
        'speeding': col('Speeding', 'Safety'),
        'distraction': col('Distracted Driving', 'Safety'),
        'following': col('Following Distance', 'Safety'),
    }
    signs = [col(p, 'Safety') for p in SIGNS_PARTS]
    missing = [k for k, v in c.items() if v is None]
    if c['id'] is None:
        raise SystemExit(f'{path}: no Transporter ID column')
    ws = week_start(year, week)
    out = []
    for r in rows[hi + 1:]:
        if not r or not r[c['id']]:
            continue
        def g(k):
            j = c[k]
            return num(r[j]) if j is not None else None
        rec = {
            'id': str(r[c['id']]).strip(),
            'name': r[c['name']] if c['name'] is not None else '',
            'station': station,
            'week': int(week),
            'week_start': ws,
            'fico': g('fico'),
            'Seatbelt': g('seatbelt'),
            'Speeding': g('speeding'),
            'Distraction': g('distraction'),
            'Following Distance': g('following'),
            'Signs/Signals': sum(num(r[j]) for j in signs if j is not None) if any(j is not None for j in signs) else None,
            'Safety Def': g('safety'),
            'CDF Def': g('cdf'),
            'DSB Def': g('dsb'),
            'DC Def': g('dc'),
            'PSB Def': g('psb'),
        }
        out.append(rec)
    return {'file': os.path.basename(path), 'station': station, 'year': int(year), 'week': int(week),
            'week_start': ws.isoformat(), 'rows': out, 'missing_source_cols': missing}


def merge(exports):
    """Merge to one record per Driver ID + Week Start; sum counts across stations."""
    agg = {}
    merged = []
    for ex in exports:
        for r in ex['rows']:
            key = (r['id'], r['week_start'])
            a = agg.get(key)
            if a is None:
                a = agg[key] = {'id': r['id'], 'week_start': r['week_start'], 'stations': [], 'names': set(),
                                'fico': [], **{k: 0 for k in COUNT_COLS}}
            if r['station'] not in a['stations']:
                a['stations'].append(r['station'])
            a['names'].add(r['name'])
            if r['fico']:
                a['fico'].append(r['fico'])
            for k in COUNT_COLS:
                a[k] += r[k] or 0
    for key, a in agg.items():
        if len(a['stations']) > 1:
            merged.append({'id': a['id'], 'week_start': a['week_start'].isoformat(), 'stations': a['stations']})
    rows = []
    for key in sorted(agg, key=lambda k: (k[1], sorted(agg[k]['stations'])[0], agg[k]['id'])):
        a = agg[key]
        fico = clean(sum(a['fico']) / len(a['fico'])) if a['fico'] else ''
        rows.append({'key': key, 'stations': a['stations'],
                     'row': [a['id'], a['week_start'].isoformat(), fico] + [clean(a[k]) for k in COUNT_COLS]})
    return rows, merged


def norm_week(v):
    """Normalize a Week Start cell (serial, ISO, or M/D/YYYY) to ISO yyyy-mm-dd."""
    if v is None or str(v).strip() == '':
        return ''
    s = str(v).strip()
    if re.fullmatch(r'\d+(\.\d+)?', s):
        return (SHEETS_EPOCH + datetime.timedelta(days=int(float(s)))).isoformat()
    for fmt in ('%Y-%m-%d', '%m/%d/%Y', '%m/%d/%y'):
        try:
            return datetime.datetime.strptime(s[:10], fmt).date().isoformat()
        except ValueError:
            pass
    return s


def read_existing(path):
    if not path:
        return [], {}
    with open(path, newline='') as f:
        rows = list(csv.reader(f))
    if not rows:
        return [], {}
    hdr = [h.strip() for h in rows[0]]
    idx = {h: i for i, h in enumerate(hdr)}
    body = [r for r in rows[1:] if any(x.strip() for x in r)]
    keys = {}
    for r in body:
        k = (r[idx['Driver ID']].strip(), norm_week(r[idx['Week Start']]))
        keys[k] = r
    return body, {'hdr': hdr, 'idx': idx, 'keys': keys}


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('exports', nargs='+')
    ap.add_argument('--existing')
    ap.add_argument('--scorecard-drivers')
    ap.add_argument('--out-dir', default='9mo-detail-out')
    a = ap.parse_args()

    exports = [parse_export(p) for p in a.exports]
    merged_rows, merged = merge(exports)

    existing_body, ex = read_existing(a.existing)
    existing_keys = ex.get('keys', {})
    new_rows, skipped, conflicts = [], [], []
    for m in merged_rows:
        k = (m['row'][0], m['row'][1])
        if k in existing_keys:
            skipped.append(k)
            old = existing_keys[k]
            oldvals = []
            for h in HEADER:
                j = ex['idx'].get(h)
                oldvals.append(old[j] if j is not None and j < len(old) else '')
            oldvals[1] = norm_week(oldvals[1])
            def nz(x):
                try:
                    return float(x)
                except (TypeError, ValueError):
                    return x
            if [nz(x) for x in oldvals] != [nz(x) for x in m['row']]:
                conflicts.append({'key': k, 'existing': oldvals, 'from_export': m['row']})
            continue
        new_rows.append(m)

    os.makedirs(a.out_dir, exist_ok=True)
    with open(os.path.join(a.out_dir, '9mo-detail-new-rows.csv'), 'w', newline='') as f:
        csv.writer(f).writerows([m['row'] for m in new_rows])
    with open(os.path.join(a.out_dir, '9mo-detail-full.csv'), 'w', newline='') as f:
        w = csv.writer(f)
        w.writerow(HEADER)
        w.writerows(existing_body)
        w.writerows([m['row'] for m in new_rows])
    js = []
    for m in new_rows:
        r = list(m['row'])
        r[1] = serial(datetime.date.fromisoformat(r[1]))
        js.append(r)
    with open(os.path.join(a.out_dir, '9mo-detail-new-rows.json'), 'w') as f:
        json.dump(js, f)

    per_station_source = defaultdict(int)
    files = []
    for e in exports:
        per_station_source[e['station']] += len(e['rows'])
        files.append({'file': e['file'], 'station': e['station'], 'year': e['year'], 'week': e['week'],
                      'week_start': e['week_start'], 'driver_rows': len(e['rows']),
                      'missing_source_cols': e['missing_source_cols']})
    new_by_station = defaultdict(int)
    for m in new_rows:
        new_by_station['+'.join(sorted(m['stations']))] += 1

    report = {'files': files, 'source_rows_per_station': dict(per_station_source),
              'unique_driver_weeks': len(merged_rows), 'cross_station_merged': merged,
              'new_rows': len(new_rows), 'new_rows_by_station': dict(new_by_station),
              'skipped_already_in_tab': len(skipped), 'conflicts_existing_differs': conflicts}

    if a.scorecard_drivers:
        with open(a.scorecard_drivers, newline='') as f:
            d = list(csv.reader(f))
        dh = [h.strip() for h in d[0]]
        di = dh.index('Driver ID')
        known = {r[di].strip(): r for r in d[1:] if r and r[di].strip()}
        exp_ids = {m['row'][0] for m in merged_rows}
        report['export_ids_not_in_scorecard'] = sorted(exp_ids - set(known))
        if 'In Rankings' in dh:
            ri = dh.index('In Rankings')
            ranked = {i for i, r in known.items() if len(r) > ri and r[ri].strip().upper() == 'TRUE'}
            report['ranked_scorecard_drivers_missing_from_exports'] = sorted(ranked - exp_ids)
    with open(os.path.join(a.out_dir, 'report.json'), 'w') as f:
        json.dump(report, f, indent=2, default=str)
    print(json.dumps({k: v for k, v in report.items() if k not in ('cross_station_merged',)}, indent=2, default=str))
    print('cross-station merged driver-weeks:', len(merged))


if __name__ == '__main__':
    main()
