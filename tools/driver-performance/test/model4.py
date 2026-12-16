from model3 import *
def model4(x, P):
    new = x['tenure_wk'] <= P['newWeeks']
    p6,p2,p1,pe = x['p6'],x['p2'],x['p1'],x['pearly']
    red6 = g(p6,100); rec_red = g(p2,100)
    resc = x['resc6'] or 0
    nl = x['nine']=='Low'
    cond = x['rel']>0.5 or x['aw']>2
    other_bad = resc>=P['resc'] or nl or cond
    tr = red6 and rec_red and not new and (g(p6,P['vbad']) or other_bad)
    rip = (not tr) and ((red6 and rec_red and not new) or (red6 and rec_red and new and other_bad))
    # Coach: really bad (red) over 6 weeks but not yet RIP/TR — new drivers, or the last 2 weeks improved;
    # or clearly slipping lately (last 2 weeks very bad) with a yellow 6-wk average
    coach = (not tr and not rip) and (red6 or (g(p2,P['recVbad']) and g(p6,P['coachP6'])))
    core = tr or rip or coach
    dg = (rec_red and g(p6,60)) or resc>=P['rescDG']
    improving = p1 is not None and p1<=P['improvedLatest']
    mon = (x.get('listed_before',False) or g(pe,100) or red6) and improving
    tags=[]
    if mon: tags.append('Monitor')
    if dg and (core or mon or P.get('dgAlone')): tags.append('Downgrade')
    if coach: tags.append('Coach')
    if rip: tags.append('Improvement Plan')
    if tr: tags.append('Termination Review')
    return tags
def ev4(P):
    res=collections.defaultdict(collections.Counter); listed=collections.Counter(); hu=collections.Counter(); combos=collections.Counter()
    for x in rows:
        t=model4(x,P)
        for a in t: res[x['stn']][a]+=1
        if t: listed[x['stn']]+=1; combos[tuple(t)]+=1
        if x['hu']: hu['listed' if t else 'not']+=1
    return {k:dict(v) for k,v in res.items()}, dict(listed), dict(hu), combos
