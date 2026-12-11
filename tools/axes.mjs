import { NodeIO } from '@gltf-transform/core';
import { EXTMeshoptCompression, KHRMeshQuantization } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer'; import * as THREE from 'three'; import fs from 'fs';
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions([EXTMeshoptCompression, KHRMeshQuantization]).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const doc = await io.read('../app/data/model_opt.glb');
const want = { skull: 'frontal bone', femur: 'right femur', sternum: 'body of sternum', lknee: 'left patella', rknee: 'right patella', spine: 'first lumbar vertebra', foot: 'right calcaneus' };
const meta = JSON.parse(fs.readFileSync('../app/data/meta.json')); const idToName = new Map(meta.map(m => [m.id, m.name]));
const box = {}; const all = new THREE.Box3();
for (const node of doc.getRoot().listNodes()) { const mesh = node.getMesh(); if (!mesh) continue; const nm = idToName.get(node.getName()); const mw = new THREE.Matrix4().fromArray(node.getWorldMatrix());
  for (const p of mesh.listPrimitives()) { const P = p.getAttribute('POSITION'), a = [0,0,0], v = new THREE.Vector3(); for (let i = 0; i < P.getCount(); i += 7) { P.getElement(i, a); v.set(...a).applyMatrix4(mw); all.expandByPoint(v); for (const [k, w] of Object.entries(want)) if (nm === w) (box[k] ||= new THREE.Box3()).expandByPoint(v); } } }
console.log('all', all.min.toArray().map(x=>+x.toFixed(2)), all.max.toArray().map(x=>+x.toFixed(2)));
for (const [k, b] of Object.entries(box)) console.log(k, b.getCenter(new THREE.Vector3()).toArray().map(x=>+x.toFixed(2)));
