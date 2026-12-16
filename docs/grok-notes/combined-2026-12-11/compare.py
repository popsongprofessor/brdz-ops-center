import re,hashlib,sys,difflib
W='/workspace/'
B=W+'brdz-ops-center-notes/live-backup-2026-12-08/'
cands={
1:[B+'block-01-main-dashboard-brdz-dash.html',W+'brdz-offer-cortex/next/block/offer-forecast-block.NEXT.html'],
2:[B+'block-02-driver-performance.html',W+'brdz-robot-script/blocks/drivers-block.html',W+'brdz-robot-script/blocks/drivers-block.NEXT.html'],
3:[W+'brdz-robot-script/blocks/vans-block.html',B+'block-03-van-planning.html',W+'brdz-robot-script/blocks/vans-block.NEXT.html'],
4:[B+'block-04-morning-count.html'],
5:[B+'block-05-dvic.html'],
6:[B+'block-06-late-rts.html',W+'ops-center-build/late-rts/late-rts-codeblock.final-2026-12-07b.html',W+'ops-center-build/late-rts/late-rts-codeblock.final-2026-12-07.html',W+'ops-center-build/late-rts/late-rts-codeblock.html',W+'ops-center-build/late-rts/late-rts-codeblock.draft-2026-12-07b.html',W+'lrts-audit/site/late-rts-codeblock.2026-12-11.html'],
7:[B+'block-07-edv-map.html'],
8:[W+'brdz-hr-tools/codeblock/hr-codeblock.html',W+'brdz-ops-center-notes/hr-publish-2026-12-08/block-08-hr-v1-backup.html',W+'brdz-hr-tools/codeblock/hr-codeblock.v1.1.0.bak',W+'brdz-hr-tools/codeblock/hr-codeblock-v1.3.0.html'],
9:[W+'brdz-onboarding-tool/codeblock/onboarding-codeblock.html'],
}
def parts(t):
    sc=re.findall(r'<script\b[^>]*>(.*?)</script>',t,re.S)
    st=re.findall(r'<style\b[^>]*>(.*?)</style>',t,re.S)
    return sc,st
def h(x): return hashlib.sha256(x.encode()).hexdigest()[:10]
for i in range(1,10):
    L=open(f'live-block-{i:02d}.html').read()
    ls,lt=parts(L)
    lsj='\n'.join(ls); ltj='\n'.join(lt)
    print(f'== block {i}: live scripts={len(ls)} ({len(lsj)}ch {h(lsj)}) styles={len(lt)} ({h(ltj)})')
    for c in cands[i]:
        try: T=open(c).read()
        except Exception as e: print('   missing',c); continue
        cs,ct=parts(T); csj='\n'.join(cs); ctj='\n'.join(ct)
        same_s = csj==lsj; same_t = ctj==ltj
        r=difflib.SequenceMatcher(None,csj,lsj,autojunk=False).quick_ratio() if not same_s else 1
        nd=0
        if not same_s:
            nd=sum(1 for l in difflib.unified_diff(csj.splitlines(),lsj.splitlines(),n=0) if l[:1] in '+-' and l[:3] not in('+++','---'))
        print(f'   {"SCRIPT=" if same_s else "script≠"} {"STYLE=" if same_t else "style≠"} difflines={nd} {c.replace(W,"")}')
