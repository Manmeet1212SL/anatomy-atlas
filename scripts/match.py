import json,collections,math
B=json.load(open('work/blend_objs.json'));O=json.load(open('work/obj_sig.json'))
ob=collections.defaultdict(list)
for k,v in O.items(): ob[(v['nv'],v['nf'])].append(k)
dim=lambda s:[s['mx'][i]-s['mn'][i] for i in range(3)]
res={};amb=[];none=[]
for b in B:
    c=ob.get((b['nv'],b['nf']),[])
    if not c: none.append(b['name']);continue
    if len(c)>1:
        # blend Z up, obj axes differ: compare sorted dims
        bd=sorted(dim(b))
        c=sorted(c,key=lambda k:sum(abs(x/ (sorted(dim(O[k]))[2] or 1)-y/(bd[2] or 1)) for x,y in zip(sorted(dim(O[k])),bd)))
        amb.append((b['name'],len(ob[(b['nv'],b['nf'])])))
    res[b['name']]=c[0]
print(len(res),'matched;',len(set(res.values())),'unique targets;',len(amb),'ambiguous;',len(none),'unmatched',none[:10])
json.dump(res,open('work/name_map.json','w'))
