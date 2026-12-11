import json,re,collections
meta=json.load(open('app/data/meta.json'))
wd={}
for b in json.load(open('work/latin_raw.json',encoding='utf8'))['results']['bindings']: wd.setdefault('FMA'+b['fma']['value'],b['la']['value'])
KW=r'^(os|ossa|musculus|musculi|m\.|arteria|arteriae|vena|venae|nervus|nervi|ligamentum|ligamenta|articulatio|articulationes|cartilago|cartilagines|glandula|glandulae|ductus|vertebra|vertebrae|costa|costae|pars|lobus|gyrus|nucleus|ventriculus|tendo|fascia|bursa|sinus|truncus|ramus|rami|plexus|ganglion|processus|facies|foramen|fossa|corpus|caput|cornu|musculus|digitus|phalanx|tunica|valva|atrium|vesica|ureter|urethra|hepar|ren|pulmo|cor|lien|oesophagus|gaster|intestinum|colon|rectum|cerebrum|cerebellum|pons|medulla|thalamus|hypothalamus|mesencephalon)\b'
lat=collections.defaultdict(list);cur=None;fmas=[];syn=[]
def flush():
    for f in fmas:
        lat['FMA'+f].extend(syn)
for line in open('work/uberon.obo',encoding='utf8'):
    if line.startswith('[Term]') or line.startswith('[Typedef]'):
        flush();fmas=[];syn=[]
    elif line.startswith('xref: FMA:'): fmas.append(line.split(':')[2].strip().split()[0])
    elif line.startswith('synonym: "'):
        s=line.split('"')[1]
        if re.search(KW,s,re.I): syn.append(s)
flush()
def clean(s): return s[0].upper()+s[1:]
out={};src=collections.Counter()
for m in meta:
    f=m['fma']
    if f in wd: out[f]=wd[f];src['wd']+=1;continue
    c=lat.get(f)
    if c: out[f]=clean(sorted(c,key=len)[0]);src['uberon']+=1
print(src,'covered fma',len(out),'meshes',sum(m['fma'] in out for m in meta),'/',len(meta))
json.dump(out,open('work/latin.json','w'),ensure_ascii=False)
import random;random.seed(1)
for m in random.sample([m for m in meta if m['fma'] in out],20): print(m['name'],'|',out[m['fma']])
