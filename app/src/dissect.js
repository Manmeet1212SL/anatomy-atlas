(() => {
  'use strict';

  if (!window.AtlasAPI) return;

  // =========================================================================
  // Constants
  // =========================================================================
  const EXPOSURE_WIN_RATIO = 0.6;
  const DAMAGE_DIST_METERS = 0.08; // ~8 cm around target bounding box
  const BASE_SCORE = 1000;
  const REMOVAL_PENALTY = 10;
  const PEEL_PENALTY = 60;
  const RESTORE_PENALTY = 15;
  const DAMAGE_PENALTY = 100;
  const TARGET_CUT_PENALTY = 100;
  const IDENTIFY_BONUS = 200;
  const HINT_COSTS = { easy: 25, medium: 50, hard: 75 };

  const REMOVE_ANIM_MS = 220;
  const FADE_IN_MS = 150;
  const HINT_PULSE_MS = 3200;
  const NOOP = () => {};

  // ANATOMY_OCC views in GLB's original coordinates:
  // 0: front (+Z), 1: back (-Z), 2: left-side (-X), 3: right-side (+X), 4: top (+Y), 5: bottom (-Y)
  const GLB_VIEW_DIRS = [
    [0, 0, 1],
    [0, 0, -1],
    [-1, 0, 0],
    [1, 0, 0],
    [0, 1, 0],
    [0, -1, 0],
  ];

  const OBSCURE_NAME_RE = /\b(tributary|branch|branches|set of|segment|subdivision|decussation|mesoappendix|intermediate tendon)\b/i;
  const EASY_PREF_SYS = new Set(['skeletal', 'muscular', 'digestive', 'respiratory', 'renal']);

  const TIER_DEFS = [
    { id: 'easy', label: 'Easy', parLabel: 'Par 1–3', desc: 'Superficial muscles, bones & organs' },
    { id: 'medium', label: 'Medium', parLabel: 'Par 4–6', desc: 'Mid-depth vessels, nerves & viscera' },
    { id: 'hard', label: 'Hard', parLabel: 'Par 7+', desc: 'Deep neurovascular & thoracic parts' },
  ];

  // =========================================================================
  // Initialization inside AtlasAPI.onReady
  // =========================================================================
  window.AtlasAPI.onReady((api) => {
    const THREE = api.THREE;
    const PREFIX = api.storage.prefix;
    const DISSECT_KEYS = {
      bests: PREFIX + 'dissect.bests',
      xp: PREFIX + 'dissect.xp',
      studied: PREFIX + 'dissect.studied',
      prefs: PREFIX + 'dissect.prefs',
    };

    const dom = {
      pane: document.getElementById('dissect-pane'),
      hud: document.getElementById('dissect-hud'),
      tray: document.getElementById('dissect-tray'),
      flash: document.getElementById('dissect-flash'),
      bottomBar: document.getElementById('dissect-bottom-bar'),
      targetLabel: document.getElementById('dissect-target-label'),
      hoverChip: document.getElementById('dissect-hover-chip'),
    };

    if (!dom.pane || !dom.hud || !dom.tray || !dom.bottomBar) return;

    const allStructures = Array.from(api.structures.values());
    const savedPrefs = api.storage.load(DISSECT_KEYS.prefs, {});
    const initialSystems = Array.isArray(savedPrefs.systems) && savedPrefs.systems.length
      ? savedPrefs.systems.filter((s) => api.systemConfig[s] && s !== 'integumentary')
      : api.systemOrder.filter((s) => s !== 'integumentary');

    // =======================================================================
    // Precomputed Occlusion Data (ANATOMY_OCC) & Reverse Index
    // =======================================================================
    const hasOcc = typeof ANATOMY_OCC !== 'undefined' && ANATOMY_OCC && Array.isArray(ANATOMY_OCC.names) && Array.isArray(ANATOMY_OCC.structs);
    const occNames = hasOcc ? ANATOMY_OCC.names : [];
    const occStructs = hasOcc ? ANATOMY_OCC.structs : [];
    const N = occNames.length;

    const nameToId = new Map();
    const idToStruct = new Array(N);
    const structToId = new Map();

    for (let i = 0; i < N; i++) {
      const nm = occNames[i];
      nameToId.set(nm, i);
      const s = api.structures.get(nm) || null;
      idToStruct[i] = s;
      if (s) structToId.set(s, i);
    }

    let indexBuilt = false;
    let dependentsOf = null;
    let renderableFlags = new Uint8Array(N);
    let eligibleTargets = [];

    // Precompute bounding-box sizes once for target filtering
    const _tmpSize = new THREE.Vector3();
    for (let i = 0; i < allStructures.length; i++) {
      const s = allStructures[i];
      if (s.box && !s.box.isEmpty()) {
        s.box.getSize(_tmpSize);
        s.dissectSize = Math.max(_tmpSize.x, _tmpSize.y, _tmpSize.z);
      } else {
        s.dissectSize = 0;
      }
    }

    function ensureOccIndex() {
      if (indexBuilt) return;
      indexBuilt = true;

      dependentsOf = Array.from({ length: N }, () => []);
      const seenBlockers = new Set();
      const eligible = [];

      for (let i = 0; i < N; i++) {
        const entry = occStructs[i];
        if (!entry || !entry.v) continue;

        seenBlockers.clear();
        for (let v = 0; v < entry.v.length; v++) {
          const rows = entry.v[v];
          if (!rows) continue;
          for (let r = 0; r < rows.length; r++) {
            const row = rows[r];
            for (let k = 0; k < row.length; k++) {
              seenBlockers.add(row[k]);
            }
          }
        }
        for (const b of seenBlockers) {
          if (b >= 0 && b < N && b !== i) {
            dependentsOf[b].push(i);
          }
        }

        const s = idToStruct[i];
        if (!s || s.sys === 'integumentary') continue;
        if (entry.par == null || entry.par < 1) continue;
        if (OBSCURE_NAME_RE.test(s.name)) continue;
        if (s.dissectSize < 0.022) continue;

        s.dissectId = i;
        s.dissectPar = entry.par;
        s.dissectBv = typeof entry.bv === 'number' ? entry.bv : 0;
        if (entry.par <= 3) s.dissectTier = 'easy';
        else if (entry.par <= 6) s.dissectTier = 'medium';
        else s.dissectTier = 'hard';
        eligible.push(s);
      }

      eligible.sort((a, b) => a.name.localeCompare(b.name));
      eligibleTargets = eligible;
    }

    // =======================================================================
    // Core Pure Functions on ANATOMY_OCC
    // =======================================================================
    function exposure(structId, removedSet) {
      const entry = occStructs[structId];
      if (!entry || !entry.v) return 0;
      let best = 0;
      const views = entry.v;
      for (let v = 0; v < views.length; v++) {
        const rows = views[v];
        if (!rows || rows.length === 0) continue;
        let visibleRows = 0;
        for (let r = 0; r < rows.length; r++) {
          const row = rows[r];
          let clear = true;
          for (let k = 0; k < row.length; k++) {
            if (!removedSet.has(row[k])) {
              clear = false;
              break;
            }
          }
          if (clear) visibleRows++;
        }
        const ratio = visibleRows / rows.length;
        if (ratio > best) best = ratio;
      }
      return best;
    }

    function isRenderable(structId, removedSet) {
      const entry = occStructs[structId];
      if (!entry || !entry.v) return false;
      const views = entry.v;
      for (let v = 0; v < views.length; v++) {
        const rows = views[v];
        if (!rows || rows.length === 0) continue;
        for (let r = 0; r < rows.length; r++) {
          const row = rows[r];
          let clear = true;
          for (let k = 0; k < row.length; k++) {
            if (!removedSet.has(row[k])) {
              clear = false;
              break;
            }
          }
          if (clear) return true;
        }
      }
      return false;
    }

    function blockers(targetId, removedSet) {
      const entry = occStructs[targetId];
      if (!entry || !entry.v) return [];
      const bv = typeof entry.bv === 'number' && entry.v[entry.bv] && entry.v[entry.bv].length
        ? entry.bv
        : entry.v.findIndex((rows) => rows && rows.length > 0);
      if (bv < 0) return [];
      const rows = entry.v[bv];
      if (!rows || rows.length === 0) return [];

      const needed = Math.ceil(EXPOSURE_WIN_RATIO * rows.length);
      let alreadyVisible = 0;
      const pending = [];

      for (let r = 0; r < rows.length; r++) {
        const row = rows[r];
        const rem = [];
        for (let k = 0; k < row.length; k++) {
          const bid = row[k];
          if (!removedSet.has(bid)) rem.push(bid);
        }
        if (rem.length === 0) {
          alreadyVisible++;
        } else {
          pending.push(rem);
        }
      }

      const needMore = needed - alreadyVisible;
      if (needMore <= 0) return [];

      pending.sort((a, b) => a.length - b.length);
      const cheapest = pending.slice(0, needMore);

      const unlockCounts = new Map();
      const totalCounts = new Map();
      for (let i = 0; i < cheapest.length; i++) {
        const rem = cheapest[i];
        for (let k = 0; k < rem.length; k++) {
          const bid = rem[k];
          unlockCounts.set(bid, (unlockCounts.get(bid) || 0) + 1);
        }
      }
      for (let i = 0; i < pending.length; i++) {
        const rem = pending[i];
        for (let k = 0; k < rem.length; k++) {
          const bid = rem[k];
          if (unlockCounts.has(bid)) {
            totalCounts.set(bid, (totalCounts.get(bid) || 0) + 1);
          }
        }
      }

      return Array.from(unlockCounts.keys()).sort((a, b) => {
        const d1 = (unlockCounts.get(b) || 0) - (unlockCounts.get(a) || 0);
        if (d1 !== 0) return d1;
        return (totalCounts.get(b) || 0) - (totalCounts.get(a) || 0);
      });
    }

    // =======================================================================
    // State
    // =======================================================================
    const state = {
      active: false,
      savedExploreSnapshot: null,
      playMode: savedPrefs.playMode === 'sandbox' ? 'sandbox' : 'cases', // 'cases' | 'sandbox'
      tier: savedPrefs.tier === 'medium' || savedPrefs.tier === 'hard' ? savedPrefs.tier : 'easy',
      scopeSystems: new Set(initialSystems.length ? initialSystems : ['skeletal', 'muscular']),
      filtersOpen: false,
      showHowTo: !savedPrefs.seenHowTo,
      tutorialDone: Boolean(savedPrefs.tutorialDone),

      tool: 'remove', // 'remove' | 'probe'
      showBlockers: false,
      trayCollapsed: typeof window !== 'undefined' && window.innerWidth < 900,

      // Active run
      runActive: false,
      missionStatus: 'idle', // 'idle' | 'playing' | 'pausedCut' | 'won'
      target: null,
      targetId: -1,
      targetPar: 1,
      targetBv: 0,
      exposureRatio: 0,

      removedStack: [],
      removedIdSet: new Set(),
      removingAnims: new Map(), // struct -> { startTime, deltas }
      fadingInAnims: new Map(), // struct -> { startTime }
      blockerStructs: new Set(),

      penaltyTotal: 0,
      removalsCount: 0,
      damageCount: 0,
      hintUses: 0,
      elapsedBeforePauseMs: 0,
      runStartMs: 0,
      timerHandle: null,

      // Ghost & Hint FX
      ghostGroup: null,
      ghostMat: null,
      hintStruct: null,
      hintUntil: 0,
      lastPulseRenderMs: 0,
      flashHandle: null,

      // Hover / Long-press chip
      hoverStruct: null,
      hoveredNow: null,

      // Career & Study persistence (same keys as round 2)
      bests: api.storage.load(DISSECT_KEYS.bests, {}),
      xp: Number(api.storage.load(DISSECT_KEYS.xp, 0)) || 0,
      studied: api.storage.load(DISSECT_KEYS.studied, []),
    };

    // Scratch math objects (reused to avoid per-frame allocations)
    const _projVec = new THREE.Vector3();
    const _dirVec = new THREE.Vector3();
    const _camSize = new THREE.Vector3();
    const _camEndPos = new THREE.Vector3();
    const _outwardVec = new THREE.Vector3();
    const _worldEndVec = new THREE.Vector3();
    const _p0 = new THREE.Vector3();
    const _p1 = new THREE.Vector3();
    const _finishedRemove = [];
    const _finishedFade = [];

    // =======================================================================
    // Helpers
    // =======================================================================
    function savePrefs() {
      api.storage.save(DISSECT_KEYS.prefs, {
        playMode: state.playMode,
        tier: state.tier,
        systems: Array.from(state.scopeSystems),
        seenHowTo: !state.showHowTo,
        tutorialDone: state.tutorialDone,
      });
    }

    function escapeHtml(str) {
      return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    }

    function formatTime(totalSeconds) {
      const s = Math.max(0, Math.floor(totalSeconds));
      const m = Math.floor(s / 60);
      const r = s % 60;
      return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
    }

    function getElapsedSeconds() {
      let ms = state.elapsedBeforePauseMs;
      if (state.missionStatus === 'playing' && state.runStartMs > 0) {
        ms += performance.now() - state.runStartMs;
      }
      return ms / 1000;
    }

    function computeTimeBonus(elapsedSec) {
      return Math.max(0, Math.round((90 - elapsedSec) * 2));
    }

    function computeScore(includeTimeBonus = false) {
      if (state.playMode === 'sandbox') return 0;
      const bonus = includeTimeBonus ? computeTimeBonus(getElapsedSeconds()) : 0;
      return Math.max(0, BASE_SCORE - state.penaltyTotal + bonus);
    }

    function computeStars(removals, par) {
      if (removals <= par) return 3;
      if (removals <= par + 2) return 2;
      return 1;
    }

    function getLevelInfo(xp) {
      const level = Math.floor(xp / 1000) + 1;
      const inLevel = xp % 1000;
      return { level, inLevel, nextLevelXp: 1000 };
    }

    function bboxDistance(boxA, boxB) {
      const dx = Math.max(0, boxA.min.x - boxB.max.x, boxB.min.x - boxA.max.x);
      const dy = Math.max(0, boxA.min.y - boxB.max.y, boxB.min.y - boxA.max.y);
      const dz = Math.max(0, boxA.min.z - boxB.max.z, boxB.min.z - boxA.max.z);
      return Math.hypot(dx, dy, dz);
    }

    function hashString(str) {
      let h = 2166136261;
      for (let i = 0; i < str.length; i++) {
        h ^= str.charCodeAt(i);
        h = Math.imul(h, 16777619);
      }
      return h >>> 0;
    }

    function getTodaySeedStr() {
      const d = new Date();
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return `${y}-${m}-${day}`;
    }

    function getHintCost() {
      return HINT_COSTS[state.tier] || 25;
    }

    function triggerDamageFlash() {
      dom.flash.classList.remove('hidden');
      void dom.flash.offsetWidth;
      dom.flash.classList.add('active');
      clearTimeout(state.flashHandle);
      state.flashHandle = setTimeout(() => {
        dom.flash.classList.remove('active');
        setTimeout(() => {
          if (!dom.flash.classList.contains('active')) {
            dom.flash.classList.add('hidden');
          }
        }, 200);
      }, 240);
    }

    function updateCanvasCursor() {
      const c = api.canvas;
      c.classList.remove('cursor-scalpel', 'cursor-peel', 'cursor-probe');
      if (!state.active || !state.runActive) return;
      if (state.tool === 'remove') c.classList.add('cursor-scalpel');
      else if (state.tool === 'probe') c.classList.add('cursor-probe');
    }

    function setTool(nextTool) {
      state.tool = nextTool;
      updateCanvasCursor();
      renderBottomBar();
    }

    function getWorldViewDir(viewIdx, outVec) {
      const raw = GLB_VIEW_DIRS[viewIdx] || GLB_VIEW_DIRS[0];
      outVec.set(raw[0], raw[1], raw[2]);
      const root = api.modelRoot;
      if (root) {
        outVec.applyQuaternion(root.quaternion);
      }
      outVec.normalize();
      if (Math.abs(outVec.y) > 0.98) {
        outVec.z += 0.04;
        outVec.normalize();
      }
      return outVec;
    }

    function flyToBestView(target) {
      if (!target || !target.box || target.box.isEmpty()) {
        api.setCameraPreset('reset');
        return;
      }
      const dir = getWorldViewDir(state.targetBv, _dirVec);
      target.box.getSize(_camSize);
      const maxDim = Math.max(_camSize.x, _camSize.y, _camSize.z, 0.06);
      const fovRad = THREE.MathUtils.degToRad(api.camera.fov);
      const dist = Math.min(
        api.defaultCamDist * 0.95,
        Math.max(0.45, (maxDim / 2) / Math.tan(fovRad / 2) * 3.1)
      );
      _camEndPos.copy(target.center).addScaledVector(dir, dist);
      api.tweenCamera(_camEndPos, target.center, 460);
    }

    // =======================================================================
    // Target Pool Selection
    // =======================================================================
    function getPool(tierOverride) {
      ensureOccIndex();
      const tier = tierOverride || state.tier;
      return eligibleTargets.filter(
        (s) => state.scopeSystems.has(s.sys) && s.dissectTier === tier
      );
    }

    function pickTutorialTarget() {
      ensureOccIndex();
      const biceps = eligibleTargets.find(
        (s) => s.sys === 'muscular' && /biceps brachii/i.test(s.name) && s.dissectPar <= 4
      ) || eligibleTargets.find((s) => /biceps brachii/i.test(s.name));
      if (biceps) return biceps;

      const easyMuscles = eligibleTargets
        .filter((s) => s.sys === 'muscular' && s.dissectTier === 'easy')
        .sort((a, b) => a.dissectPar - b.dissectPar);
      if (easyMuscles.length > 0) return easyMuscles[0];
      return eligibleTargets[0] || null;
    }

    function pickWeightedRandomTarget(pool) {
      const candidates = pool.length > 1 && state.target
        ? pool.filter((s) => s !== state.target)
        : pool;
      if (candidates.length === 0) return null;

      if (state.tier === 'easy') {
        const preferred = candidates.filter((s) => Boolean(s.la) || EASY_PREF_SYS.has(s.sys));
        if (preferred.length > 0 && Math.random() < 0.85) {
          return preferred[Math.floor(Math.random() * preferred.length)];
        }
      }
      return candidates[Math.floor(Math.random() * candidates.length)];
    }

    // =======================================================================
    // Culling, Fade-in, Fly-away, Blocker Tinting & Target Ghost
    // =======================================================================
    function cacheOriginalMeshPositions() {
      for (let i = 0; i < allStructures.length; i++) {
        const meshes = allStructures[i].meshes;
        for (let j = 0; j < meshes.length; j++) {
          const m = meshes[j];
          if (!m.userData.dissectOrigPos) {
            m.userData.dissectOrigPos = m.position.clone();
          }
        }
      }
    }

    function setMeshMatrixLive(s, live) {
      for (let i = 0; i < s.meshes.length; i++) {
        const m = s.meshes[i];
        m.matrixAutoUpdate = live;
        if (!live) {
          m.updateMatrix();
          m.updateMatrixWorld(false);
        }
      }
    }

    function resetStructureTransformAndMat(s, visible) {
      s.visible = visible;
      for (let i = 0; i < s.meshes.length; i++) {
        const m = s.meshes[i];
        if (m.userData.dissectOrigPos) {
          m.position.copy(m.userData.dissectOrigPos);
        }
        m.visible = visible;
        m.matrixAutoUpdate = false;
        m.updateMatrix();
        m.updateMatrixWorld(false);
      }
      s.material.opacity = 1.0;
      if (s.material.transparent || !s.material.depthWrite) {
        s.material.transparent = false;
        s.material.depthWrite = true;
        s.material.needsUpdate = true;
      }
      s.material.emissive.setHex(0x000000);
      s.material.emissiveIntensity = 0;
    }

    function applyInitialCullState() {
      ensureOccIndex();
      cacheOriginalMeshPositions();
      state.removingAnims.clear();
      state.fadingInAnims.clear();
      renderableFlags.fill(0);

      for (let i = 0; i < N; i++) {
        const s = idToStruct[i];
        if (!s) continue;
        const removed = state.removedIdSet.has(i);
        const rend = !removed && isRenderable(i, state.removedIdSet);
        renderableFlags[i] = rend ? 1 : 0;
        resetStructureTransformAndMat(s, rend);
      }

      // Hide any structure missing from ANATOMY_OCC
      for (let i = 0; i < allStructures.length; i++) {
        const s = allStructures[i];
        if (!structToId.has(s)) {
          resetStructureTransformAndMat(s, false);
        }
      }

      api.syncPickables();
      refreshBlockerHighlights();
      api.render();
    }

    function updateDependentsOnRemove(removedId) {
      const deps = dependentsOf ? dependentsOf[removedId] : null;
      if (!deps) return;
      const now = performance.now();
      let pickablesChanged = false;

      for (let k = 0; k < deps.length; k++) {
        const depId = deps[k];
        if (state.removedIdSet.has(depId) || renderableFlags[depId]) continue;
        if (isRenderable(depId, state.removedIdSet)) {
          renderableFlags[depId] = 1;
          const depStruct = idToStruct[depId];
          if (depStruct) {
            startFadeIn(depStruct, now);
            pickablesChanged = true;
          }
        }
      }

      if (pickablesChanged) api.syncPickables();
    }

    function updateDependentsOnRestore(restoredId) {
      const restoredStruct = idToStruct[restoredId];
      let pickablesChanged = false;

      if (restoredStruct) {
        state.removingAnims.delete(restoredStruct);
        const rend = isRenderable(restoredId, state.removedIdSet);
        renderableFlags[restoredId] = rend ? 1 : 0;
        resetStructureTransformAndMat(restoredStruct, rend);
        pickablesChanged = true;
      }

      const deps = dependentsOf ? dependentsOf[restoredId] : null;
      if (deps) {
        for (let k = 0; k < deps.length; k++) {
          const depId = deps[k];
          if (state.removedIdSet.has(depId) || !renderableFlags[depId]) continue;
          if (!isRenderable(depId, state.removedIdSet)) {
            renderableFlags[depId] = 0;
            const depStruct = idToStruct[depId];
            if (depStruct) {
              state.fadingInAnims.delete(depStruct);
              resetStructureTransformAndMat(depStruct, false);
              pickablesChanged = true;
            }
          }
        }
      }

      if (pickablesChanged) api.syncPickables();
    }

    function startFadeIn(s, now) {
      if (state.removingAnims.has(s)) return;
      s.visible = true;
      for (let i = 0; i < s.meshes.length; i++) {
        const m = s.meshes[i];
        if (m.userData.dissectOrigPos) m.position.copy(m.userData.dissectOrigPos);
        m.visible = true;
      }
      s.material.opacity = 0.02;
      if (!s.material.transparent || s.material.depthWrite) {
        s.material.transparent = true;
        s.material.depthWrite = false;
        s.material.needsUpdate = true;
      }
      state.fadingInAnims.set(s, { startTime: now });
      api.render();
    }

    function refreshBlockerHighlights() {
      // Clear previous blocker tints
      for (const s of state.blockerStructs) {
        if (s !== state.hintStruct && s.material.emissiveIntensity !== 0) {
          s.material.emissive.setHex(0x000000);
          s.material.emissiveIntensity = 0;
        }
      }
      state.blockerStructs.clear();

      if (
        !state.active ||
        state.playMode !== 'cases' ||
        !state.showBlockers ||
        state.targetId < 0 ||
        state.missionStatus !== 'playing'
      ) {
        api.render();
        return;
      }

      const blockerIds = blockers(state.targetId, state.removedIdSet);
      for (let i = 0; i < blockerIds.length; i++) {
        const bid = blockerIds[i];
        const bs = idToStruct[bid];
        if (!bs || state.removedIdSet.has(bid)) continue;
        state.blockerStructs.add(bs);
        if (bs !== state.hintStruct) {
          bs.material.emissive.setHex(0xfacc15);
          bs.material.emissiveIntensity = 0.55;
        }
      }
      api.render();
    }

    function clearGhostOverlay() {
      if (state.ghostGroup) {
        api.scene.remove(state.ghostGroup);
        state.ghostGroup = null;
      }
      if (state.ghostMat) {
        state.ghostMat.dispose();
        state.ghostMat = null;
      }
      if (dom.targetLabel) dom.targetLabel.classList.add('hidden');
    }

    function createTargetGhost(target) {
      clearGhostOverlay();
      if (!target) return;

      const group = new THREE.Group();
      const mat = new THREE.MeshBasicMaterial({
        color: 0x22d3ee,
        transparent: true,
        opacity: 0.36,
        depthTest: false,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });

      api.modelPivot.updateMatrixWorld(true);
      for (let i = 0; i < target.meshes.length; i++) {
        const origMesh = target.meshes[i];
        const xm = new THREE.Mesh(origMesh.geometry, mat);
        xm.matrixAutoUpdate = false;
        xm.matrix.copy(origMesh.matrixWorld);
        xm.renderOrder = 998;
        xm.frustumCulled = false;
        xm.raycast = NOOP;
        group.add(xm);
      }
      group.matrixAutoUpdate = false;
      group.updateMatrix();
      group.updateMatrixWorld(true);

      api.scene.add(group);
      state.ghostGroup = group;
      state.ghostMat = mat;
      updateTargetLabel();
      api.render();
    }

    function updateTargetLabel() {
      if (!dom.targetLabel) return;
      if (!state.active || state.playMode !== 'cases' || !state.target || !state.runActive) {
        dom.targetLabel.classList.add('hidden');
        return;
      }
      const rect = api.canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) {
        dom.targetLabel.classList.add('hidden');
        return;
      }

      api.camera.updateMatrixWorld();
      _projVec.copy(state.target.center).project(api.camera);
      if (_projVec.z > 1 || _projVec.z < -1) {
        dom.targetLabel.classList.add('hidden');
        return;
      }

      const x = (_projVec.x * 0.5 + 0.5) * rect.width;
      const y = (-_projVec.y * 0.5 + 0.5) * rect.height;
      if (x < -40 || x > rect.width + 40 || y < -30 || y > rect.height + 30) {
        dom.targetLabel.classList.add('hidden');
        return;
      }

      const clampedX = Math.max(36, Math.min(rect.width - 36, x));
      const clampedY = Math.max(24, Math.min(rect.height - 24, y - 16));
      dom.targetLabel.style.transform = `translate(${Math.round(clampedX)}px, ${Math.round(clampedY)}px) translate(-50%, -100%)`;
      dom.targetLabel.classList.remove('hidden');
    }

    function clearHintHighlight() {
      state.hintUntil = 0;
      if (state.hintStruct) {
        const hs = state.hintStruct;
        state.hintStruct = null;
        if (state.blockerStructs.has(hs)) {
          hs.material.emissive.setHex(0xfacc15);
          hs.material.emissiveIntensity = 0.55;
        } else {
          hs.material.emissive.setHex(0x000000);
          hs.material.emissiveIntensity = 0;
        }
        api.render();
      }
    }

    function activateHint() {
      if (state.playMode !== 'cases' || state.missionStatus !== 'playing' || state.targetId < 0) return;
      clearHintHighlight();

      const ordered = blockers(state.targetId, state.removedIdSet);
      let bestId = -1;
      for (let i = 0; i < ordered.length; i++) {
        const bid = ordered[i];
        if (!state.removedIdSet.has(bid) && renderableFlags[bid]) {
          bestId = bid;
          break;
        }
      }
      if (bestId < 0 && ordered.length > 0) bestId = ordered[0];

      const bestStruct = bestId >= 0 ? idToStruct[bestId] : null;
      const cost = getHintCost();
      state.hintUses += 1;
      state.penaltyTotal += cost;

      if (bestStruct) {
        state.hintStruct = bestStruct;
        state.hintUntil = performance.now() + HINT_PULSE_MS;
        bestStruct.material.emissive.setHex(0xfde047);
        bestStruct.material.emissiveIntensity = 0.9;
        api.showToast(`Hint: Remove ${api.getDisplayName(bestStruct)} (−${cost})`);
      } else {
        flyToBestView(state.target);
        api.showToast(`Hint: Re-centred on target view (−${cost})`);
      }

      api.render();
      renderHud();
    }

    function startRemoveAnimation(structure) {
      if (state.removingAnims.has(structure)) return;
      cacheOriginalMeshPositions();
      state.fadingInAnims.delete(structure);

      _outwardVec.copy(structure.center);
      if (_outwardVec.lengthSq() < 1e-5) {
        _outwardVec.copy(api.camera.position).sub(api.controls.target);
      }
      if (_outwardVec.lengthSq() < 1e-5) _outwardVec.set(0, 0, 1);
      _outwardVec.normalize();

      _worldEndVec.copy(structure.center).addScaledVector(_outwardVec, 0.14);
      const deltas = new Map();

      for (let i = 0; i < structure.meshes.length; i++) {
        const mesh = structure.meshes[i];
        if (mesh.parent) {
          _p0.copy(structure.center);
          _p1.copy(_worldEndVec);
          mesh.parent.worldToLocal(_p0);
          mesh.parent.worldToLocal(_p1);
          deltas.set(mesh, _p1.clone().sub(_p0));
        } else {
          deltas.set(mesh, _outwardVec.clone().multiplyScalar(0.14));
        }
      }

      setMeshMatrixLive(structure, true);
      structure.material.transparent = true;
      structure.material.depthWrite = false;
      structure.material.needsUpdate = true;

      state.removingAnims.set(structure, {
        startTime: performance.now(),
        deltas,
      });
      api.render();
    }

    function finalizeRemoval(structure) {
      state.removingAnims.delete(structure);
      resetStructureTransformAndMat(structure, false);
      api.syncPickables();
      api.render();
    }

    function commitStructureRemoval(structure) {
      const id = structToId.get(structure);
      if (id == null || state.removedIdSet.has(id)) return;

      if (state.hintStruct === structure) clearHintHighlight();

      state.removedIdSet.add(id);
      renderableFlags[id] = 0;
      state.removedStack.push(structure);

      startRemoveAnimation(structure);
      updateDependentsOnRemove(id);
      refreshBlockerHighlights();
      renderTray();
    }

    function onTick(now) {
      if (!state.active) return false;
      let needsMore = false;

      // 1. Fly-away removal animations
      if (state.removingAnims.size > 0) {
        _finishedRemove.length = 0;
        for (const [s, anim] of state.removingAnims.entries()) {
          const u = Math.min(1, (now - anim.startTime) / REMOVE_ANIM_MS);
          const eased = 1 - Math.pow(1 - u, 3);
          for (let i = 0; i < s.meshes.length; i++) {
            const mesh = s.meshes[i];
            const orig = mesh.userData.dissectOrigPos;
            const delta = anim.deltas.get(mesh);
            if (orig && delta) {
              mesh.position.copy(orig).addScaledVector(delta, eased);
              mesh.updateMatrixWorld(false);
            }
          }
          s.material.opacity = Math.max(0, 1 - eased);
          if (u >= 1) _finishedRemove.push(s);
        }
        for (let i = 0; i < _finishedRemove.length; i++) {
          finalizeRemoval(_finishedRemove[i]);
        }
        api.render();
        if (state.removingAnims.size > 0) needsMore = true;
      }

      // 2. Newly exposed structures fade in (150ms)
      if (state.fadingInAnims.size > 0) {
        _finishedFade.length = 0;
        for (const [s, anim] of state.fadingInAnims.entries()) {
          const u = Math.min(1, (now - anim.startTime) / FADE_IN_MS);
          const op = Math.max(0.02, u);
          s.material.opacity = op;
          if (u >= 1) _finishedFade.push(s);
        }
        for (let i = 0; i < _finishedFade.length; i++) {
          const s = _finishedFade[i];
          state.fadingInAnims.delete(s);
          s.material.opacity = 1.0;
          if (s.material.transparent || !s.material.depthWrite) {
            s.material.transparent = false;
            s.material.depthWrite = true;
            s.material.needsUpdate = true;
          }
        }
        api.render();
        if (state.fadingInAnims.size > 0) needsMore = true;
      }

      // 3. Hint structure pulse
      if (state.hintStruct) {
        if (now >= state.hintUntil) {
          clearHintHighlight();
        } else {
          const remaining = state.hintUntil - now;
          state.hintStruct.material.emissiveIntensity = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(remaining * 0.015));
          api.render();
          needsMore = true;
        }
      }

      // 4. Target cyan x-ray ghost pulse & label follow
      if (state.ghostGroup && state.ghostMat && state.missionStatus === 'playing') {
        updateTargetLabel();
        if (now - state.lastPulseRenderMs >= 33) {
          state.lastPulseRenderMs = now;
          state.ghostMat.opacity = 0.22 + 0.24 * (0.5 + 0.5 * Math.sin(now * 0.0045));
          api.render();
        }
        needsMore = true;
      }

      return needsMore;
    }

    // =======================================================================
    // Actions: Remove, Peel Layer, Probe, Undo
    // =======================================================================
    function pickFrontStructure(clientX, clientY) {
      return api.pickStructureAt(clientX, clientY, (s) => {
        if (!s.visible || state.removingAnims.has(s)) return false;
        const id = structToId.get(s);
        return id != null && !state.removedIdSet.has(id);
      });
    }

    function showHoverChip(s) {
      if (!dom.hoverChip) return;
      if (!s || !state.active || !state.runActive) {
        state.hoverStruct = null;
        dom.hoverChip.classList.add('hidden');
        return;
      }
      if (state.hoverStruct === s && !dom.hoverChip.classList.contains('hidden')) return;
      state.hoverStruct = s;
      const sysLabel = api.systemConfig[s.sys] ? api.systemConfig[s.sys].label : s.sys;
      const tag = s === state.target ? ' · TARGET' : '';
      dom.hoverChip.innerHTML = `<strong>${escapeHtml(api.getDisplayName(s))}</strong> <span>${escapeHtml(sysLabel + tag)}</span>`;
      dom.hoverChip.classList.remove('hidden');
    }

    function hideHoverChip() {
      state.hoverStruct = null;
      if (dom.hoverChip) dom.hoverChip.classList.add('hidden');
    }

    function evaluateTargetExposure() {
      if (state.playMode !== 'cases' || state.missionStatus !== 'playing' || state.targetId < 0) return;
      const ratio = exposure(state.targetId, state.removedIdSet);
      state.exposureRatio = ratio;
      renderHud();
      if (ratio >= EXPOSURE_WIN_RATIO) {
        handleCaseSuccess();
      }
    }

    function handleRemoveClick(hit) {
      if (!hit) return;
      hideHoverChip();

      if (state.playMode === 'cases' && hit === state.target) {
        offerTargetCutUndo(hit);
        return;
      }

      let toastMsg = '';
      if (
        state.playMode === 'cases' &&
        state.target &&
        (hit.sys === 'nervous' || hit.sys === 'circulatory') &&
        bboxDistance(hit.box, state.target.box) <= DAMAGE_DIST_METERS
      ) {
        state.damageCount += 1;
        state.penaltyTotal += DAMAGE_PENALTY;
        triggerDamageFlash();
        toastMsg = `Damaged ${api.getDisplayName(hit)} (−${DAMAGE_PENALTY})`;
      } else if (state.playMode === 'cases') {
        state.penaltyTotal += REMOVAL_PENALTY;
        toastMsg = `${api.getDisplayName(hit)} (−${REMOVAL_PENALTY})`;
      } else {
        toastMsg = `Removed ${api.getDisplayName(hit)}`;
      }

      state.removalsCount += 1;
      commitStructureRemoval(hit);
      api.showToast(toastMsg);
      renderHud();
      renderBottomBar();
      evaluateTargetExposure();
    }

    function handlePeelLayer() {
      if (!state.runActive) return;
      if (state.playMode === 'cases' && state.missionStatus !== 'playing') return;

      // Pick the outermost visible system layer among currently renderable structures
      const layerOrder = [
        'integumentary',
        'muscular',
        'skeletal',
        'respiratory',
        'digestive',
        'endocrine',
        'renal',
        'reproductive',
        'circulatory',
        'nervous',
      ];

      let chosenSys = null;
      let toRemove = [];
      for (let li = 0; li < layerOrder.length; li++) {
        const sys = layerOrder[li];
        if (state.playMode === 'cases' && (sys === 'nervous' || sys === 'circulatory')) {
          continue;
        }
        const matches = [];
        for (let i = 0; i < N; i++) {
          if (!renderableFlags[i] || state.removedIdSet.has(i)) continue;
          const s = idToStruct[i];
          if (!s || s === state.target || s.sys !== sys) continue;
          matches.push(s);
        }
        if (matches.length > 0) {
          chosenSys = sys;
          toRemove = matches;
          break;
        }
      }

      if (toRemove.length === 0) {
        // Fallback: any non-target renderable structures
        for (let i = 0; i < N; i++) {
          if (!renderableFlags[i] || state.removedIdSet.has(i)) continue;
          const s = idToStruct[i];
          if (!s || s === state.target) continue;
          toRemove.push(s);
        }
        if (toRemove.length === 0) {
          api.showToast('No outer layers left to peel.');
          return;
        }
      }

      const sysLabel = chosenSys && api.systemConfig[chosenSys] ? api.systemConfig[chosenSys].label : 'Outer layer';
      const now = performance.now();
      const affectedDeps = new Set();

      for (let i = 0; i < toRemove.length; i++) {
        const s = toRemove[i];
        const id = structToId.get(s);
        if (id == null) continue;
        if (state.hintStruct === s) clearHintHighlight();
        state.removedIdSet.add(id);
        renderableFlags[id] = 0;
        state.removedStack.push(s);
        startRemoveAnimation(s);
        const deps = dependentsOf ? dependentsOf[id] : null;
        if (deps) {
          for (let k = 0; k < deps.length; k++) affectedDeps.add(deps[k]);
        }
      }

      for (const depId of affectedDeps) {
        if (state.removedIdSet.has(depId) || renderableFlags[depId]) continue;
        if (isRenderable(depId, state.removedIdSet)) {
          renderableFlags[depId] = 1;
          const depStruct = idToStruct[depId];
          if (depStruct) startFadeIn(depStruct, now);
        }
      }

      api.syncPickables();
      refreshBlockerHighlights();

      if (state.playMode === 'cases') {
        state.peelUses = (state.peelUses || 0) + 1;
        state.removalsCount += toRemove.length;
        state.penaltyTotal += PEEL_PENALTY;
        api.showToast(`Peeled ${sysLabel} (${toRemove.length}) −${PEEL_PENALTY}`);
      } else {
        api.showToast(`Peeled ${sysLabel} (${toRemove.length})`);
      }

      renderTray();
      renderHud();
      renderBottomBar();
      evaluateTargetExposure();
    }

    function handleProbeClick(hit) {
      if (!hit) return;
      const sysLabel = api.systemConfig[hit.sys] ? api.systemConfig[hit.sys].label : hit.sys;
      const name = api.getDisplayName(hit);
      showHoverChip(hit);
      api.showToast(`${name} (${sysLabel})`);
    }

    function restoreStructure(targetStruct) {
      let s = targetStruct;
      if (!s) {
        if (state.removedStack.length === 0) {
          api.showToast('Nothing to undo.');
          return;
        }
        s = state.removedStack.pop();
      } else {
        const idx = state.removedStack.lastIndexOf(s);
        if (idx >= 0) state.removedStack.splice(idx, 1);
      }
      if (!s) return;

      const id = structToId.get(s);
      if (id != null) {
        state.removedIdSet.delete(id);
        updateDependentsOnRestore(id);
      }
      refreshBlockerHighlights();

      if (state.playMode === 'cases' && state.missionStatus === 'playing') {
        state.penaltyTotal += RESTORE_PENALTY;
        api.showToast(`Undid ${api.getDisplayName(s)} (−${RESTORE_PENALTY})`);
      } else {
        api.showToast(`Restored ${api.getDisplayName(s)}`);
      }

      api.render();
      renderTray();
      renderBottomBar();
      if (state.playMode === 'cases' && state.targetId >= 0) {
        state.exposureRatio = exposure(state.targetId, state.removedIdSet);
      }
      renderHud();
    }

    // =======================================================================
    // Timer & Case Lifecycle
    // =======================================================================
    function stopTimer() {
      if (state.missionStatus === 'playing' && state.runStartMs > 0) {
        state.elapsedBeforePauseMs += performance.now() - state.runStartMs;
        state.runStartMs = 0;
      }
      clearInterval(state.timerHandle);
      state.timerHandle = null;
    }

    function startTimer() {
      clearInterval(state.timerHandle);
      state.runStartMs = performance.now();
      state.timerHandle = setInterval(() => {
        if (state.active && state.missionStatus === 'playing') {
          updateHudTimer();
        }
      }, 1000);
    }

    function beginCase(target, opts = {}) {
      if (!target) {
        api.showToast('No matching target for selected difficulty and filters.');
        return;
      }
      ensureOccIndex();
      clearHintHighlight();
      clearGhostOverlay();
      stopTimer();

      const targetId = structToId.get(target);
      if (targetId == null || !occStructs[targetId]) {
        api.showToast('Target occlusion data unavailable.');
        return;
      }

      state.playMode = 'cases';
      state.runActive = true;
      state.missionStatus = 'playing';
      state.target = target;
      state.targetId = targetId;
      state.targetPar = occStructs[targetId].par || 1;
      state.targetBv = typeof occStructs[targetId].bv === 'number' ? occStructs[targetId].bv : 0;
      state.removedIdSet.clear();
      state.removedStack = [];
      state.penaltyTotal = 0;
      state.removalsCount = 0;
      state.damageCount = 0;
      state.hintUses = 0;
      state.elapsedBeforePauseMs = 0;
      state.tool = 'remove';
      state.showBlockers = Boolean(opts.isTutorial);

      if (opts.isTutorial) {
        state.tutorialDone = true;
      }
      savePrefs();

      applyInitialCullState();
      createTargetGhost(target);
      state.exposureRatio = exposure(targetId, state.removedIdSet);

      startTimer();
      updateCanvasCursor();
      renderSidebarPane();
      renderHud();
      renderBottomBar();
      renderTray();
      flyToBestView(target);

      if (opts.isTutorial) {
        api.showToast('Tutorial: Tap the yellow outer structures to expose the cyan target!');
      } else if (state.exposureRatio >= EXPOSURE_WIN_RATIO) {
        // Guard in case target starts nearly exposed
        state.exposureRatio = Math.min(0.55, state.exposureRatio);
      }

      if (api.closeSidebarIfNarrow) api.closeSidebarIfNarrow();
    }

    function beginFreeDissect() {
      ensureOccIndex();
      clearHintHighlight();
      clearGhostOverlay();
      stopTimer();

      state.playMode = 'sandbox';
      savePrefs();
      state.runActive = true;
      state.missionStatus = 'playing';
      state.target = null;
      state.targetId = -1;
      state.targetPar = 0;
      state.exposureRatio = 0;
      state.removedIdSet.clear();
      state.removedStack = [];
      state.penaltyTotal = 0;
      state.removalsCount = 0;
      state.damageCount = 0;
      state.hintUses = 0;
      state.elapsedBeforePauseMs = 0;
      state.showBlockers = false;
      state.tool = 'remove';

      applyInitialCullState();
      updateCanvasCursor();
      renderSidebarPane();
      renderHud();
      renderBottomBar();
      renderTray();
      api.setCameraPreset('reset');
      if (api.closeSidebarIfNarrow) api.closeSidebarIfNarrow();
    }

    function startCase() {
      ensureOccIndex();
      if (!state.tutorialDone && Object.keys(state.bests).length === 0) {
        const tut = pickTutorialTarget();
        if (tut) {
          beginCase(tut, { isTutorial: true });
          return;
        }
      }
      const pool = getPool();
      if (pool.length === 0) {
        api.showToast('No targets match this difficulty and filter set.');
        return;
      }
      beginCase(pickWeightedRandomTarget(pool));
    }

    function startDailyCase() {
      ensureOccIndex();
      let pool = getPool();
      if (pool.length === 0) {
        pool = eligibleTargets.filter((s) => s.dissectTier === state.tier);
      }
      if (pool.length === 0) pool = eligibleTargets;
      if (pool.length === 0) {
        api.showToast('No eligible targets available.');
        return;
      }
      const seedStr = `${getTodaySeedStr()}|${state.tier}`;
      const idx = hashString(seedStr) % pool.length;
      beginCase(pool[idx]);
      api.showToast(`Daily Case (${getTodaySeedStr()} · ${state.tier})`);
    }

    // =======================================================================
    // Target Cut Undo Modal & Win Modal
    // =======================================================================
    function offerTargetCutUndo(hitTarget) {
      stopTimer();
      state.missionStatus = 'pausedCut';
      triggerDamageFlash();
      api.setStructureState(hitTarget, {
        visible: true,
        opacity: 1.0,
        highlight: true,
        highlightColor: 0xef4444,
        emissiveIntensity: 0.85,
      });
      renderHud();

      let handled = false;
      const applyUndoCut = () => {
        state.damageCount += 1;
        state.penaltyTotal += TARGET_CUT_PENALTY;
        state.missionStatus = 'playing';
        api.setStructureState(hitTarget, { highlight: false });
        refreshBlockerHighlights();
        startTimer();
        renderHud();
        api.showToast(`Restored target (−${TARGET_CUT_PENALTY})`);
      };

      api.openModal('You cut the target!', (body) => {
        const p = document.createElement('p');
        p.style.margin = '0';
        p.textContent = `You tapped ${api.getDisplayName(hitTarget)} instead of exposing it. Undo this cut for −${TARGET_CUT_PENALTY} points?`;
        body.appendChild(p);

        const actions = document.createElement('div');
        actions.className = 'dissect-btn-row';

        const undoBtn = document.createElement('button');
        undoBtn.type = 'button';
        undoBtn.className = 'primary-btn';
        undoBtn.textContent = `Undo (−${TARGET_CUT_PENALTY})`;
        undoBtn.addEventListener('click', () => {
          handled = true;
          api.closeModal();
          applyUndoCut();
        });

        const retryBtn = document.createElement('button');
        retryBtn.type = 'button';
        retryBtn.className = 'modal-btn';
        retryBtn.textContent = 'Retry case';
        retryBtn.addEventListener('click', () => {
          handled = true;
          api.closeModal();
          beginCase(hitTarget);
        });

        const newBtn = document.createElement('button');
        newBtn.type = 'button';
        newBtn.className = 'modal-btn';
        newBtn.textContent = 'New case';
        newBtn.addEventListener('click', () => {
          handled = true;
          api.closeModal();
          startCase();
        });

        actions.append(undoBtn, retryBtn, newBtn);
        body.appendChild(actions);
      }, () => {
        if (!handled && state.active && state.missionStatus === 'pausedCut') {
          applyUndoCut();
        }
      });
    }

    function recordCompletion(target, tier, score, stars, elapsedSec, removals, damage) {
      const missionId = `${target.name}|${tier}`;
      const prev = state.bests[missionId];
      if (!prev || score > prev.score || stars > prev.stars) {
        state.bests[missionId] = {
          missionId,
          targetKey: target.key,
          tier,
          score: prev ? Math.max(prev.score, score) : score,
          stars: prev ? Math.max(prev.stars, stars) : stars,
          timeSec: Math.round(elapsedSec),
          removals,
          damage,
          date: getTodaySeedStr(),
        };
        api.storage.save(DISSECT_KEYS.bests, state.bests);
      }
      if (!state.studied.includes(target.key)) {
        state.studied.unshift(target.key);
        if (state.studied.length > 60) state.studied.length = 60;
        api.storage.save(DISSECT_KEYS.studied, state.studied);
      }
    }

    function addCareerXp(amount) {
      if (amount <= 0) return;
      state.xp += amount;
      api.storage.save(DISSECT_KEYS.xp, state.xp);
      renderSidebarPane();
    }

    function buildNameItChoices(target) {
      const mode = api.getNamesMode();
      const labelFor = (s) => api.getDisplayName(s, mode);
      const used = new Set([labelFor(target).toLowerCase()]);

      const isOk = (s) => {
        if (s.key === target.key) return false;
        if (mode === 'la' && !s.la) return false;
        return !used.has(labelFor(s).toLowerCase());
      };

      const sameSys = allStructures.filter((s) => s.sys === target.sys && isOk(s));
      const otherSys = allStructures.filter((s) => s.sys !== target.sys && isOk(s));
      const pickRandom = (arr) => arr.splice(Math.floor(Math.random() * arr.length), 1)[0];

      const distractors = [];
      while (distractors.length < 3 && sameSys.length > 0) {
        const c = pickRandom(sameSys);
        const l = labelFor(c).toLowerCase();
        if (!used.has(l)) {
          used.add(l);
          distractors.push(c);
        }
      }
      while (distractors.length < 3 && otherSys.length > 0) {
        const c = pickRandom(otherSys);
        const l = labelFor(c).toLowerCase();
        if (!used.has(l)) {
          used.add(l);
          distractors.push(c);
        }
      }

      const choices = [target, ...distractors];
      for (let i = choices.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [choices[i], choices[j]] = [choices[j], choices[i]];
      }
      return choices;
    }

    function handleCaseSuccess() {
      if (state.missionStatus !== 'playing' || !state.target) return;
      clearHintHighlight();
      clearGhostOverlay();
      stopTimer();
      state.missionStatus = 'won';

      const target = state.target;
      const tier = target.dissectTier || state.tier;
      const par = state.targetPar;
      const elapsedSec = getElapsedSeconds();
      const timeBonus = computeTimeBonus(elapsedSec);
      const damagePenalty = state.damageCount * DAMAGE_PENALTY;
      const finalScore = computeScore(true);
      const stars = computeStars(state.removalsCount, par);

      api.setStructureState(target, {
        visible: true,
        opacity: 1.0,
        highlight: true,
        highlightColor: 0x22c55e,
        emissiveIntensity: 0.75,
      });
      api.flyTo(target);

      recordCompletion(target, tier, finalScore, stars, elapsedSec, state.removalsCount, state.damageCount);
      addCareerXp(finalScore);
      renderHud();
      renderBottomBar();
      renderSidebarPane();

      let currentScore = finalScore;
      let identifyAnswered = false;
      const choices = buildNameItChoices(target);

      api.openModal('Target Exposed!', (body) => {
        const starStr = '★'.repeat(stars) + '☆'.repeat(3 - stars);

        const hero = document.createElement('div');
        hero.className = 'dissect-win-hero';
        hero.innerHTML = `
          <div>
            <div class="dissect-win-title">${escapeHtml(api.getDisplayName(target))}</div>
            <div class="dissect-win-sub">Time bonus +${timeBonus}${damagePenalty > 0 ? ` · Damage −${damagePenalty}` : ''}</div>
          </div>
          <div class="dissect-stars" style="font-size:22px;">${starStr}</div>
        `;
        body.appendChild(hero);

        const summary = document.createElement('div');
        summary.className = 'dissect-result-summary';
        const scoreCell = document.createElement('div');
        scoreCell.innerHTML = `<span class="stat-k">Score</span><strong>${currentScore}</strong>`;
        const remCell = document.createElement('div');
        remCell.innerHTML = `<span class="stat-k">Removals</span><strong>${state.removalsCount} / par ${par}</strong>`;
        const timeCell = document.createElement('div');
        timeCell.innerHTML = `<span class="stat-k">Time</span><strong>${formatTime(elapsedSec)}</strong>`;
        summary.append(scoreCell, remCell, timeCell);
        body.appendChild(summary);

        // Optional "Name it" +200 bonus
        const idCard = document.createElement('div');
        idCard.className = 'quiz-card';
        const idTitle = document.createElement('h3');
        idTitle.textContent = `Name it bonus (+${IDENTIFY_BONUS})`;
        idCard.appendChild(idTitle);

        const choiceList = document.createElement('div');
        choiceList.className = 'dissect-choice-grid';
        const fbDiv = document.createElement('div');
        fbDiv.className = 'quiz-feedback hidden';

        for (const ch of choices) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'choice-btn';
          btn.textContent = api.getDisplayName(ch);
          btn.addEventListener('click', () => {
            if (identifyAnswered) return;
            identifyAnswered = true;
            const isRight = ch.key === target.key;
            const btns = Array.from(choiceList.querySelectorAll('.choice-btn'));
            btns.forEach((b, i) => {
              b.disabled = true;
              if (choices[i].key === target.key) b.classList.add('correct');
              else if (b === btn) b.classList.add('incorrect');
            });
            fbDiv.classList.remove('hidden', 'right', 'wrong');
            if (isRight) {
              currentScore += IDENTIFY_BONUS;
              scoreCell.innerHTML = `<span class="stat-k">Score</span><strong>${currentScore}</strong>`;
              recordCompletion(target, tier, currentScore, stars, elapsedSec, state.removalsCount, state.damageCount);
              addCareerXp(IDENTIFY_BONUS);
              fbDiv.classList.add('right');
              fbDiv.textContent = `Correct! +${IDENTIFY_BONUS} bonus.`;
            } else {
              fbDiv.classList.add('wrong');
              fbDiv.textContent = `It is ${api.getDisplayName(target)}.`;
            }
          });
          choiceList.appendChild(btn);
        }

        idCard.append(choiceList, fbDiv);
        body.appendChild(idCard);

        const actions = document.createElement('div');
        actions.className = 'dissect-btn-row';

        const nextBtn = document.createElement('button');
        nextBtn.type = 'button';
        nextBtn.className = 'primary-btn';
        nextBtn.textContent = 'Next case';
        nextBtn.addEventListener('click', () => {
          api.closeModal();
          startCase();
        });

        const retryBtn = document.createElement('button');
        retryBtn.type = 'button';
        retryBtn.className = 'modal-btn';
        retryBtn.textContent = 'Retry';
        retryBtn.addEventListener('click', () => {
          api.closeModal();
          beginCase(target);
        });

        const bmBtn = document.createElement('button');
        bmBtn.type = 'button';
        bmBtn.className = 'modal-btn';
        const syncBm = () => {
          bmBtn.textContent = api.isBookmarked(target) ? '★ Saved' : '☆ Save';
        };
        syncBm();
        bmBtn.addEventListener('click', () => {
          api.toggleBookmark(target);
          syncBm();
        });

        actions.append(nextBtn, retryBtn, bmBtn);
        body.appendChild(actions);
      });
    }

    // =======================================================================
    // UI Rendering: HUD, Bottom Bar, Tray & Entry Sidebar
    // =======================================================================
    const ICONS = {
      remove: '<svg class="dissect-tool-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 21l4-4"/><path d="M7 17L19 5l2 2L9 19z"/></svg>',
      peel: '<svg class="dissect-tool-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 12 12 17 22 12"/><polyline points="2 17 12 22 22 17"/></svg>',
      probe: '<svg class="dissect-tool-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.35-4.35"/></svg>',
      undo: '<svg class="dissect-tool-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13"/></svg>',
      hint: '<svg class="dissect-tool-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18h6"/><path d="M10 22h4"/><path d="M12 2a7 7 0 0 0-4 12.7c.7.6 1 1.3 1 2.3h6c0-1 .3-1.7 1-2.3A7 7 0 0 0 12 2z"/></svg>',
      stepCase: '<svg class="dissect-step-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>',
      stepTap: '<svg class="dissect-step-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M8 13V4.5a1.5 1.5 0 0 1 3 0V12"/><path d="M11 11.5v-2a1.5 1.5 0 0 1 3 0V12"/><path d="M14 10.5a1.5 1.5 0 0 1 3 0V12"/><path d="M17 11.5a1.5 1.5 0 0 1 3 0V16a6 6 0 0 1-6 6h-2a6 6 0 0 1-5.4-3.4L4.2 14a1.5 1.5 0 0 1 2.3-1.7L8 13.5"/></svg>',
      stepTarget: '<svg class="dissect-step-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r="1"/></svg>',
    };

    function updateHudTimer() {
      const timeEl = dom.hud.querySelector('[data-hud="time"]');
      if (timeEl) timeEl.textContent = formatTime(getElapsedSeconds());
    }

    function renderHud() {
      if (!state.active || !state.runActive) {
        dom.hud.classList.add('hidden');
        return;
      }
      dom.hud.classList.remove('hidden');
      dom.hud.innerHTML = '';

      const topRow = document.createElement('div');
      topRow.className = 'dissect-hud-top';

      const title = document.createElement('div');
      title.className = 'dissect-mission-title';
      if (state.playMode === 'sandbox') {
        title.textContent = 'Free dissect';
      } else if (state.target) {
        title.textContent = `Expose the ${api.getDisplayName(state.target)}`;
      }

      const stats = document.createElement('div');
      stats.className = 'dissect-hud-stats';
      if (state.playMode === 'cases' && state.target) {
        stats.innerHTML = `
          <span class="dissect-stat-pill"><strong>${state.removalsCount}</strong> removed · par <strong>${state.targetPar}</strong></span>
          <span class="dissect-stat-pill" data-hud="time">${formatTime(getElapsedSeconds())}</span>
          <span class="dissect-stat-pill"><strong data-hud="score">${computeScore(false)}</strong> pts</span>
        `;
      } else {
        stats.innerHTML = `<span class="dissect-stat-pill"><strong>${state.removedStack.length}</strong> removed</span>`;
      }

      topRow.append(title, stats);
      dom.hud.appendChild(topRow);

      const secondRow = document.createElement('div');
      secondRow.className = 'dissect-exposure-wrap';

      if (state.playMode === 'cases' && state.target) {
        const pct = Math.min(100, Math.round(state.exposureRatio * 100));
        secondRow.innerHTML = `
          <div class="dissect-exposure-track" aria-label="Target exposure progress">
            <div class="dissect-exposure-fill" style="width:${pct}%"></div>
            <div class="dissect-exposure-target" title="60% needed"></div>
          </div>
          <span class="dissect-exposure-label">Exposed <strong>${pct}%</strong> → 60% needed</span>
        `;
      }

      const hudActions = document.createElement('div');
      hudActions.className = 'dissect-hud-actions';

      if (state.playMode === 'cases' && state.target) {
        const recBtn = document.createElement('button');
        recBtn.type = 'button';
        recBtn.className = 'mini-btn';
        recBtn.textContent = 'Re-centre';
        recBtn.title = 'Return camera to best view';
        recBtn.addEventListener('click', () => flyToBestView(state.target));
        hudActions.appendChild(recBtn);

        if (state.tier === 'easy') {
          const blkBtn = document.createElement('button');
          blkBtn.type = 'button';
          blkBtn.className = 'mini-btn' + (state.showBlockers ? ' active' : '');
          blkBtn.setAttribute('aria-pressed', String(state.showBlockers));
          blkBtn.textContent = 'Show blockers';
          blkBtn.addEventListener('click', () => {
            state.showBlockers = !state.showBlockers;
            refreshBlockerHighlights();
            renderHud();
          });
          hudActions.appendChild(blkBtn);
        }
      } else {
        const resetBtn = document.createElement('button');
        resetBtn.type = 'button';
        resetBtn.className = 'mini-btn';
        resetBtn.textContent = 'Reset';
        resetBtn.addEventListener('click', beginFreeDissect);
        hudActions.appendChild(resetBtn);
      }

      secondRow.appendChild(hudActions);
      dom.hud.appendChild(secondRow);
    }

    function renderBottomBar() {
      if (!state.active || !state.runActive) {
        dom.bottomBar.classList.add('hidden');
        return;
      }
      dom.bottomBar.classList.remove('hidden');
      dom.bottomBar.innerHTML = '';

      const canAct = state.playMode === 'sandbox' || state.missionStatus === 'playing';
      const makeBtn = (iconKey, label, sub, active, disabled, onClick) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'dissect-bar-btn' + (active ? ' active' : '');
        btn.setAttribute('aria-pressed', String(Boolean(active)));
        btn.disabled = Boolean(disabled);
        const subHtml = sub ? `<span class="dissect-bar-sub">${escapeHtml(sub)}</span>` : '';
        btn.innerHTML = `${ICONS[iconKey] || ''}<span class="dissect-bar-lbl">${escapeHtml(label)}</span>${subHtml}`;
        btn.addEventListener('click', onClick);
        return btn;
      };

      dom.bottomBar.appendChild(
        makeBtn('remove', 'Remove', '', state.tool === 'remove', !canAct, () => setTool('remove'))
      );
      dom.bottomBar.appendChild(
        makeBtn(
          'peel',
          'Peel layer',
          state.playMode === 'cases' ? `−${PEEL_PENALTY}` : '',
          false,
          !canAct,
          handlePeelLayer
        )
      );
      dom.bottomBar.appendChild(
        makeBtn('probe', 'Probe', '', state.tool === 'probe', !canAct, () => setTool('probe'))
      );
      dom.bottomBar.appendChild(
        makeBtn(
          'undo',
          'Undo',
          state.playMode === 'cases' ? `−${RESTORE_PENALTY}` : '',
          false,
          !canAct || state.removedStack.length === 0,
          () => restoreStructure()
        )
      );
      if (state.playMode === 'cases') {
        dom.bottomBar.appendChild(
          makeBtn('hint', 'Hint', `−${getHintCost()}`, false, !canAct || !state.target, activateHint)
        );
      }
    }

    function renderTray() {
      if (!state.active || !state.runActive) {
        dom.tray.classList.add('hidden');
        return;
      }
      dom.tray.classList.remove('hidden');
      dom.tray.innerHTML = '';

      const header = document.createElement('div');
      header.className = 'dissect-tray-header';

      const title = document.createElement('span');
      title.textContent = `Tray (${state.removedStack.length})`;

      const toggleBtn = document.createElement('button');
      toggleBtn.type = 'button';
      toggleBtn.className = 'mini-btn';
      toggleBtn.textContent = state.trayCollapsed ? 'Show' : 'Hide';
      toggleBtn.setAttribute('aria-expanded', String(!state.trayCollapsed));
      toggleBtn.addEventListener('click', () => {
        state.trayCollapsed = !state.trayCollapsed;
        renderTray();
      });

      header.append(title, toggleBtn);
      dom.tray.appendChild(header);

      if (state.trayCollapsed) return;

      const body = document.createElement('div');
      body.className = 'dissect-tray-body';

      if (state.removedStack.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'dissect-tray-empty';
        empty.textContent = 'Removed structures appear here.';
        body.appendChild(empty);
      } else {
        for (let i = state.removedStack.length - 1; i >= 0; i--) {
          const s = state.removedStack[i];
          const item = document.createElement('div');
          item.className = 'dissect-tray-item';

          const nameSpan = document.createElement('span');
          nameSpan.className = 'dissect-tray-name';
          nameSpan.textContent = api.getDisplayName(s);
          nameSpan.title = api.getDisplayName(s);

          const resBtn = document.createElement('button');
          resBtn.type = 'button';
          resBtn.className = 'mini-btn';
          resBtn.textContent = 'Restore';
          resBtn.disabled = state.playMode === 'cases' && state.missionStatus !== 'playing';
          resBtn.addEventListener('click', () => restoreStructure(s));

          item.append(nameSpan, resBtn);
          body.appendChild(item);
        }
      }

      dom.tray.appendChild(body);
    }

    function getBestStarsSummaryForTier(tier) {
      let maxStars = 0;
      let solved = 0;
      const vals = Object.values(state.bests);
      for (let i = 0; i < vals.length; i++) {
        const b = vals[i];
        if (b && b.tier === tier) {
          solved++;
          if (b.stars > maxStars) maxStars = b.stars;
        }
      }
      return { maxStars, solved };
    }

    function renderSidebarPane() {
      dom.pane.innerHTML = '';

      // 1. Career Bar + "?" How to play button
      const { level, inLevel, nextLevelXp } = getLevelInfo(state.xp);
      const careerCard = document.createElement('div');
      careerCard.className = 'quiz-card';
      const topBar = document.createElement('div');
      topBar.className = 'dissect-career-top';
      topBar.innerHTML = `<strong>Level ${level}</strong><span style="color:var(--text-secondary)">${state.xp} XP</span>`;

      const helpBtn = document.createElement('button');
      helpBtn.type = 'button';
      helpBtn.className = 'mini-btn';
      helpBtn.textContent = '?';
      helpBtn.title = 'How to play';
      helpBtn.setAttribute('aria-expanded', String(state.showHowTo));
      helpBtn.addEventListener('click', () => {
        state.showHowTo = !state.showHowTo;
        savePrefs();
        renderSidebarPane();
      });
      topBar.appendChild(helpBtn);

      const xpTrack = document.createElement('div');
      xpTrack.className = 'dissect-xp-track';
      xpTrack.innerHTML = `<div class="dissect-xp-fill" style="width:${Math.round((inLevel / nextLevelXp) * 100)}%"></div>`;
      careerCard.append(topBar, xpTrack);
      dom.pane.appendChild(careerCard);

      // 2. How to Play card (first time or toggled via "?")
      if (state.showHowTo) {
        const howCard = document.createElement('div');
        howCard.className = 'quiz-card dissect-howto-card';
        const hdr = document.createElement('div');
        hdr.className = 'dissect-howto-hdr';
        hdr.innerHTML = '<h3>How to play</h3>';
        const gotIt = document.createElement('button');
        gotIt.type = 'button';
        gotIt.className = 'mini-btn';
        gotIt.textContent = 'Hide';
        gotIt.addEventListener('click', () => {
          state.showHowTo = false;
          savePrefs();
          renderSidebarPane();
        });
        hdr.appendChild(gotIt);

        const steps = document.createElement('div');
        steps.className = 'dissect-howto-steps';
        steps.innerHTML = `
          <div class="dissect-howto-step">${ICONS.stepCase}<span><strong>1. Read the case</strong> — Check the target and par removals.</span></div>
          <div class="dissect-howto-step">${ICONS.stepTap}<span><strong>2. Tap outside in</strong> — Tap structures to remove; drag to orbit.</span></div>
          <div class="dissect-howto-step">${ICONS.stepTarget}<span><strong>3. Expose target</strong> — Reach 60% without cutting it.</span></div>
        `;
        howCard.append(hdr, steps);
        dom.pane.appendChild(howCard);
      }

      // 3. Mode Toggle: Cases | Free dissect
      const setupCard = document.createElement('div');
      setupCard.className = 'quiz-card';

      const modeRow = document.createElement('div');
      modeRow.className = 'dissect-seg-row two-col';

      const btnCases = document.createElement('button');
      btnCases.type = 'button';
      btnCases.className = 'vp-btn' + (state.playMode === 'cases' ? ' active' : '');
      btnCases.setAttribute('aria-pressed', String(state.playMode === 'cases'));
      btnCases.textContent = 'Cases';
      btnCases.addEventListener('click', () => {
        if (state.playMode !== 'cases') {
          state.playMode = 'cases';
          savePrefs();
          renderSidebarPane();
        }
      });

      const btnFree = document.createElement('button');
      btnFree.type = 'button';
      btnFree.className = 'vp-btn' + (state.playMode === 'sandbox' ? ' active' : '');
      btnFree.setAttribute('aria-pressed', String(state.playMode === 'sandbox'));
      btnFree.textContent = 'Free dissect';
      btnFree.addEventListener('click', () => {
        beginFreeDissect();
      });

      modeRow.append(btnCases, btnFree);
      setupCard.appendChild(modeRow);

      if (state.playMode === 'cases') {
        ensureOccIndex();

        // Primary "Start case" CTA + Daily
        const ctaRow = document.createElement('div');
        ctaRow.className = 'dissect-btn-row';
        const pool = getPool();

        const btnStart = document.createElement('button');
        btnStart.type = 'button';
        btnStart.className = 'primary-btn dissect-start-btn';
        btnStart.disabled = !hasOcc || pool.length === 0;
        btnStart.textContent = 'Start case';
        btnStart.addEventListener('click', startCase);

        const btnDaily = document.createElement('button');
        btnDaily.type = 'button';
        btnDaily.className = 'modal-btn';
        btnDaily.disabled = !hasOcc || eligibleTargets.length === 0;
        btnDaily.textContent = 'Daily';
        btnDaily.title = `Daily case (${getTodaySeedStr()})`;
        btnDaily.addEventListener('click', startDailyCase);

        ctaRow.append(btnStart, btnDaily);
        setupCard.appendChild(ctaRow);

        // 3 Difficulty Cards
        const tierGrid = document.createElement('div');
        tierGrid.className = 'dissect-tier-cards';
        for (const t of TIER_DEFS) {
          const card = document.createElement('button');
          card.type = 'button';
          card.className = 'dissect-tier-card' + (state.tier === t.id ? ' active' : '');
          card.setAttribute('aria-pressed', String(state.tier === t.id));
          const { maxStars, solved } = getBestStarsSummaryForTier(t.id);
          const starsHtml = maxStars > 0
            ? `<span class="dissect-stars">${'★'.repeat(maxStars)}${'☆'.repeat(3 - maxStars)}</span> <span>(${solved})</span>`
            : '<span>No stars yet</span>';
          card.innerHTML = `
            <div class="dissect-tier-top">
              <strong>${t.label}</strong>
              <span class="dissect-tier-par">${t.parLabel}</span>
            </div>
            <div class="dissect-tier-desc">${t.desc}</div>
            <div class="dissect-tier-stars">${starsHtml}</div>
          `;
          card.addEventListener('click', () => {
            state.tier = t.id;
            savePrefs();
            renderSidebarPane();
          });
          tierGrid.appendChild(card);
        }
        setupCard.appendChild(tierGrid);

        // Collapsed Filters accordion
        const filterBtn = document.createElement('button');
        filterBtn.type = 'button';
        filterBtn.className = 'dissect-filters-toggle';
        filterBtn.setAttribute('aria-expanded', String(state.filtersOpen));
        filterBtn.innerHTML = `<span>Filters (${state.scopeSystems.size} systems · ${pool.length} cases)</span><span class="caret" aria-hidden="true">&#9662;</span>`;
        filterBtn.addEventListener('click', () => {
          state.filtersOpen = !state.filtersOpen;
          renderSidebarPane();
        });
        setupCard.appendChild(filterBtn);

        if (state.filtersOpen) {
          const chips = document.createElement('div');
          chips.className = 'scope-chips';
          for (const sys of api.systemOrder) {
            if (sys === 'integumentary') continue;
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'scope-chip';
            const active = state.scopeSystems.has(sys);
            btn.setAttribute('aria-pressed', String(active));
            btn.textContent = api.systemConfig[sys].label;
            btn.addEventListener('click', () => {
              if (state.scopeSystems.has(sys)) {
                if (state.scopeSystems.size > 1) state.scopeSystems.delete(sys);
              } else {
                state.scopeSystems.add(sys);
              }
              savePrefs();
              renderSidebarPane();
            });
            chips.appendChild(btn);
          }
          setupCard.appendChild(chips);
        }
      } else {
        const desc = document.createElement('div');
        desc.style.fontSize = '12px';
        desc.style.color = 'var(--text-secondary)';
        desc.textContent = 'Explore layer by layer with no target or score. Tap structures to remove, or use Peel layer, Probe, and Undo.';
        const startFree = document.createElement('button');
        startFree.type = 'button';
        startFree.className = 'primary-btn';
        startFree.textContent = state.runActive && state.playMode === 'sandbox' ? 'Reset body' : 'Start Free dissect';
        startFree.addEventListener('click', beginFreeDissect);
        setupCard.append(desc, startFree);
      }

      dom.pane.appendChild(setupCard);

      // 4. Personal Bests (Top 5)
      const bestCard = document.createElement('div');
      bestCard.className = 'quiz-card';
      const bestH3 = document.createElement('h3');
      bestH3.textContent = 'Best cases';
      bestCard.appendChild(bestH3);

      const topBests = Object.values(state.bests)
        .sort((a, b) => b.score - a.score || a.timeSec - b.timeSec)
        .slice(0, 5);

      if (topBests.length === 0) {
        const empty = document.createElement('div');
        empty.style.fontSize = '12px';
        empty.style.color = 'var(--text-muted)';
        empty.textContent = 'Finish a case to save your best stars and score.';
        bestCard.appendChild(empty);
      } else {
        const list = document.createElement('div');
        list.className = 'dissect-list';
        for (const b of topBests) {
          const s = api.structures.get(b.targetKey);
          const label = s ? api.getDisplayName(s) : b.targetKey;
          const row = document.createElement('div');
          row.className = 'dissect-list-item';
          row.innerHTML = `
            <div class="dissect-list-main">
              <span class="dissect-list-title" title="${escapeHtml(label)}">${escapeHtml(label)}</span>
              <span class="dissect-list-sub">${escapeHtml(b.tier)} · ${formatTime(b.timeSec)}</span>
            </div>
            <div style="text-align:right;flex-shrink:0;">
              <div><strong>${b.score}</strong></div>
              <div class="dissect-stars" style="font-size:11px;">${'★'.repeat(b.stars)}${'☆'.repeat(3 - b.stars)}</div>
            </div>
          `;
          list.appendChild(row);
        }
        bestCard.appendChild(list);
      }
      dom.pane.appendChild(bestCard);

      // 5. Studied in Dissect
      if (state.studied.length > 0) {
        const studiedCard = document.createElement('div');
        studiedCard.className = 'quiz-card';
        const studiedH3 = document.createElement('h3');
        studiedH3.textContent = `Studied (${state.studied.length})`;
        studiedCard.appendChild(studiedH3);

        const list = document.createElement('div');
        list.className = 'dissect-list';
        for (const key of state.studied) {
          const s = api.structures.get(key);
          if (!s) continue;
          const row = document.createElement('div');
          row.className = 'dissect-list-item';

          const main = document.createElement('div');
          main.className = 'dissect-list-main';
          const tSpan = document.createElement('span');
          tSpan.className = 'dissect-list-title';
          tSpan.textContent = api.getDisplayName(s);
          const subSpan = document.createElement('span');
          subSpan.className = 'dissect-list-sub';
          subSpan.textContent = api.systemConfig[s.sys] ? api.systemConfig[s.sys].label : s.sys;
          main.append(tSpan, subSpan);

          const bmBtn = document.createElement('button');
          bmBtn.type = 'button';
          bmBtn.className = 'mini-btn';
          const isBm = api.isBookmarked(s);
          bmBtn.textContent = isBm ? '★' : '☆';
          bmBtn.setAttribute('aria-pressed', String(isBm));
          bmBtn.addEventListener('click', () => {
            api.toggleBookmark(s);
            renderSidebarPane();
          });

          row.append(main, bmBtn);
          list.appendChild(row);
        }
        studiedCard.appendChild(list);
        dom.pane.appendChild(studiedCard);
      }
    }

    // =======================================================================
    // Mode Lifecycle & Pointer Input (Tap = Tool, Drag = Orbit, Long-press = Preview)
    // =======================================================================
    const activePointers = new Map();
    let multiTouchGesture = false;
    let longPressTimer = null;
    let longPressShown = false;
    let hoverRafPending = false;
    let lastMouseEv = null;

    function enterDissectMode() {
      state.active = true;
      state.savedExploreSnapshot = api.getSystemsSnapshot();
      ensureOccIndex();
      api.addTickHook(onTick);

      if (!state.runActive) {
        if (state.playMode === 'sandbox') {
          beginFreeDissect();
        } else {
          // Show entry screen cleanly and render culled whole body behind it
          applyInitialCullState();
          renderSidebarPane();
          renderHud();
          renderBottomBar();
          renderTray();
        }
      } else {
        applyInitialCullState();
        if (state.playMode === 'cases' && state.target) {
          createTargetGhost(state.target);
          if (state.missionStatus === 'playing') startTimer();
        }
        updateCanvasCursor();
        renderSidebarPane();
        renderHud();
        renderBottomBar();
        renderTray();
      }
    }

    function leaveDissectMode() {
      state.active = false;
      activePointers.clear();
      multiTouchGesture = false;
      clearTimeout(longPressTimer);
      longPressShown = false;
      hideHoverChip();
      clearHintHighlight();
      clearGhostOverlay();
      stopTimer();
      api.removeTickHook(onTick);

      for (const s of Array.from(state.removingAnims.keys())) {
        finalizeRemoval(s);
      }
      state.fadingInAnims.clear();
      for (const s of state.blockerStructs) {
        s.material.emissive.setHex(0x000000);
        s.material.emissiveIntensity = 0;
      }
      state.blockerStructs.clear();

      for (let i = 0; i < allStructures.length; i++) {
        const s = allStructures[i];
        resetStructureTransformAndMat(s, s.visible);
      }

      dom.hud.classList.add('hidden');
      dom.bottomBar.classList.add('hidden');
      dom.tray.classList.add('hidden');
      dom.flash.classList.add('hidden');
      dom.flash.classList.remove('active');
      updateCanvasCursor();

      if (state.savedExploreSnapshot) {
        api.restoreSystemsSnapshot(state.savedExploreSnapshot);
        state.savedExploreSnapshot = null;
      }
    }

    api.onModeChange((nextMode, prevMode) => {
      if (nextMode === 'dissect' && prevMode !== 'dissect') {
        enterDissectMode();
      } else if (prevMode === 'dissect' && nextMode !== 'dissect') {
        leaveDissectMode();
      }
    });

    api.onNamesModeChange(() => {
      if (state.active) {
        renderHud();
        renderTray();
        renderSidebarPane();
      }
    });

    api.onEscape(() => {
      if (!state.active) return false;
      if (dom.hoverChip && !dom.hoverChip.classList.contains('hidden')) {
        hideHoverChip();
        return true;
      }
      return false;
    });

    api.controls.addEventListener('change', () => {
      if (state.active && state.playMode === 'cases' && state.target) {
        updateTargetLabel();
      }
    });

    api.canvas.addEventListener('pointerdown', (e) => {
      if (!state.active || !state.runActive) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;

      activePointers.set(e.pointerId, {
        startX: e.clientX,
        startY: e.clientY,
        lastX: e.clientX,
        lastY: e.clientY,
        maxDist: 0,
        pointerType: e.pointerType || 'mouse',
        downTime: performance.now(),
      });

      clearTimeout(longPressTimer);
      longPressShown = false;

      if (activePointers.size > 1) {
        multiTouchGesture = true;
        hideHoverChip();
        return;
      }

      if (e.pointerType !== 'mouse') {
        const pid = e.pointerId;
        longPressTimer = setTimeout(() => {
          const info = activePointers.get(pid);
          if (!info || activePointers.size !== 1 || multiTouchGesture || info.maxDist >= 12) return;
          const hit = pickFrontStructure(info.lastX, info.lastY);
          if (hit) {
            longPressShown = true;
            showHoverChip(hit);
          }
        }, 380);
      }
    });

    window.addEventListener('pointermove', (e) => {
      const info = activePointers.get(e.pointerId);
      if (!info) return;
      info.lastX = e.clientX;
      info.lastY = e.clientY;
      const d = Math.hypot(e.clientX - info.startX, e.clientY - info.startY);
      if (d > info.maxDist) info.maxDist = d;
      if (info.maxDist >= (info.pointerType === 'touch' ? 12 : 6)) {
        clearTimeout(longPressTimer);
      }
    });

    window.addEventListener('pointercancel', (e) => {
      if (!activePointers.has(e.pointerId)) return;
      activePointers.delete(e.pointerId);
      clearTimeout(longPressTimer);
      if (activePointers.size === 0) {
        multiTouchGesture = false;
        longPressShown = false;
      }
    });

    window.addEventListener('pointerup', (e) => {
      const info = activePointers.get(e.pointerId);
      if (!info) return;
      activePointers.delete(e.pointerId);
      clearTimeout(longPressTimer);

      const wasMulti = multiTouchGesture;
      if (activePointers.size === 0) {
        multiTouchGesture = false;
      }

      if (!state.active || !state.runActive || wasMulti || e.target !== api.canvas) return;
      if (longPressShown) {
        longPressShown = false;
        return;
      }

      const dist = Math.max(info.maxDist, Math.hypot(e.clientX - info.startX, e.clientY - info.startY));
      const threshold = info.pointerType === 'touch' ? 12 : 6;
      if (dist >= threshold) return;
      if (info.pointerType === 'touch' && performance.now() - info.downTime > 600) return;
      if (state.playMode === 'cases' && state.missionStatus !== 'playing') return;

      const hit = pickFrontStructure(e.clientX, e.clientY);
      if (state.tool === 'remove') {
        handleRemoveClick(hit);
      } else if (state.tool === 'probe') {
        handleProbeClick(hit);
      }
    });

    api.canvas.addEventListener('pointerleave', (e) => {
      if (e.pointerType === 'mouse') hideHoverChip();
    });

    api.canvas.addEventListener('pointermove', (e) => {
      if (!state.active || !state.runActive) return;
      if (e.pointerType === 'touch' || e.buttons !== 0 || activePointers.size > 0) {
        if (e.buttons !== 0) hideHoverChip();
        return;
      }
      lastMouseEv = e;
      if (hoverRafPending) return;
      hoverRafPending = true;
      requestAnimationFrame(() => {
        hoverRafPending = false;
        if (!state.active || !state.runActive || !lastMouseEv) return;
        const hit = pickFrontStructure(lastMouseEv.clientX, lastMouseEv.clientY);
        showHoverChip(hit);
      });
    });

    window.addEventListener('keydown', (e) => {
      if (!state.active || api.isModalOpen()) return;
      const tag = e.target && e.target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (e.target && e.target.isContentEditable)) {
        return;
      }

      if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === 'z' || e.key === 'Z')) {
        e.preventDefault();
        if (state.playMode === 'sandbox' || state.missionStatus === 'playing') {
          restoreStructure();
        }
        return;
      }

      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const canAct = state.runActive && (state.playMode === 'sandbox' || state.missionStatus === 'playing');
      if (!canAct) return;

      if (e.key === '1') setTool('remove');
      else if (e.key === '2') handlePeelLayer();
      else if (e.key === '3') setTool('probe');
      else if (e.key === '4') restoreStructure();
    });
  });
})();
