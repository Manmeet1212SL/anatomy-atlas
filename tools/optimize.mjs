// Optimises app/data/model.glb -> app/data/model_opt.glb: simplify, drop unused data, meshopt-compress (fast decode on iPad).
import { NodeIO } from '@gltf-transform/core';
import { KHRDracoMeshCompression, EXTMeshoptCompression, KHRMeshQuantization } from '@gltf-transform/extensions';
import { weld, simplify, prune, dedup, quantize, meshopt } from '@gltf-transform/functions';
import draco3d from 'draco3dgltf'; import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import path from 'path'; import { fileURLToPath } from 'url'; import fs from 'fs';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const ratio = parseFloat(process.argv[2] || '0.3'), err = parseFloat(process.argv[3] || '0.01');
await MeshoptEncoder.ready; await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions([KHRDracoMeshCompression, EXTMeshoptCompression, KHRMeshQuantization])
  .registerDependencies({ 'draco3d.decoder': await draco3d.createDecoderModule(), 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(path.join(root, 'app/data/model.glb'));
const R = doc.getRoot();
for (const n of R.listNodes()) if (n.getName() === 'Plane') n.dispose();
for (const m of R.listMaterials()) m.dispose();                       // app assigns its own materials
for (const mesh of R.listMeshes()) for (const p of mesh.listPrimitives()) {
  p.setMaterial(null);
  for (const sem of p.listSemantics()) if (!['POSITION', 'NORMAL'].includes(sem)) p.setAttribute(sem, null);
}
await doc.transform(prune(), weld(), simplify({ simplifier: MeshoptSimplifier, ratio, error: err, lockBorder: false }), dedup(), quantize({ quantizePosition: 14, quantizeNormal: 10 }), meshopt({ encoder: MeshoptEncoder, level: 'high' }));
for (const e of R.listExtensionsUsed()) if (e.extensionName === 'KHR_draco_mesh_compression') e.dispose();
const out = path.join(root, 'app/data/model_opt.glb');
await io.write(out, doc);
let tris = 0; for (const m of R.listMeshes()) for (const p of m.listPrimitives()) tris += p.getIndices().getCount() / 3;
console.log('ratio', ratio, 'tris', tris, 'size MB', (fs.statSync(out).size / 1048576).toFixed(2));
