# Drafted Latin (TA98-style) for names with no sourced Latin. Marked laSrc='draft' in meta.json. Unverified against TA98.
import json,re
meta=json.load(open('app/data/meta.json'))
ORD={'first':'primus','second':'secundus','third':'tertius','fourth':'quartus','fifth':'quintus','sixth':'sextus','seventh':'septimus','eighth':'octavus','ninth':'nonus','tenth':'decimus','eleventh':'undecimus','twelfth':'duodecimus'}
ORDF={k:v[:-2]+'a' if v.endswith('us') else v for k,v in ORD.items()}   # feminine (costa, vertebra)
ORDN={k:v[:-2]+'um' for k,v in ORD.items()}                             # neuter (os metacarpi)
ROM={'first':'I','second':'II','third':'III','fourth':'IV','fifth':'V'}
D={
'capitate':'Os capitatum','hamate':'Os hamatum','lunate':'Os lunatum','pisiform':'Os pisiforme','scaphoid':'Os scaphoideum','trapezoid':'Os trapezoideum','triquetral':'Os triquetrum',
'manubrium':'Manubrium sterni','navicular bone of foot':'Os naviculare','sesamoid bone of foot':'Os sesamoideum pedis','intervertebral disk':'Discus intervertebralis',
'lateral nasal cartilage':'Cartilago nasi lateralis','major alar cartilage':'Cartilago alaris major',
'subdivision of pharynx':'Pharynx',
'calcaneal tendon':'Tendo calcaneus','conus elasticus':'Conus elasticus','decussation':'Decussatio','digastric':'Musculus digastricus','external oblique':'Musculus obliquus externus abdominis',
'first rib':'Costa prima','cervical rotator':'Musculi rotatores cervicis','thoracic rotator':'Musculi rotatores thoracis','lumbar rotator':'Musculi rotatores lumborum',
'abdominal part of pectoralis major':'Musculus pectoralis major, pars abdominalis','clavicular part of pectoralis major':'Musculus pectoralis major, pars clavicularis','sternocostal part of pectoralis major':'Musculus pectoralis major, pars sternocostalis',
'acromial part of deltoid':'Musculus deltoideus, pars acromialis','clavicular part of deltoid':'Musculus deltoideus, pars clavicularis','spinal part of deltoid':'Musculus deltoideus, pars spinalis',
'ascending part of trapezius':'Musculus trapezius, pars ascendens','descending part of trapezius':'Musculus trapezius, pars descendens','transverse part of trapezius':'Musculus trapezius, pars transversa',
'long head of biceps brachii':'Musculus biceps brachii, caput longum','short head of biceps brachii':'Musculus biceps brachii, caput breve',
'long head of triceps brachii':'Musculus triceps brachii, caput longum','lateral head of triceps brachii':'Musculus triceps brachii, caput laterale','medial head of triceps brachii':'Musculus triceps brachii, caput mediale',
'long head of biceps femoris':'Musculus biceps femoris, caput longum','short head of biceps femoris':'Musculus biceps femoris, caput breve',
'lateral head of gastrocnemius':'Musculus gastrocnemius, caput laterale','medial head of gastrocnemius':'Musculus gastrocnemius, caput mediale',
'humeral head of pronator teres':'Musculus pronator teres, caput humerale','ulnar head of pronator teres':'Musculus pronator teres, caput ulnare',
'humeral head of flexor carpi ulnaris':'Musculus flexor carpi ulnaris, caput humerale','ulnar head of flexor carpi ulnaris':'Musculus flexor carpi ulnaris, caput ulnare',
'oblique head of adductor hallucis':'Musculus adductor hallucis, caput obliquum','transverse head of adductor hallucis':'Musculus adductor hallucis, caput transversum',
'oblique head of adductor pollicis':'Musculus adductor pollicis, caput obliquum','transverse head of adductor pollicis':'Musculus adductor pollicis, caput transversum',
'lateral head of flexor hallucis brevis':'Musculus flexor hallucis brevis, caput laterale','medial head of flexor hallucis brevis':'Musculus flexor hallucis brevis, caput mediale','superficial head of flexor pollicis brevis':'Musculus flexor pollicis brevis, caput superficiale',
'abductor digiti minimi of foot':'Musculus abductor digiti minimi pedis','abductor digiti minimi of hand':'Musculus abductor digiti minimi manus','flexor digiti minimi brevis of foot':'Musculus flexor digiti minimi brevis pedis','flexor digiti minimi brevis of hand':'Musculus flexor digiti minimi brevis manus','opponens digiti minimi of hand':'Musculus opponens digiti minimi manus',
'first lumbrical of foot':'Musculus lumbricalis primus pedis','second lumbrical of foot':'Musculus lumbricalis secundus pedis','third lumbrical of foot':'Musculus lumbricalis tertius pedis','fourth lumbrical of foot':'Musculus lumbricalis quartus pedis',
'first plantar interosseous of foot':'Musculus interosseus plantaris primus','second plantar interosseous of foot':'Musculus interosseus plantaris secundus','third plantar interosseous of foot':'Musculus interosseus plantaris tertius',
'set of lumbricals of hand':'Musculi lumbricales manus','set of dorsal interossei of hand':'Musculi interossei dorsales manus','set of palmar interossei of hand':'Musculi interossei palmares',
'set of anterior cervical intertransversarii':'Musculi intertransversarii anteriores cervicis','set of posterior cervical intertransversarii':'Musculi intertransversarii posteriores cervicis',
'lateral lumbar intertransversarius':'Musculus intertransversarius lateralis lumborum','medial lumbar intertransversarius':'Musculus intertransversarius medialis lumborum',
'set of interspinales cervicis':'Musculi interspinales cervicis','set of interspinales lumborum':'Musculi interspinales lumborum','interspinalis thoracis':'Musculi interspinales thoracis',
'set of levatores costarum breves':'Musculi levatores costarum breves','set of levatores costarum longi':'Musculi levatores costarum longi',
'flexor retinaculum of wrist':'Retinaculum flexorum manus','extrinsic ligament of larynx':'Ligamenta laryngis extrinseca','long plantar ligament':'Ligamentum plantare longum','stylohyoid ligament':'Ligamentum stylohyoideum','vocal ligament':'Ligamentum vocale','thyrohyoid membrane':'Membrana thyrohyoidea',
'pharyngeal raphe':'Raphe pharyngis','pterygomandibular raphe':'Raphe pterygomandibularis','intermediate tendon':'Tendo intermedius','tendinous arch of levator ani':'Arcus tendineus musculi levatoris ani',
'tendon of levator palpebrae superioris':'Tendo musculi levatoris palpebrae superioris','tarsal plate of lower eyelid':'Tarsus inferior','tarsal plate of upper eyelid':'Tarsus superior',
'gingiva of lower jaw':'Gingiva mandibularis','gingiva of upper jaw':'Gingiva maxillaris','mesoappendix':'Mesoappendix','transverse mesocolon':'Mesocolon transversum','perineal muscle':'Musculi perinei',
'inferior oblique':'Musculus obliquus inferior bulbi','superior oblique':'Musculus obliquus superior bulbi','inferior rectus':'Musculus rectus inferior bulbi','superior rectus':'Musculus rectus superior bulbi','lateral rectus':'Musculus rectus lateralis bulbi','medial rectus':'Musculus rectus medialis bulbi',
'inferior oblique part of longus colli':'Musculus longus colli, pars obliqua inferior','superior oblique part of longus colli':'Musculus longus colli, pars obliqua superior','vertical intermediate part of longus colli':'Musculus longus colli, pars verticalis',
'inferior pharyngeal constrictor':'Musculus constrictor pharyngis inferior','middle pharyngeal constrictor':'Musculus constrictor pharyngis medius','superior pharyngeal constrictor':'Musculus constrictor pharyngis superior',
'lateral crico-arytenoid':'Musculus cricoarytenoideus lateralis','posterior crico-arytenoid':'Musculus cricoarytenoideus posterior','thyro-arytenoid':'Musculus thyroarytenoideus','oblique arytenoid':'Musculus arytenoideus obliquus',
'oblique part of cricothyroid':'Musculus cricothyroideus, pars obliqua','straight part of cricothyroid':'Musculus cricothyroideus, pars recta',
'fibularis brevis':'Musculus fibularis brevis','sternocleidomastoid':'Musculus sternocleidomastoideus','sternohyoid':'Musculus sternohyoideus','sternothyroid':'Musculus sternothyroideus','thyrohyoid':'Musculus thyrohyoideus','stylohyoid':'Musculus stylohyoideus','omohyoid':'Musculus omohyoideus','geniohyoid':'Musculus geniohyoideus','mylohyoid':'Musculus mylohyoideus','platysma':'Platysma',
'serratus anterior':'Musculus serratus anterior','tensor fasciae latae':'Musculus tensor fasciae latae','tensor veli palatini':'Musculus tensor veli palatini','levator palpebrae superioris':'Musculus levator palpebrae superioris','levator scapulae':'Musculus levator scapulae',
'rhomboid major':'Musculus rhomboideus major','rhomboid minor':'Musculus rhomboideus minor','iliocostalis cervicis':'Musculus iliocostalis cervicis','iliocostalis lumborum':'Musculus iliocostalis lumborum','iliocostalis thoracis':'Musculus iliocostalis thoracis',
'psoas major':'Musculus psoas major','iliacus':'Musculus iliacus','gluteus maximus':'Musculus gluteus maximus','gluteus medius':'Musculus gluteus medius','gluteus minimus':'Musculus gluteus minimus','vocalis':'Musculus vocalis',
}
def sided(m,l):
    return l
cnt=0
def draft(m):
    n=m['base'].lower();s=m['sys']
    if n in D: return D[n]
    mt=re.fullmatch(r'(\w+) (rib|costal cartilage|thoracic vertebra|cervical vertebra|lumbar vertebra|metacarpal bone|metatarsal bone)',n)
    if mt:
        o,t=mt.groups()
        i=list(ORD).index(o)+1
        if t=='rib': return f'Costa {ORDF[o]}'
        if t=='costal cartilage': return f'Cartilago costalis {ORDF[o]}'
        if t=='thoracic vertebra': return f'Vertebra thoracica {ORDF[o]} (T{i})'
        if t=='cervical vertebra': return f'Vertebra cervicalis (C{i})'
        if t=='lumbar vertebra': return f'Vertebra lumbalis (L{i})'
        if t=='metacarpal bone': return f'Os metacarpi {ROM[o]}'
        return f'Os metatarsi {ROM[o]}'
    mt=re.fullmatch(r'intervertebral disk of (axis)',n)
    if mt:
        t=mt.group(1);return 'Discus intervertebralis (C2–C3)' if t=='axis' else None
    mt=re.fullmatch(r'intervertebral disk of (\w+) (cervical|thoracic|lumbar) vertebra',n)
    if mt:
        o,r=mt.groups();k={'cervical':'C','thoracic':'T','lumbar':'L'}[r];i=list(ORD).index(o)+1;nxt={'C':'T' if i==7 else 'C','T':'L' if i==12 else 'T','L':'S' if i==5 else 'L'}[k]
        return f'Discus intervertebralis ({k}{i}–{nxt}{1 if nxt!=k else i+1})'
    mt=re.fullmatch(r'(distal|middle|proximal) phalanx of (.+)',n)
    if mt:
        p,f=mt.groups();pp={'distal':'distalis','middle':'media','proximal':'proximalis'}[p]
        dig={'big toe':'hallucis','thumb':'pollicis','index finger':'digiti secundi manus','middle finger':'digiti tertii manus','ring finger':'digiti quarti manus','little finger':'digiti quinti manus','second toe':'digiti secundi pedis','third toe':'digiti tertii pedis','fourth toe':'digiti quarti pedis','little toe':'digiti quinti pedis'}[f]
        return f'Phalanx {pp} {dig}'
    mt=re.fullmatch(r'(upper|lower) (central|lateral) secondary incisor tooth',n)
    if mt: return 'Dens incisivus '+('medialis' if mt.group(2)=='central' else 'lateralis')+(' maxillaris' if mt.group(1)=='upper' else ' mandibularis')
    mt=re.fullmatch(r'(upper|lower) secondary canine tooth',n)
    if mt: return 'Dens caninus '+('maxillaris' if mt.group(1)=='upper' else 'mandibularis')
    mt=re.fullmatch(r'(upper|lower) (first|second) secondary (premolar|molar) tooth',n)
    if mt: return f"Dens {'praemolaris' if mt.group(3)=='premolar' else 'molaris'} {ORD[mt.group(2)]} {'maxillaris' if mt.group(1)=='upper' else 'mandibularis'}"
    if s=='muscular' and not re.search(r'\b(of|part|head|ligament|membrane|set|raphe|tendon)\b',n):
        # Latin-form English muscle names: TA uses "Musculus <name>" with masculine/neuter -us/-i endings already Latin
        w=n.split()
        if re.match(r'^[a-z]+(us|is|or|ior|ior|ens|ix|as|ae|um|i)$',w[0]) or len(w)>1: return 'Musculus '+n
    return None
c=0;un=[]
for m in meta:
    if 'la' in m: m['laSrc']='sourced';continue
    d=draft(m)
    if d:
        if m['side'] and not re.search(r'dext|sin',d): d+=' ('+{'left':'sin.','right':'dext.'}[m['side']]+')'
        m['la']=d;m['laSrc']='draft';c+=1
    elif m['sys'] in('skeletal','muscular'): un.append(m['base'])
json.dump(meta,open('app/data/meta.json','w'),separators=(',',':'),ensure_ascii=False)
tot=sum('la' in m for m in meta);print('drafted',c,'total',tot,'/',len(meta));print('unmapped skel/musc',sorted(set(un))[:30])
import random;random.seed(3)
for m in random.sample([m for m in meta if m.get('laSrc')=='draft'],14):print(m['name'],'|',m['la'])
