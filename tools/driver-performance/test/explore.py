import json,datetime,collections
s=json.load(open('scorecard-snapshot.json'))
def d(v): return datetime.date.fromisoformat(v['__date']) if isinstance(v,dict) else v
rd=s['Route Days']; h={k:i for i,k in enumerate(rd[0])}
drv=s['Drivers']; dh={k:i for i,k in enumerate(drv[0])}
weeks=sorted(set(d(r[h['Week Start']]) for r in rd[1:]))
active={r[0]:r for r in drv[1:] if str(r[dh['In Rankings']]).upper()=='TRUE'}
num=lambda v: float(v) if isinstance(v,(int,float)) else 0.0
W=collections.defaultdict(lambda: collections.defaultdict(lambda: collections.Counter()))
for r in rd[1:]:
    i=r[h['Driver ID']]
    if i not in active or r[h['Counts: Efficiency']] is not True: continue
    a=W[i][d(r[h['Week Start']])]
    a['n']+=1; a['mo']+=num(r[h['Min Over / (Under)']])
    if num(r[h['Planned Min Rescued From Driver']])>0: a['resc']+=1
    if r[h['Counts: Over Block']] is True:
        a['ob_el']+=1
        if r[h['Over Block']] is True: a['ob']+=1
def pace(i, ws):
    s_=n=0
    for w in ws:
        a=W[i].get(w)
        if a: s_+=a['mo']; n+=a['n']
    return (s_/n if n else None), n
def resc(i, ws):
    s_=n=0
    for w in ws:
        a=W[i].get(w)
        if a: s_+=a['resc']; n+=a['n']
    return s_/n if n else None
def numv(x):
    try: return float(str(x).replace('+','').replace('%',''))/(100 if '%' in str(x) else 1)
    except: return 0
rows=[]
win=weeks[-6:]
for i,r in active.items():
    p6,n6=pace(i,win); p2,_=pace(i,weeks[-2:]); p1,n1=pace(i,weeks[-1:]); pearly,_=pace(i,weeks[-6:-2])
    rows.append(dict(id=i,stn=r[dh['Station']],p6=p6,p2=p2,p1=p1,pearly=pearly,n6=n6,n1=n1,resc6=resc(i,win),resc2=resc(i,weeks[-2:]),
        nine=r[dh['9mo Ranking']],rel=numv(r[dh['Reliability']]),aw=numv(r[dh['Awareness']]),ob=numv(r[dh['Over Block %']])))
HUL={o['id']:o['note'] for o in json.load(open('hu-labels.json')) if o['id']}
for x in rows: x['hu']=x['id'] in HUL
def cnt2(f):
    c=collections.Counter()
    for x in rows:
        if f(x): c['HU' if x['hu'] else 'other']+=1; c[x['stn']]+=1
    return dict(c)
first=collections.defaultdict(lambda: None)
for r in rd[1:]:
    i=r[h['Driver ID']]; w=d(r[h['Week Start']])
    if first[i] is None or w<first[i]: first[i]=w
for x in rows:
    x['first']=first[x['id']]; x['tenure_wk']=(weeks[-1]-first[x['id']]).days//7+1
