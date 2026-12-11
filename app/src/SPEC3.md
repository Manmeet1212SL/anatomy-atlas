# Anatomy Atlas — round 3: speed + a Dissect game people can actually play

Files you may edit: index.html, style.css, app.js, dissect.js (all in this folder). No commands, no network. Keep every non-Dissect feature working. Keep the build contract (index.html ends with app.js then dissect.js script tags; stylesheet link literal).
The model was simplified (2.0M triangles, meshopt-compressed); structure/mesh names and `userData.name` joins are unchanged.

## Part 1 — speed (app.js)
The scene has 2233 separate meshes, so draw calls / per-frame CPU are the bottleneck, especially on iPad.
- After the model is built: set `matrixAutoUpdate = false` on every mesh/group (update matrices once), and `scene.matrixWorldAutoUpdate = false` (re-enable only if you move something; the model is static except fly-away animations — handle those by setting matrixAutoUpdate true temporarily).
- Cap pixel ratio: `Math.min(devicePixelRatio, 1.5)` (1.25 on touch devices); `powerPreference:'high-performance'`; antialias only on non-touch.
- Never leave `material.transparent=true` on fully opaque materials (it forces sorting and kills early-z); toggle transparent/depthWrite only while opacity<1.
- Render on demand only (verify there is no always-on rAF loop when idle); damping: keep rendering only while controls are moving.
- Raycast only meshes that are currently visible and whose system is visible; do a cheap bounding-sphere/box prefilter. Build the pickable list incrementally, not per click.
- Avoid per-frame allocations in hot paths (reuse Vector3/Raycaster).
- Show the loading overlay with real stages: "Unpacking model…", "Building structures…", "Ready", and make the app interactive as early as possible (e.g. build the tree before heavy per-structure work if feasible).
Measure nothing; just apply these carefully and re-read for correctness.

## Part 2 — Dissect game rewrite (dissect.js + UI)
Delete the runtime depth-analysis and the GPU ID-render exposure test. A precomputed table now exists as global `ANATOMY_OCC`:
- `ANATOMY_OCC.names[i]` = structure name (index `i` = structure id; identical to the keys of `AtlasAPI.structures`, build a name→id map).
- `ANATOMY_OCC.structs[i]` = `null` or `{ v, par, bv }`:
  - `v` = array of 6 views (0 front, 1 back, 2 left-side, 3 right-side, 4 top, 5 bottom; directions in the GLB's original coordinates +Z,−Z,−X,+X,+Y,−Y — check the model's actual axes/`modelPivot` before mapping to camera placement). Each view is an array of ROWS; each row is one surface sample of structure i seen from that view and holds the array of structure ids that BLOCK it (lie in front of it). A sample is visible from that view iff every blocker in its row has been removed (a row `[]` = visible from the start).
  - `par` = minimum number of removals (greedy estimate) to expose ≥60% of samples from the best view `bv`; `null` if no usable view.
Core functions to implement on this data (pure, fast, no rendering):
- `exposure(i, removedSet)` = max over views of (rows whose blockers ⊆ removedSet) / rows.length. Win when exposure(target) ≥ 0.6.
- `isRenderable(i, removedSet)` = any view has at least one row with all blockers removed. Use this to CULL: only structures that are renderable (or the target ghost) are visible in the scene; everything buried stays hidden. Recompute only for structures affected by each removal (keep reverse index blocker→dependents) so a click costs well under 5 ms. This removes thousands of draw calls and makes the game fast. Newly exposed structures should fade in (150 ms).
- `blockers(target, removedSet)` = for best view, the not-yet-removed blockers of the cheapest rows (the ones needed to reach 60%), ordered by how many rows they unlock.

### Game design (make it self-explanatory and fun)
1. **Entry screen (Dissect tab)**: a short "How to play" card (3 steps with icons: 1 Read the case, 2 Tap structures to remove them from the outside in, 3 Expose the glowing target) shown the first time and re-openable with a "?" button. Big primary button "Start case". Difficulty = three clear cards: Easy (par 1–3 removals), Medium (4–6), Hard (7+), each with a one-line description and your best stars. Filters (system chips) collapsed under "Filters". Remove the "Missions/Sandbox" jargon: use "Cases" and "Free dissect". No loading/analysis wait at all.
2. **Target pool**: structures with `par` between the tier bounds, not skin, not in the obscure-name filter already used (tributary|branch|set of|segment|subdivision|decussation|mesoappendix|intermediate tendon), size not microscopic. Prefer structures that have Latin or are skeletal/muscular/organs for Easy. First ever case is a guided tutorial on a superficial muscle (biceps brachii if present, else any easy muscle) with blockers highlighted.
3. **Seeing the goal**: the target is ALWAYS visible as a glowing cyan x-ray ghost through the body (render the target mesh clone with depthTest=false, additive/transparent, pulsing) plus a label "TARGET" that follows it. Camera auto-flies to the best view `bv`. A "Re-centre" button returns to it.
4. **Controls (touch and mouse identical)**: default tool = REMOVE: a tap/click removes the front-most visible structure; dragging orbits; two-finger pinch/pan. No separate Orbit tool needed. Other tools in a compact bottom bar (big 48px buttons, icon + label): Remove (default), Peel layer (removes the whole outermost visible system layer; costs extra), Probe (tap = name only), Undo, Hint. Show the currently hovered/touched structure's name in a small chip before commit (on touch: long-press shows name, tap removes).
5. **Constant feedback**: top HUD, compact: case title ("Expose the <name>"), progress bar "Exposed 35% → 60% needed" driven by `exposure()`, removals count vs par ("5 removed · par 3"), timer, score. Toasts for events (+/- points). Removed structures fly off with a short fade and appear in a Tray with restore buttons.
6. **Hints**: free "Show blockers" toggle on Easy (tints blockers yellow); Hint button (−25) pulses the single best next structure to remove; on Medium/Hard hints cost more. Wrong-ish moves are never fatal: only cutting the TARGET itself fails the case (offer Undo instead of instant failure: "You cut the target! Undo?" with a one-click restore for −100).
7. **Damage rule** unchanged in spirit: removing a nervous/circulatory structure (not target) whose bbox is within ~8 cm of the target = −100 and red flash. (bbox from `AtlasAPI.structures`.)
8. **Win**: stars by removals vs `par` (≤par = 3★, ≤par+2 = 2★, else 1★), time bonus, damage penalty; compact modal that fits phones: stars, three stats, "Next case", "Retry", and an optional "Name it" bonus (4 choices, English/Latin per setting) worth +200. Save bests per `name|tier`, XP/level, studied list, as before (same localStorage keys).
9. **Free dissect** (sandbox): same culling and tools, no target, no score, Undo/Reset.
10. Leaving the tab restores the Explore state exactly as before. Esc cancels modals.
Everything must be usable on an iPad in portrait and landscape (bottom toolbar thumb-reachable, 44px+ targets, no hover reliance, no keyboard reliance).

## Quality bar
No console errors, no network. Re-read all edits for runtime errors (you cannot run a browser). Check every `AtlasAPI` member you use exists in app.js (add small members if needed and document them). Final reply: concise bullet list of what you changed and any doubts.
