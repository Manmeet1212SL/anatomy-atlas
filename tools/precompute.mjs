// Offline occlusion data for the Dissect game -> app/data/occlusion.json
// For each structure: sample points on its surface; for each of 6 axis views, which OTHER structures lie in front of each sample.
import { NodeIO } from '@gltf-transform/core';
import { EXTMeshoptCompression, KHRMeshQuantization } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import fs from 'fs'; import path from 'path'; import { fileURLToPath } from 'url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const K = 16;                                   // samples per structure
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions([EXTMeshoptCompression, KHRMeshQuantization]).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const doc = await io.read(path.join(root, 'app/data/model_opt.glb'));
const meta = JSON.parse(fs.readFileSync(path.join(root, 'app/data/meta.json'), 'utf8'));
const byId = new Map(meta.map(m => [m.id, m]));
const names = [...new Set(meta.map(m => m.name))].sort(); const sIdx = new Map(names.map((n, i) => [n, i]));
// merged world-space geometry + triangle -> structure index
const pos = [], idx = [], tri2s = []; let base = 0;
for (const node of doc.getRoot().listNodes()) {
  const mesh = node.getMesh(); if (!mesh) continue; const m = byId.get(node.getName()); if (!m) continue;
  const s = sIdx.get(m.name), mw = new THREE.Matrix4().fromArray(node.getWorldMatrix());
  for (const p of mesh.listPrimitives()) {
    const P = p.getAttribute('POSITION'), I = p.getIndices(), v = new THREE.Vector3(), a = [0, 0, 0];
    for (let i = 0; i < P.getCount(); i++) { P.getElement(i, a); v.set(a[0], a[1], a[2]).applyMatrix4(mw); pos.push(v.x, v.y, v.z); }
    for (let i = 0; i < I.getCount(); i++) idx.push(I.getScalar(i) + base);
    for (let i = 0; i < I.getCount() / 3; i++) tri2s.push(s);
    base += P.getCount();
  }
}
console.log('tris', tri2s.length, 'structures', names.length);
const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx);
const bvh = new MeshBVH(geo, { maxLeafSize: 8, indirect: true });
// seeded RNG
let seed = 12345; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const trisOf = names.map(() => []); tri2s.forEach((s, t) => trisOf[s].push(t));
const P = geo.attributes.position, I = geo.index;
const VIEWS = [[0, 0, 1], [0, 0, -1], [-1, 0, 0], [1, 0, 0], [0, 1, 0], [0, -1, 0]]; // front(+z), back, left(-x... patient), right, top, bottom
const ray = new THREE.Ray(), A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), n = new THREE.Vector3(), pt = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
const out = { names, views: VIEWS, structs: [] };
for (let s = 0; s < names.length; s++) {
  const T = trisOf[s]; if (!T.length) { out.structs.push(null); continue; }
  const areas = T.map(t => { A.fromBufferAttribute(P, I.getX(3 * t)); B.fromBufferAttribute(P, I.getX(3 * t + 1)); C.fromBufferAttribute(P, I.getX(3 * t + 2)); return e1.subVectors(B, A).cross(e2.subVectors(C, A)).length() / 2; });
  const cum = []; areas.reduce((a, x, i) => (cum[i] = a + x), 0); const total = cum[cum.length - 1] || 1;
  const samples = [];
  for (let k = 0; k < K; k++) {
    const r = rnd() * total; let lo = 0, hi = cum.length - 1; while (lo < hi) { const mid = (lo + hi) >> 1; if (cum[mid] < r) lo = mid + 1; else hi = mid; }
    const t = T[lo]; A.fromBufferAttribute(P, I.getX(3 * t)); B.fromBufferAttribute(P, I.getX(3 * t + 1)); C.fromBufferAttribute(P, I.getX(3 * t + 2));
    let u = rnd(), w = rnd(); if (u + w > 1) { u = 1 - u; w = 1 - w; }
    pt.copy(A).addScaledVector(e1.subVectors(B, A), u).addScaledVector(e2.subVectors(C, A), w);
    n.crossVectors(e1.subVectors(B, A), e2.subVectors(C, A)).normalize();
    samples.push({ p: pt.clone(), n: n.clone() });
  }
  const views = [];
  VIEWS.forEach((d, vi) => {
    const dir = new THREE.Vector3(...d), rows = [];
    for (const sm of samples) {
      const facing = Math.abs(sm.n.dot(dir));                       // two-sided: normals in BodyParts3D meshes are not reliably outward
      if (facing < 0.25) continue;
      ray.origin.copy(sm.p).addScaledVector(dir, 1e-4); ray.direction.copy(dir);
      const hits = bvh.raycast(ray, THREE.DoubleSide), set = new Set();
      for (const h of hits) { const o = tri2s[h.faceIndex]; if (o !== s) set.add(o); }
      rows.push([...set]);
    }
    views.push(rows);
  });
  out.structs.push(views);
  if (s % 200 === 0) console.log('struct', s, '/', names.length);
}
fs.writeFileSync(path.join(root, 'work/occlusion_raw.json'), JSON.stringify(out));
console.log('raw MB', (fs.statSync(path.join(root, 'work/occlusion_raw.json')).size / 1048576).toFixed(1));
