// Builds ../dist/anatomy_atlas.html: one self-contained file (no server, no internet).
import { build } from 'esbuild';
import fs from 'fs'; import path from 'path'; import { fileURLToPath } from 'url';
const here = path.dirname(fileURLToPath(import.meta.url)), root = path.join(here, '..');
const r = (...p) => path.join(root, ...p);
const lib = (await build({ entryPoints: [path.join(here, 'lib.js')], bundle: true, minify: true, format: 'iife', write: false, define: { 'import.meta.url': '"http://localhost/"' } })).outputFiles[0].text;
const b64 = f => fs.readFileSync(f).toString('base64');
const glue = `
window.ANATOMY_META = ${fs.readFileSync(r('app/data/meta.json'), 'utf8')};
window.ANATOMY_OCC = ${fs.readFileSync(r('app/data/occlusion.json'), 'utf8')};
(function(){
  const model = "${b64(r('app/data/model_opt.glb'))}";
  // getModelBuffer(): ArrayBuffer of the meshopt-compressed GLB. makeGLTFLoader(): GLTFLoader with the meshopt decoder.
  window.getModelBuffer = () => Uint8Array.from(atob(model), c => c.charCodeAt(0)).buffer;
  window.makeGLTFLoader = () => { const gl = new LIB.GLTFLoader(); gl.setMeshoptDecoder(LIB.MeshoptDecoder); return gl; };
})();`;
let html = fs.readFileSync(r('app/src/index.html'), 'utf8');
const css = fs.readFileSync(r('app/src/style.css'), 'utf8'), js = fs.readFileSync(r('app/src/app.js'), 'utf8');
html = html.replace('<link rel="stylesheet" href="style.css">', () => `<style>${css}</style>`)
  .replace('<script src="app.js"></script>', () => `<script>${lib}</script><script>${glue}</script><script>${js}</script>`)
  .replace('<script src="dissect.js"></script>', () => `<script>${fs.existsSync(r('app/src/dissect.js')) ? fs.readFileSync(r('app/src/dissect.js'), 'utf8') : ''}</script>`);
if (html.includes('href="style.css"') || html.includes('src="app.js"') || html.includes('src="dissect.js"')) throw new Error('index.html must contain exactly <link rel="stylesheet" href="style.css"> and <script src="app.js"></script>');
fs.mkdirSync(r('dist'), { recursive: true });
fs.writeFileSync(r('dist/anatomy_atlas.html'), html);
console.log('built dist/anatomy_atlas.html', (fs.statSync(r('dist/anatomy_atlas.html')).size / 1048576).toFixed(1) + ' MB');
