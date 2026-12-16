from explore import *
g=lambda v,t: v is not None and v>t
def model(x, P):
    new = x['tenure_wk'] <= P['newWeeks']
    p6,p2,p1,pe = x['p6'],x['p2'],x['p1'],x['pearly']
    red6 = g(p6,100); rec_red = g(p2,100)
    resc = x['resc6'] or 0
    nl = x['nine']=='Low'
    cond = x['rel']>0.5 or x['aw']>2
    other_bad = resc>=P['resc'] or nl or cond
    tags=[]
    tr = red6 and rec_red and not new and (g(p6,P['vbad']) or other_bad)
    rip = (not tr) and ((red6 and rec_red and not new) or (red6 and rec_red and new and other_bad))
    coach = (not tr and not rip) and (red6 or (rec_red and g(p6,60)) or (nl and g(p6,60)))
    # Downgrade: one category actively harming finish times/scorecard
    dg = (rec_red and g(p6,60)) or resc>=P['rescDG']
    listed_before = x.get('listed_before', False)
    improving = p1 is not None and p1<=P['improvedLatest']
    prior_bad = listed_before or g(pe,100) or red6
    mon = prior_bad and improving and not (tr or rip)
    if dg: tags.append('Downgrade')
    if coach: tags.append('Coach')
    if rip: tags.append('Improvement Plan')
    if tr: tags.append('Termination Review')
    if mon: tags.append('Monitor')
    return tags
def evaluate(P):
    res=collections.defaultdict(collections.Counter); listed=collections.Counter(); hu=collections.Counter(); combos=collections.Counter()
    for x in rows:
        t=model(x,P); x['tags']=t
        for a in t: res[x['stn']][a]+=1
        if t: listed[x['stn']]+=1; combos[tuple(t)]+=1
        if x['hu']: hu['listed' if t else 'not']+=1
    return {k:dict(v) for k,v in res.items()}, dict(listed), dict(hu), combos
