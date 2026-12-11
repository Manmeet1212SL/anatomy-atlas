import json,urllib.request,urllib.parse
q='''SELECT ?fma ?la ?ta WHERE { ?i wdt:P1402 ?fma . OPTIONAL { ?i rdfs:label ?la FILTER(lang(?la)="la") } OPTIONAL { ?i wdt:P1323 ?ta } FILTER(BOUND(?la)) }'''
u='https://query.wikidata.org/sparql?format=json&query='+urllib.parse.quote(q)
r=urllib.request.urlopen(urllib.request.Request(u,headers={'User-Agent':'anatomy-atlas-study/0.1'}),timeout=120)
d=json.load(r)['results']['bindings']
out={}
for b in d: out.setdefault('FMA'+b['fma']['value'],b['la']['value'])
json.dump(out,open('work/latin_wd.json','w'),ensure_ascii=False)
meta=json.load(open('app/data/meta.json'))
print(len(d),len(out),'covered',sum(m['fma'] in out for m in meta),'of',len(meta))
for m in meta[:400:40]: print(m['name'],'->',out.get(m['fma']))
