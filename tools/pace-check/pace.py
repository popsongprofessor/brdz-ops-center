# Pace-check design: replay a real Late RTS on-road capture at a chosen local time.
# Read-only. Inputs: raw capture (per-stop pe/ae) + end-of-day snapshot (clock-in, final last delivery).
import json, sys
from datetime import datetime, timezone, timedelta
ET = timezone(timedelta(hours=-5))
CAP = '/workspace/stale-1081-lrts-DII5-live.json'          # DII5, 2026-12-08, captured 6:04-6:09 PM ET
SNAP = '/workspace/lrts-audit/snap-DII5-2026-12-08-live.json'  # end-of-day row (clock-in, final lastAt)
DAY = (2026, 12, 8)
CFG = dict(WINDOW_MIN=90, MIN_WINDOW_STOPS=12, MIN_STOPS=20, MIN_MIN_SINCE_FIRST=60,
           SLOW_RATIO=0.95, LATE_START_MIN=15, BREAK_GAP_MIN=25, BREAK_MIN=30, RTS_CHECKIN_MIN=15,
           LIMIT_HRS=10, WATCH_MIN=30)
M = 60000
def at(h, m): return int(datetime(*DAY, h, m, tzinfo=ET).timestamp() * 1000)
MIDNIGHT = int(datetime(*DAY, 0, 0, tzinfo=ET).timestamp() * 1000)
def mins(ms): return (ms - MIDNIGHT) / 60000   # minutes after local midnight (can exceed 1440)
def clk(ms):
    return datetime.fromtimestamp(ms / 1000, ET).strftime('%-I:%M %p') if ms else None

PRE = {r['code']: r for r in json.load(open('/workspace/lrts-audit/snap-DII5-2026-12-08-pre.json'))['routes']}
cap = json.load(open(CAP)); snap = {r['code']: r for r in json.load(open(SNAP))['routes']}
routes = {r['routeCode']: r for r in cap['routes']}
names = cap['drivers']

def analyze(code, T):
    v = cap['details'][code]; r = routes[code]; s = snap.get(code)
    tn = [names.get(t, t) for t in r['transporterIds']]
    pre_d = PRE[code]['driver'] if code in PRE else None
    driver = tn[0] if len(tn) == 1 else (pre_d if pre_d in tn else tn[0])
    stops = sorted(v['stops'], key=lambda x: x['seq'])
    drops = [x for x in stops if x['drop']]
    total = len(drops)
    pe = [x['pe'] for x in drops]                       # planned end of k-th planned delivery (seq order)
    dep_plan = v['plannedDepartureTime']
    dep_act = stops[0].get('ae') if not stops[0]['drop'] and stops[0].get('ae') else None
    # shift start: sign-out sheet stand-up time when matched, else planned departure - 15 min
    if s and s.get('clockInSrc') == 'standup': S, Ssrc = s['clockIn'], 'sign-out sheet stand-up'
    else: S, Ssrc = dep_plan - 15 * M, 'planned departure - 15 min (no sheet match)'
    limit = S + CFG['LIMIT_HRS'] * 3600 * 1000
    rts_plan = v['plannedRtsTime']; drive_back = max(0, rts_plan - pe[-1]) / M
    done_ae = sorted(x['ae'] for x in drops if x.get('ae') and x['ae'] <= T)
    n = len(done_ae)
    out = dict(code=code, driver=driver, total=total, done=n, S=mins(S), Ssrc=Ssrc, limit=mins(limit),
               depPlan=mins(dep_plan), depAct=mins(dep_act) if dep_act and dep_act <= T else None,
               driveBack=round(drive_back), multiLater=len(r['transporterIds']) > 1)
    # start delay = minutes beyond Amazon's 15-min pre-trip between shift start and rolling out
    start_delay = round((dep_act - (S + 15 * M)) / M) if dep_act and dep_act <= T else None
    out['startDelay'] = start_delay
    out['leftVsPlan'] = round((dep_act - dep_plan) / M) if dep_act and dep_act <= T else None
    if n == 0:
        out['status'] = 'notStarted'; return out
    first, last = done_ae[0], done_ae[-1]
    out['behindPlan'] = round((last - pe[n - 1]) / M)    # what Cortex's bar shows: + = behind
    if n < CFG['MIN_STOPS'] or (T - first) / M < CFG['MIN_MIN_SINCE_FIRST']:
        out['status'] = 'tooEarly'; return out
    # break: any gap of 25+ min between consecutive completed deliveries
    gaps = [(b - a) / M for a, b in zip(done_ae, done_ae[1:])]
    brk_taken = any(g >= CFG['BREAK_GAP_MIN'] for g in gaps)
    def ratio(i0):  # planned minutes / actual minutes for deliveries i0..n-1 (count based), break removed
        if n - 1 - i0 < 1: return None, 0, 0
        planned = (pe[n - 1] - pe[i0]) / M
        seg = [g for g in gaps[i0:n - 1]]
        actual = sum(seg) - sum(min(g, CFG['BREAK_MIN']) for g in seg if g >= CFG['BREAK_GAP_MIN'])
        return (planned / actual if actual > 0 else None), planned, actual
    w0 = T - CFG['WINDOW_MIN'] * M
    i0 = next(i for i, a in enumerate(done_ae) if a >= w0) if any(a >= w0 for a in done_ae) else n - 1
    i0 = max(0, i0 - 1)   # anchor on the delivery just before the window
    r_win, p_win, a_win = ratio(i0); r_all, p_all, a_all = ratio(0)
    win_stops = n - 1 - i0
    use_win = win_stops >= CFG['MIN_WINDOW_STOPS'] and r_win
    rr = r_win if use_win else r_all
    out.update(rWin=round(r_win, 3) if r_win else None, rAll=round(r_all, 3) if r_all else None, winStops=win_stops,
               pWin=round(p_win, 1), aWin=round(a_win, 1), basis='last 90 min' if use_win else 'since first delivery',
               r=round(rr, 3), brkTaken=brk_taken,
               stopsPerHr=round(win_stops / (a_win / 60), 1) if use_win and a_win else round((n - 1) / (a_all / 60), 1),
               planStopsPerHr=round(win_stops / (p_win / 60), 1) if use_win and p_win else round((n - 1) / (p_all / 60), 1))
    rem_plan = (pe[-1] - pe[n - 1]) / M                  # planned minutes left to last delivery
    next_gap = (pe[n] - pe[n - 1]) / M if n < total else 0
    idle = (T - last) / M
    lost = max(0, idle - next_gap / rr) if n < total else 0   # clock already running with no delivery
    brk_add = 0 if brk_taken else CFG['BREAK_MIN']
    tail = drive_back + CFG['RTS_CHECKIN_MIN'] + brk_add
    proj_last = last + (rem_plan / rr + lost) * M
    proj_out = proj_last + tail * M
    plan_last = last + (rem_plan + lost) * M; plan_out = plan_last + tail * M
    over = round((proj_out - limit) / M); over_plan = round((plan_out - limit) / M)
    out.update(remPlan=round(rem_plan, 1), idle=round(idle), lost=round(lost), brkAdd=brk_add, tail=round(tail),
               lastAe=mins(last), projLast=mins(proj_last), projOut=mins(proj_out), over=over,
               planOut=mins(plan_out), overPlan=over_plan, paceCost=over - over_plan)
    slow = rr < CFG['SLOW_RATIO']; late = start_delay is not None and start_delay >= CFG['LATE_START_MIN']
    reason = 'slowLate' if slow and late else 'slow' if slow else 'late' if late else 'earlier'
    out['reason'] = reason
    out['status'] = 'flag' if over > 0 else 'watch' if over > -CFG['WATCH_MIN'] else 'ok'
    # graph series (minutes after local midnight, stop count)
    step = max(1, total // 40)
    out['plan'] = [[round(mins(dep_plan), 1), 0]] + [[round(mins(pe[k]), 1), k + 1] for k in range(0, total, step)] + [[round(mins(pe[-1]), 1), total]]
    out['act'] = [[round(mins(dep_act), 1) if dep_act else round(mins(first), 1), 0]] + [[round(mins(done_ae[k]), 1), k + 1] for k in range(0, n, step)] + [[round(mins(last), 1), n]]
    later = sorted(x['ae'] for x in drops if x.get('ae') and x['ae'] > T)
    out['after'] = [[round(mins(a), 1), n + i + 1] for i, a in enumerate(later)][::step] if later else []
    if later: out['after'].append([round(mins(later[-1]), 1), n + len(later)])
    out['capDone'] = n + len(later)
    if s and s.get('live'):
        L = s['live']; out['finalLast'] = mins(L['lastAt']) if L.get('finished') and L.get('lastAt') else None
        out['finalDriver'] = s['driver']
    return out

if __name__ == '__main__':
    res = {}
    for hh, mm in [(13, 30), (15, 0), (16, 30)]:
        T = at(hh, mm)
        rows = [analyze(c, T) for c in sorted(cap['details'])]
        res[f'{hh}:{mm:02d}'] = rows
    json.dump(dict(cfg=CFG, captured='2026-12-08 6:04-6:09 PM ET', res=res), open('/workspace/pace-check-design/replay.json', 'w'))
    from collections import Counter
    for k, rows in res.items():
        print(k, Counter(r['status'] for r in rows), Counter(r.get('reason') for r in rows if r['status'] == 'flag'))
