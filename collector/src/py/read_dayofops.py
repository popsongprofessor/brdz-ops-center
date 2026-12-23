#!/usr/bin/env python3
"""Day-of-ops sheet reader (Dispatch Board pads + waves). Read-only. Never reads the Assigned DA column (driver names).
usage: read_dayofops.py STATION FILE.xlsx  ->  JSON {ok, rows:[{route, wave, dispatch, staging, lane}], sheet} or {ok:false, reason}
DII4 "BRDZ Wave Sheets": sheet BRDZ, Route CX|Route TX, Wave, Staging.
DII5 "BRDZ_Sendout" / "BRDZ_C0-Info": sheet ending "Routes", Route Code, Staging Area, Wave Start, Dispatch Time, Queue Lane."""
import json, re, sys, datetime

def hhmm(v):
    if v is None or v == '':
        return ''
    if isinstance(v, datetime.datetime):
        return '%02d:%02d' % (v.hour, v.minute)
    if isinstance(v, datetime.time):
        return '%02d:%02d' % (v.hour, v.minute)
    if isinstance(v, (int, float)) and 0 <= v < 1:          # Excel day fraction
        m = int(round(v * 1440)); return '%02d:%02d' % (m // 60 % 24, m % 60)
    s = str(v).strip()
    m = re.match(r'^(\d{1,2}):(\d{2})(?::\d{2})?\s*([AaPp][Mm])?$', s)
    if not m:
        return ''
    h, mi = int(m.group(1)), int(m.group(2))
    if m.group(3):
        h = h % 12 + (12 if m.group(3).lower() == 'pm' else 0)
    return '%02d:%02d' % (h, mi)

def main():
    st, f = sys.argv[1].upper(), sys.argv[2]
    import openpyxl
    wb = openpyxl.load_workbook(f, read_only=True, data_only=True)
    if st == 'DII4':
        names = [n for n in wb.sheetnames if n.strip().upper() == 'BRDZ'] or wb.sheetnames[:1]
        want = {'route': ['route cx', 'route tx', 'route code', 'route'], 'wave': ['wave'], 'staging': ['staging']}
    else:
        names = [n for n in wb.sheetnames if n.strip().lower().endswith('routes')]
        want = {'route': ['route code'], 'wave': ['wave start'], 'dispatch': ['dispatch time'], 'staging': ['staging area'], 'lane': ['queue lane']}
    if not names:
        print(json.dumps({'ok': False, 'reason': 'no routes sheet (%s)' % ', '.join(wb.sheetnames)})); return
    ws = wb[names[0]]
    it = ws.iter_rows(values_only=True)
    head = [str(h or '').strip().lower() for h in next(it, [])]
    col = {}
    for k, opts in want.items():
        for o in opts:
            if o in head:
                col[k] = head.index(o); break
    missing = [k for k in want if k not in col]
    if missing:
        print(json.dumps({'ok': False, 'reason': 'missing columns: ' + ', '.join(missing)})); return
    rows = []
    for r in it:
        g = lambda k: (r[col[k]] if k in col and col[k] < len(r) else None)
        code = str(g('route') or '').strip().upper()
        if not re.match(r'^[A-Z]{1,3}\d+$', code):
            continue                                            # blank / summary rows
        rows.append({'route': code, 'wave': hhmm(g('wave')), 'dispatch': hhmm(g('dispatch')) if 'dispatch' in col else '',
                     'staging': str(g('staging') or '').strip(), 'lane': str(g('lane') or '').strip() if 'lane' in col else ''})
    print(json.dumps({'ok': True, 'sheet': names[0], 'rows': rows}))

if __name__ == '__main__':
    try:
        main()
    except Exception as e:  # noqa
        print(json.dumps({'ok': False, 'reason': '%s: %s' % (type(e).__name__, str(e)[:160])}))
