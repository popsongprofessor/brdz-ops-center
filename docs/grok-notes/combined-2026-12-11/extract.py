import re,hashlib,html
s=open('live-page-2026-12-11.html',encoding='utf-8',errors='replace').read()
starts=[m.start() for m in re.finditer(r'<div class="sqs-block [^"]*sqs-block-code',s)]
ends=starts[1:]+[None]
for i,(a,b) in enumerate(zip(starts,ends),1):
    seg=s[a:b] if b else s[a:]
    # trim at end of page section for last
    m=re.search(r'<div class="sqs-block-content">',seg)
    inner=seg[m.end():] if m else seg
    if i==9:
        k=inner.find('</article>'); 
        if k>0: inner=inner[:k]
    open(f'live-block-{i:02d}.html','w').write(inner)
    print(i,len(inner))
