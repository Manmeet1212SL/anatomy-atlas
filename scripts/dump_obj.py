import zipfile,json,re
z=zipfile.ZipFile('raw_bp3d/isa_BP3D_4.0_obj_99.zip')
out={}
for n in z.namelist():
    if not n.endswith('.obj'): continue
    vs=[];nf=0
    for l in z.read(n).decode('latin1').splitlines():
        if l.startswith('v '): vs.append(tuple(map(float,l.split()[1:4])))
        elif l.startswith('f '): nf+=1
    if not vs: continue
    out[n.split('/')[-1][:-4]]=dict(nv=len(vs),nf=nf,mn=[min(v[i] for v in vs) for i in range(3)],mx=[max(v[i] for v in vs) for i in range(3)])
json.dump(out,open('work/obj_sig.json','w'));print(len(out))
