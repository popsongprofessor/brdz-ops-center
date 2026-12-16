import re
exec(open('compare.py').read().split('def parts')[0])
def parts(t):
    return re.findall(r'<style\b[^>]*>(.*?)</style>',t,re.S)
def markup(t):
    t=re.sub(r'<script\b.*?</script>','',t,flags=re.S); t=re.sub(r'<style\b.*?</style>','',t,flags=re.S)
    return re.findall(r'\bid="([^"]+)"',t)
for i in range(1,10):
    L=open(f'live-block-{i:02d}.html').read()
    base=cands[i][0]; T=open(base).read()
    bs=parts(T); ls=parts(L)
    ok=all(x in ls for x in bs)
    extra=[x[:60].replace('\n',' ') for x in ls if x not in bs]
    bid=markup(T); lid=markup(L)
    print(i,'base styles',len(bs),'all present in live:',ok,'| extra live styles:',len(extra), extra[:2])
    print('   base ids missing from live:',[x for x in bid if x not in lid][:10])
