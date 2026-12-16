from explore import *
g=lambda v,t: v is not None and v>t
for x in rows:
    x['redweeks']=sum(1 for w in weeks[-6:] if w in W[x['id']] and W[x['id']][w]['n'] and W[x['id']][w]['mo']/W[x['id']][w]['n']>100)
    x['n2']=sum(W[x['id']][w]['n'] for w in weeks[-2:] if w in W[x['id']])
P=dict(newWeeks=4, minDaysTR=3, recentRed=100, resc=.4, trPace=120, coachRecent=150, coachP6=80, improvedLatest=60, rescDG=.5, lowRoutes=3)
def model6(x,P=P):
    p6,p2,p1,pe=x['p6'],x['p2'],x['p1'],x['pearly']
    resc=x['resc6'] or 0
    new = x['tenure_wk'] <= P['newWeeks']
    red6 = g(p6,100); rec_red = g(p2,P['recentRed'])
    nl = x['nine']=='Low'
    cond = x['rel']>0.5 or x['aw']>2
    other = resc>=P['resc'] or nl or cond
    notes=[]
    low = x['n6'] < P['lowRoutes'] or x['n2'] == 0
    if low: notes.append('low route count, check data')
    tr_raw = g(p6,P['trPace']) or (red6 and rec_red and not new and other and x['n6']>=P['minDaysTR'])
    tr = tr_raw and not low and x['n6']>=P['minDaysTR'] and x['n2']>0
    rip = (not tr) and ((red6 and rec_red and not new) or (red6 and rec_red and new and other) or (tr_raw and low))
    coach = (not tr and not rip) and (red6 or (g(p2,P['coachRecent']) and g(p6,P['coachP6'])) or (nl and (g(p6,60) or cond or resc>=P['resc'])))
    core = tr or rip or coach
    improving = p1 is not None and p1 <= P['improvedLatest']
    prior = x.get('listed_before',False) or g(pe,100) or red6
    mon = prior and improving and not rip and not tr
    dg = (core or mon) and ((rec_red and g(p6,60)) or resc>=P['rescDG'] or nl)
    tags=[]
    if mon: tags.append('Monitor')
    if dg: tags.append('Downgrade')
    if coach: tags.append('Coach')
    if rip: tags.append('Required Improvement Plan')
    if tr: tags.append('Termination Review')
    return tags, notes
def ev6(P=P):
    res=collections.defaultdict(collections.Counter); listed=collections.Counter(); hu=collections.Counter(); combos=collections.Counter(); lown=0
    for x in rows:
        t,n=model6(x,P)
        for a in t: res[x['stn']][a]+=1
        if t: listed[x['stn']]+=1; combos[tuple(t)]+=1
        if n and t: lown+=1
        if x['hu']: hu['listed' if t else 'not']+=1
    return {k:dict(v) for k,v in res.items()}, dict(listed), dict(hu), dict(combos), lown
