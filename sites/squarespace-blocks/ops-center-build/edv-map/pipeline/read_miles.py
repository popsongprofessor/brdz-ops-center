#!/usr/bin/env python3
"""Read Amazon's daily miles file (downloaded read-only from the Amazon Slack channel) -> JSON rows.
DII5: BRDZ_Sendout_<YYYY-MM-DD>.xlsx, sheet "<MM>.<DD> Routes", columns Route Code, Miles Driven, Service Type.
DII4: BRDZ Wave Sheets <MM-DD-YY>.xlsx, sheet "BRDZ", columns Route CX (or Route TX / Route Code), Service Type, Planned Miles.
Only those three columns are read. "Assigned DA" (driver names) is never read.

A DII4 day can have two Slack files with the same display name: a Cycle 0 TX sheet
(no EDV rows, Planned Miles empty) and a later Cycle 1 CX sheet with miles. Pass
every candidate path; this script picks the newest file (by mtime) that has EDV
rows with miles. A TX-only or no-miles wave sheet is "not yet" (exit 0, notYet
true), not a failure. Exit 2 is reserved for a real parse error.

Usage:
  read_miles.py DII5|DII4 <file.xlsx> [<file.xlsx> ...] <YYYY-MM-DD>
  -> stdout {"ok":true,"rows":[...],"file":...} ; exit 2 on failure.
  -> stdout {"ok":false,"notYet":true,"reason":...} ; exit 0 when no file is ready yet.
"""
import json, os, re, sys
import openpyxl

SPEC = {
    'DII5': {'code': ['route code'], 'miles': ['miles driven'], 'svc': ['service type']},
    'DII4': {'code': ['route cx', 'route tx', 'route code'], 'miles': ['planned miles'], 'svc': ['service type']},
}

class ParseError(Exception):
    def __init__(self, msg):
        self.msg = msg

def fail(msg):
    print(json.dumps({'ok': False, 'reason': msg})); sys.exit(2)

def not_yet(msg, extra=None):
    out = {'ok': False, 'notYet': True, 'reason': msg}
    if extra: out.update(extra)
    print(json.dumps(out)); sys.exit(0)

def pick_sheet(wb, station, iso):
    names = wb.sheetnames
    if station == 'DII5':
        want = '%s.%s Routes' % (iso[5:7], iso[8:10])
        for n in names:
            if n.strip().lower() == want.lower(): return wb[n]
        alt = [n for n in names if re.search(r'routes\s*$', n.strip(), re.I)]
        if len(alt) == 1: return wb[alt[0]]
        raise ParseError('sheet "%s" not found (sheets: %s)' % (want, ', '.join(names)))
    for n in names:
        if n.strip().upper() == 'BRDZ': return wb[n]
    raise ParseError('sheet "BRDZ" not found (sheets: %s)' % ', '.join(names))

def parse_one(station, path, iso):
    """Return a result dict: ok, notYet, or error (no sys.exit)."""
    try:
        wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    except Exception as e:
        return {'ok': False, 'reason': 'cannot open file: %s' % e.__class__.__name__, 'file': path}
    try:
        ws = pick_sheet(wb, station, iso)
    except ParseError as e:
        return {'ok': False, 'reason': e.msg, 'file': path}
    spec = SPEC[station]
    head_row, ix = None, None
    for r_i, row in enumerate(ws.iter_rows(min_row=1, max_row=10, values_only=True), start=1):
        h = [str(c).strip().lower() if c is not None else '' for c in row]
        found = {}
        for k, alts in spec.items():
            for a in alts:
                if a in h: found[k] = h.index(a); break
        if len(found) == 3: head_row, ix = r_i, found; break
    if not ix:
        return {'ok': False, 'reason': 'header row with %s not found' % ' / '.join(a[0] for a in spec.values()), 'file': path}
    rows = []
    for row in ws.iter_rows(min_row=head_row + 1, values_only=True):
        get = lambda k: row[ix[k]] if ix[k] < len(row) else None
        code, miles, svc = get('code'), get('miles'), get('svc')
        if code is None or str(code).strip() == '': continue
        rows.append({'code': str(code).strip(), 'miles': miles if isinstance(miles, (int, float)) else (str(miles).strip() if miles is not None else None), 'svc': '' if svc is None else str(svc).strip()})
    edv_with_miles = [r for r in rows if re.search('electric', r['svc'], re.I) and r['miles'] not in (None, '')]
    base = {'sheet': ws.title, 'file': path, 'rows': rows}
    if not edv_with_miles:
        if station == 'DII4':
            return {'ok': False, 'notYet': True, 'reason': 'wave sheet has no EDV routes with miles yet', **base}
        return {'ok': False, 'reason': 'miles column missing or empty for EDV routes', **base}
    return {'ok': True, **base}

def main():
    if len(sys.argv) < 4: fail('usage')
    station, iso = sys.argv[1].upper(), sys.argv[-1]
    paths = sys.argv[2:-1]
    if station not in SPEC: fail('bad station')
    if not paths: fail('usage')
    for p in paths:
        if not os.path.isfile(p): fail('file not found: %s' % p)
    # Newest mtime first; skip "not yet" files and keep looking.
    ordered = sorted(paths, key=lambda p: os.path.getmtime(p), reverse=True)
    last_not_yet = None
    last_error = None
    for p in ordered:
        res = parse_one(station, p, iso)
        if res.get('ok'):
            print(json.dumps(res)); return
        if res.get('notYet'):
            last_not_yet = res
            continue
        last_error = res
        # A hard parse error on a single file is a failure. With several
        # candidates, skip an unreadable one and try the next.
        if len(ordered) == 1:
            print(json.dumps({'ok': False, 'reason': res.get('reason') or 'parse error'})); sys.exit(2)
    if last_not_yet:
        out = {'ok': False, 'notYet': True, 'reason': last_not_yet.get('reason') or 'wave sheet has no EDV routes with miles yet'}
        if last_not_yet.get('file'): out['file'] = last_not_yet['file']
        if last_not_yet.get('sheet'): out['sheet'] = last_not_yet['sheet']
        print(json.dumps(out)); sys.exit(0)
    fail((last_error or {}).get('reason') or 'no usable miles file')

if __name__ == '__main__':
    main()
