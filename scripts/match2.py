import json,collections,itertools
import numpy as np
from scipy.optimize import linear_sum_assignment
B={b['name']:b for b in json.load(open('work/blend_objs.json')) if b['name']!='Plane'}
O=json.load(open('work/obj_sig.json'))
ctr=lambda s:(np.array(s['mn'])+np.array(s['mx']))/2
grp=collections.defaultdict(lambda:([],[]))
for n,b in B.items(): grp[(b['nv'],b['nf'])][0].append(n)
for k,v in O.items(): grp[(v['nv'],v['nf'])][1].append(k)
uni=[(g[0][0],g[1][0]) for g in grp.values() if len(g[0])==1 and len(g[1])==1]
print('unique pairs',len(uni))
A=np.array([ctr(O[o]) for b,o in uni]);Y=np.array([ctr(B[b]) for b,o in uni])
best=None
for perm in itertools.permutations(range(3)):
  for sg in itertools.product([1,-1],repeat=3):
    X=A[:,perm]*np.array(sg)
    X1=np.c_[X,np.ones(len(X))]
    sol,res,_,_=np.linalg.lstsq(X1,Y,rcond=None)
    err=np.abs(X1@sol-Y).mean()
    if best is None or err<best[0]: best=(err,perm,sg,sol)
err,perm,sg,sol=best;print('fit err',err,perm,sg,np.round(sol[:3],4).tolist() if False else '')
print(np.round(sol,4))
def pred(o): 
    x=ctr(O[o])[list(perm)]*np.array(sg); return np.r_[x,1]@sol
res={};bad=0
for k,(bs,os_) in grp.items():
    if not bs or not os_: continue
    C=np.array([[np.linalg.norm(pred(o)-ctr(B[b])) for o in os_] for b in bs])
    r,c=linear_sum_assignment(C)
    for i,j in zip(r,c):
        res[bs[i]]=os_[j]
        if C[i,j]>0.02: bad+=1
print(len(res),len(set(res.values())),'far matches >2cm:',bad)
json.dump(res,open('work/name_map.json','w'))
