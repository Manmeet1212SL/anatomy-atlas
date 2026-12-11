import bpy,json
out=[]
col={}
for c in bpy.data.collections:
    for o in c.all_objects: col[o.name]=c.name
for o in bpy.data.objects:
    if o.type!='MESH': continue
    me=o.data
    xs=[o.matrix_world@v.co for v in me.vertices]
    if not xs: continue
    mn=[min(v[i] for v in xs) for i in range(3)]; mx=[max(v[i] for v in xs) for i in range(3)]
    out.append(dict(name=o.name,sys=col.get(o.name),nv=len(me.vertices),nf=len(me.polygons),mn=mn,mx=mx))
json.dump(out,open(r'C:/Users/laila/Desktop/MANMEET_OS_v0.1/04_PROJECTS/anatomy_atlas/work/blend_objs.json','w'))
print("DUMPED",len(out))
