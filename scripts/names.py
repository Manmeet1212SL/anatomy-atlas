import json,collections,csv
ep=collections.defaultdict(set);nm={}
for r in list(csv.reader(open('raw_bp3d/isa_element_parts.txt',encoding='utf8'),delimiter='\t'))[1:]:
    ep[r[0]].add(r[2]);nm[r[0]]=r[1]
en={r[0]:r[2] for r in list(csv.reader(open('raw_bp3d/isa_parts_list_e.txt',encoding='utf8'),delimiter='\t'))[1:]}
best={}
for c,s in ep.items():
    for f in s:
        if f not in best or len(s)<len(ep[best[f]]) : best[f]=c
mp=json.load(open('work/name_map.json'));B={b['name']:b for b in json.load(open('work/blend_objs.json'))}
out={};miss=0
for bn,fj in mp.items():
    c=best.get(fj)
    if not c: miss+=1;continue
    out[bn]=dict(fj=fj,fma=c,name=en.get(c) or nm[c],sys=B[bn]['sys'])
json.dump(out,open('work/meta.json','w'),indent=0)
print(len(out),'named; missing',miss)
import itertools
for k in list(out)[:8]+list(out)[900:906]+list(out)[1500:1506]: print(k,out[k])
print(collections.Counter(v['name'] for v in out.values()).most_common(5))
