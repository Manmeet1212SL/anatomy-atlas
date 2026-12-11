# Anatomy Atlas — round 2 spec (Latin names + Dissection game)

Existing app: see SPEC.md and the current index.html/style.css/app.js (working; keep every feature). Edit ONLY index.html, style.css, app.js and the NEW file dissect.js in this folder. No commands, no network.

## Build contract change
index.html must end with `<script src="app.js"></script><script src="dissect.js"></script>` (that exact order, literal tags; build inlines both). Keep `<link rel="stylesheet" href="style.css">`.
app.js must expose a small API as `window.AtlasAPI` (set once the model is ready, plus an `AtlasAPI.onReady(cb)` that fires immediately if already ready) so dissect.js does not touch app.js internals. Suggested members: `THREE`, `scene`, `camera`, `renderer`, `controls`, `structures` (Map name→{name, meta[], meshes[], sys, side, la, laSrc, bbox}), `render()` (request redraw), `selectStructure(s)`, `setStructureState(s,{visible,opacity,highlight})`, `flyTo(s)`, `showToast(msg)`, `storage` helpers, `getPickables()`. Design it as you see fit but keep it small and document it in a comment block.

## Part A — Latin names
`ANATOMY_META` entries now also carry `la` (Latin name, may be missing) and `laSrc` ('sourced' = from Wikidata/Terminologia Anatomica-derived data; 'draft' = AI-drafted, unverified). Coverage ~57% (all skeletal and muscular, ~40% of others). Never invent Latin yourself; if `la` is missing show nothing / "—".
1. Info card: show "Latin: <la>" under the English name; if laSrc==='draft' add a small "draft" badge with tooltip "AI-drafted, not yet verified against Terminologia Anatomica".
2. Search matches English OR Latin text (case/diacritic-insensitive).
3. Header toggle "Names: English | Latin | Both" (persist in localStorage) controlling tree labels, tooltips, info heading, and quiz text. Structures without Latin fall back to English.
4. Find It / Name It: option "Answer in Latin" (only draws from structures that have Latin; distractors also Latin).
5. Anki CSV gets a Latin column; JSON export/import unaffected.
6. Merge rule: when several meshes share a structure name, Latin is the same.

## Part B — Dissection game (new tab "Dissect", 4th mode tab)
A layer-by-layer virtual dissection. All logic in dissect.js (UI hooks in index.html/style.css; minimal glue in app.js).
Core mechanic: the user peels anatomy away to REACH a target. Outer layers hide inner ones, so they must work from the outside in.

1. **Start state**: all systems visible and opaque (a "whole body" cadaver view), colours per system as now. Dissect mode takes over the systems panel (restore the user's previous Explore visibility when leaving the tab).
2. **Tools** (toolbar buttons + keys 1–4): 
   - Scalpel/Remove (1): click removes the front-most (first raycast hit) visible structure with a short fly-away+fade animation; it goes to a "Tray" (list with restore buttons). 
   - Layer peel (2): removes a whole outer layer in one click (skin → superficial muscle → …) but each use costs extra points (it is the "bulk" shortcut). Define layers from system + depth: skin; muscular; then others — your choice, keep simple and document it.
   - Probe (3): click shows the name (English/Latin per setting) of the front-most structure without removing (free, limited to N per mission, e.g. 5).
   - Restore (4)/Ctrl+Z: put back the last removed structure (costs a small penalty).
3. **Missions**: 
   - Mission list generated from the data (not hard-coded), three tiers by depth: Easy = superficial muscles, bones near surface; Medium = deep muscles, organs, major bones behind muscle; Hard = nerves, arteries/veins, deep organs. Depth = how many other structures lie between the target and the closest of six axis-aligned viewpoints (use raycasts or bbox overlap tests; precompute lazily when entering Dissect, show a progress indicator).
   - Prompt: "Expose the <name>" (English/Latin per setting). Choose target pool by scope selector (system chips like quizzes) and tier. "Random case" button plus a "Daily case" seeded by the date.
   - Sandbox mode: free dissection, no score, just undo/restore.
4. **Exposure test** (the win condition): target counts as exposed when its visible fraction ≥ 60% from at least one of six canonical views (front/back/left/right/top/bottom). Compute with an ID render: render the scene with flat per-structure colours to a small (e.g. 256px) offscreen WebGLRenderTarget with that view's camera, read pixels, count target pixels; compare with the target alone (reference area, computed once per mission). Run it after every removal (debounced) — it must stay fast (<100 ms) with ~2200 meshes; use InstancedMesh? no — just override materials temporarily with a shared ID material per structure cached once. Also show a live "Exposure %" meter (best view).
5. **Damage rules**: removing a nervous or circulatory structure (not the target) whose bounding box lies within ~8 cm of the target's bbox = "damaged a neighbouring structure" (−100, red flash, toast). Removing the target itself = failed attempt (mission over, offer retry). Removing anything else is allowed but each removal costs −10. Probes cost −15 after the free N. Hint button: pulses an x-ray outline of the target for 3 s (−50).
6. **Scoring/results**: start 1000, subtract as above, time penalty −1/s after 60 s (floor 0). On success show a modal: stars (1–3, thresholds based on par = ceil(0.5 × number of structures in front of the target along the best view), documented), score, removals, damage, time, and a follow-up question: "Identify it" with 4 choices (English or Latin per setting) worth +200. Store best score per mission id (`target name + tier`) and a total career XP and level in `anatomyAtlas.dissect.*` localStorage; show a small leaderboard-of-self (top 5 bests).
7. **Feedback/feel**: scalpel cursor over the canvas while the tool is active, soft removal animation (200–300 ms), subtle sound-free UI (no audio), HUD top-centre with mission text, timer, exposure meter, score; tray panel at bottom/right. Reset button ("New body") restores everything.
8. **Study tie-in**: after each completed mission, add the target to a "Studied in Dissect" list (shown in the Dissect panel) and offer "Bookmark" (existing bookmark system).
9. Must work with the current layout (sidebar, docked info card at ≥1000px). Escape cancels current tool/modal. All controls are real buttons with labels; focus visible.

## Quality bar
No console errors, no external requests, no dead code, comments only for non-obvious logic. You cannot run a browser: re-read dissect.js and each edit carefully for runtime errors (null refs, wrong three.js API, async readback). Verify every `AtlasAPI` member you use in dissect.js is actually set in app.js. Final reply: short bullet list of what you built, API shape, and anything uncertain.
