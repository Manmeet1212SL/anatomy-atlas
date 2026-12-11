# Anatomy Atlas — UI spec (for Antigravity)

Goal: a single-file offline 3D human anatomy **study** app, a free replacement for paid atlases
(Complete Anatomy / Visible Body). Student use: explore, look up, quiz yourself, keep notes.
You write ONLY these three files in `app/src/`: `index.html`, `style.css`, `app.js`. Plain browser JS, no frameworks, no CDN, no network.
`tools/build.mjs` (already done, do not edit) inlines them with the data into `dist/anatomy_atlas.html`.

## index.html must contain exactly
`<link rel="stylesheet" href="style.css">` in head and `<script src="app.js"></script>` at end of body (build replaces these literally).

## Globals available to app.js (provided by build)
- `LIB.THREE`, `LIB.OrbitControls`, `LIB.GLTFLoader`, `LIB.DRACOLoader` (three.js r17x bundle).
- `ANATOMY_META`: array of 2233 `{id, name, fma, sys, side, base}`. `sys` ∈ skeletal, muscular, circulatory, nervous, respiratory, digestive, endocrine, renal, reproductive, integumentary. `side` ∈ "left" | "right" | "". `base` = name without left/right prefix. Names are real BodyParts3D/FMA English names ("right psoas major"). Several meshes can share a name (sub-parts); handle duplicates (e.g. merge them into one "structure" keyed by `name`).
- `getModelBuffer()` → ArrayBuffer of the GLB. `makeGLTFLoader()` → GLTFLoader (Draco works offline). Load with `makeGLTFLoader().parse(getModelBuffer(), '', cb, errCb)`.
- **Join mesh → meta with `mesh.userData.name === meta.id`** (NOT `mesh.name`; it is sanitised). All 2233 match. Ignore non-mesh nodes / any mesh without meta.
- Model is in metres, roughly 1.6–1.8 m tall; auto-fit camera to bounding box (check which axis is up from the bounds). Meshes have no useful materials: replace with your own `MeshStandardMaterial` per system, cloned per structure so each can be highlighted / faded independently. Sensible colours: bone ivory, muscle red-brown, arteries/veins red/blue (circulatory one colour is fine), nerves yellow, lungs/airway pink, digestive tan, etc. Skin must be translucent by default (it hides everything).

## Required features (all of them)
1. **Viewport**: orbit/zoom/pan, smooth, resize-safe, good lighting (hemisphere + 2 directional), dark neutral background. 2233 meshes: set `frustumCulled`, avoid per-frame work, render on demand or cheap loop. Loading screen with progress text while parsing.
2. **Systems panel**: checkbox + opacity slider per system, "solo" button, "show all / hide all". Default view: skeletal + muscular visible, skin hidden/ghost, others off.
3. **Layer peel slider**: one slider "depth" that progressively reveals skin → muscle → bone (fades outer systems).
4. **Search + structure tree**: search box filters by name (case-insensitive, instant). Tree: system → base name (left/right grouped as one row with L/R chips). Click row = select. Per-row eye toggle. Handle 2233 rows without lag (virtualise or limit render to filtered/expanded).
5. **Selection**: click mesh in 3D selects its structure (raycast; ignore hidden/transparent-off meshes). Selected structure highlighted (emissive/colour), others dimmed to ~15% while "focus mode" is on (toggle). Info card: name, system, side, FMA id (link text only, no network), "Hide", "Isolate", "Focus camera" (fly to it), notes textarea (autosaved), bookmark star.
6. **Hover label**: tooltip with name following the cursor.
7. **Study modes** (tabs):
   - **Find it**: show a name; user clicks the right structure in 3D (accept either side if the prompt omits side). Instant right/wrong feedback, flash the correct one, streak + score.
   - **Name it**: highlight a structure (others dimmed, camera on it), 4 multiple-choice names (distractors from the same system).
   - Quiz scope selector: system(s) + optional "only bookmarked" + "only ones I missed".
   - Per-structure stats (seen/correct) in `localStorage`; "missed" list = structures with more wrong than right. Simple Leitner-style weighting so missed ones come up more.
8. **Cross-section**: clipping plane slider along the vertical axis (and a toggle for sagittal/coronal/axial plane), with cap not required.
9. **View presets**: front, back, left, right, top, bottom, reset. Optional auto-rotate toggle.
10. **Notes / bookmarks / quiz stats** persisted in `localStorage` (key prefix `anatomyAtlas.`) with **Export / Import JSON** buttons (notes, bookmarks, stats) and **Export Anki CSV** (name; system; FMA id; notes) of bookmarked or all structures.
11. **Keyboard**: `/` focus search, `Esc` clear selection, `H` hide selected, `I` isolate, `R` reset view.
12. **Footer/about** line, always visible or in an About dialog: "Model data: BodyParts3D, © The Database Center for Life Science, licensed CC BY 4.0 (dbcls.rois.ac.jp)". Names are English FMA terms; no Latin terminology in this data.
13. Responsive layout: sidebar left (collapsible) on desktop; usable at 1280x720. Accessible: real buttons/labels, visible focus, contrast AA.

## Quality bar
- No console errors. No external requests. Works when opened as a file.
- Keep code organised in sections with short comments; no dead code.
- Do not touch any file outside `app/src/`. You cannot run a browser; instead re-read your code carefully for runtime errors (undefined vars, null DOM refs, wrong three.js API usage) before finishing.
- Final reply: bullet list of what you built and anything you were unsure about (do not paste code).
