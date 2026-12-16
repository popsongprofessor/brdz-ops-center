from explore import *
g=lambda v,t: v is not None and v>t
def model5(x,P):
    p6,p2,p1,pe=x['p6'],x['p2'],x['p1'],x['pearly']
    resc=x['resc6'] or 0
    new = x['tenure_wk'] <= P['newWeeks']
    enough = x['n6'] >= P['minDays']
    red6 = g(p6,100)
    rec_red = g(p2,P['recentRed'])
    nl = x['nine']=='Low'
    cond = x['rel']>0.5 or x['aw']>2
    other = resc>=P['resc'] or nl or cond
    tags=[]
    tr = enough and red6 and rec_red and not new and (g(p6,P['vbad']) or other)
    rip = enough and (not tr) and ((red6 and rec_red and not new) or (red6 and rec_red and new and other))
    coach = (not tr and not rip) and ((red6) or (g(p2,P['coachRecent']) and g(p6,P['coachP6'])) or (nl and (g(p6,60) or cond or resc>=P['resc'])))
    core = tr or rip or coach
    if mon_only_latest := (p1 is not None and p1<=P['improvedLatest']): pass
    improving = p1 is not None and p1 <= P['improvedLatest']
    prior = x.get('listed_before',False) or g(pe,100) or red6
    mon = prior and improving and not rip and not tr
    dg = core and ((rec_red and g(p6,60)) or resc>=P['rescDG'] or nl)
    if mon: tags.append('Monitor')
    if dg: tags.append('Downgrade')
    if coach: tags.append('Coach')
    if rip: tags.append('Required Improvement Plan')
    if tr: tags.append('Termination Review')
    return tags
def ev(P, f=model5):
    res=collections.defaultdict(collections.Counter); listed=collections.Counter(); hu=collections.Counter(); combos=collections.Counter()
    for x in rows:
        t=f(x,P)
        for a in t: res[x['stn']][a]+=1
        if t: listed[x['stn']]+=1; combos[tuple(t)]+=1
        if x['hu']: hu['listed' if t else 'not']+=1
    return {k:dict(v) for k,v in res.items()}, dict(listed), dict(hu), dict(combos)
