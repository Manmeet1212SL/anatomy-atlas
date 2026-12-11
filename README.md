# Anatomy Atlas
Hosted copy: `docs/index.html` (GitHub Pages). Local: open `dist/anatomy_atlas.html` (double-click; offline, one file, ~34 MB). Rebuild: `node tools/build.mjs` (run `npm i` in tools/ first).
- Data: BodyParts3D (CC BY 4.0, DBCLS). `raw_bp3d/` = source downloads; `work/name_map.json` = blend object -> FJ id (exact geometry match); `app/data/meta.json` = names and FMA ids.
- UI code in `app/src/` was written by Antigravity from `app/src/SPEC.md`, then reviewed and smoke-tested by Claude.
- Known limits: duplicate names exist (sub-parts merged into one structure); no Latin terms; some FMA names are generic; Latin only partly covered (see below).
- Latin names: `meta.json` fields `la` + `laSrc`. `sourced` = Wikidata/Uberon (TA-derived, scripts/latin*.py); `draft` = drafted by Claude (scripts/latin_draft.py), NOT verified against Terminologia Anatomica. ~57% coverage (all skeletal + muscular).
- Dissect game: `app/src/dissect.js` (missions by depth tier, exposure via ID-render, scoring). Rebuild after editing: `node tools/build.mjs`.
- Performance pipeline: `node tools/optimize.mjs 0.3 0.01` (simplify to ~2.0M tris + meshopt -> app/data/model_opt.glb), `node tools/precompute.mjs` (offline occlusion samples -> work/occlusion_raw.json; par/best-view pass in the session script that writes app/data/occlusion.json). Dissect runs entirely on that table (no raycast analysis, no GPU readback).
