(() => {
  'use strict';

  if (!window.AtlasAPI) return;

  // =========================================================================
  // Constants & Persistence Keys
  // =========================================================================
  const FREE_PROBES = 5;
  const PROBE_PENALTY = 15;
  const REMOVAL_PENALTY = 10;
  const DAMAGE_PENALTY = 100;
  const PEEL_PENALTY = 60;
  const RESTORE_PENALTY = 15;
  const HINT_PENALTY = 50;
  const DAMAGE_DIST_METERS = 0.08; // ~8 cm around target bounding box
  const EXPOSURE_WIN_RATIO = 0.6;
  const BASE_SCORE = 1000;
  const IDENTIFY_BONUS = 200;
  const REMOVE_ANIM_MS = 250;
  const HINT_PULSE_MS = 3000;
  const ID_RENDER_SIZE = 256;

  const VIEW_DEFS = [
    { key: 'front', label: 'Front', dir: [0, 0, 1], up: [0, 1, 0] },
    { key: 'back', label: 'Back', dir: [0, 0, -1], up: [0, 1, 0] },
    { key: 'left', label: 'Left', dir: [1, 0, 0], up: [0, 1, 0] }, // multiplied by anatomicalLeftSign
    { key: 'right', label: 'Right', dir: [-1, 0, 0], up: [0, 1, 0] },
    { key: 'top', label: 'Top', dir: [0, 1, 0], up: [0, 0, -1] },
    { key: 'bottom', label: 'Bottom', dir: [0, -1, 0], up: [0, 0, 1] },
  ];

  // =========================================================================
  // State & Initialization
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
    };

    if (!dom.pane || !dom.hud || !dom.tray) return;

    const allStructures = Array.from(api.structures.values());
    const savedPrefs = api.storage.load(DISSECT_KEYS.prefs, {});
    const initialSystems = Array.isArray(savedPrefs.systems) && savedPrefs.systems.length
      ? savedPrefs.systems.filter((s) => api.systemConfig[s])
      : api.systemOrder.filter((s) => s !== 'integumentary');

    const state = {
      active: false,
      savedExploreSnapshot: null,
      playMode: savedPrefs.playMode === 'sandbox' ? 'sandbox' : 'mission', // 'mission' | 'sandbox'
      tier: savedPrefs.tier === 'medium' || savedPrefs.tier === 'hard' ? savedPrefs.tier : 'easy',
      scopeSystems: new Set(initialSystems.length ? initialSystems : ['skeletal', 'muscular']),
      tool: 'scalpel', // 'scalpel' | 'peel' | 'probe' | 'none'
      trayCollapsed: typeof window !== 'undefined' && window.innerWidth < 900,

      // Depth precomputation
      depthComputed: false,
      depthComputing: false,
      depthProgress: 0,
      eligibleTargets: [],

      // Active run state
      missionActive: false,
      missionStatus: 'idle', // 'idle' | 'playing' | 'won' | 'failed'
      target: null,
      refAreas: null,
      exposureRatio: 0,
      bestViewKey: 'front',
      removedStack: [],
      removedSet: new Set(),
      removingAnims: new Map(), // structure -> { startTime, deltas: Map<mesh, Vector3> }
      penaltyTotal: 0,
      removalsCount: 0,
      damageCount: 0,
      probesUsed: 0,
      peelUses: 0,
      hintUses: 0,
      probeText: '',
      elapsedBeforePauseMs: 0,
      runStartMs: 0,
      timerHandle: null,
      exposureDebounceHandle: null,

      // Highlight / Hint FX
      probeHighlight: { structure: null, until: 0 },
      hintGroup: null,
      hintMat: null,
      hintUntil: 0,
      flashHandle: null,

      // Career & Study persistence
      bests: api.storage.load(DISSECT_KEYS.bests, {}),
      xp: Number(api.storage.load(DISSECT_KEYS.xp, 0)) || 0,
      studied: api.storage.load(DISSECT_KEYS.studied, []),
    };

    // Offscreen ID render resources (allocated lazily)
    let idRT = null;
    let idCam = null;
    let idPixelBuf = null;
    let targetIdMat = null;
    const blackColor = new THREE.Color(0x000000);
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();

    // =======================================================================
    // Helpers: Storage, Formatting, Math & Seeding
    // =======================================================================
    function savePrefs() {
      api.storage.save(DISSECT_KEYS.prefs, {
        playMode: state.playMode,
        tier: state.tier,
        systems: Array.from(state.scopeSystems),
      });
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

    function computeScore() {
      if (state.playMode === 'sandbox') return 0;
      const elapsedSec = getElapsedSeconds();
      const timePenalty = Math.max(0, Math.floor(elapsedSec) - 60);
      return Math.max(0, BASE_SCORE - state.penaltyTotal - timePenalty);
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

    function triggerDamageFlash() {
      dom.flash.classList.remove('hidden');
      // Force reflow so rapid flashes retrigger cleanly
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
      if (!state.active) return;
      if (state.tool === 'scalpel') c.classList.add('cursor-scalpel');
      else if (state.tool === 'peel') c.classList.add('cursor-peel');
      else if (state.tool === 'probe') c.classList.add('cursor-probe');
    }

    function setTool(nextTool) {
      state.tool = nextTool;
      updateCanvasCursor();
      renderHud();
    }

    // =======================================================================
    // Lazy Chunked Depth Precomputation
    // =======================================================================
    function startDepthPrecompute() {
      if (state.depthComputed || state.depthComputing) return;
      state.depthComputing = true;
      state.depthProgress = 0;
      renderSidebarPane();

      const validBoxes = allStructures.filter((s) => s.bbox && !s.bbox.isEmpty());
      const leftSign = api.anatomicalLeftSign;
      const total = allStructures.length;
      let idx = 0;

      function processChunk() {
        const chunkEnd = Math.min(total, idx + 120);
        for (; idx < chunkEnd; idx++) {
          const s = allStructures[idx];
          const box = s.bbox;
          if (!box || box.isEmpty()) {
            s.dissectSize = 0;
            s.dissectFrontCounts = { front: 0, back: 0, left: 0, right: 0, top: 0, bottom: 0 };
            s.dissectDepth = 0;
            s.dissectBestView = 'front';
            continue;
          }

          const sz = new THREE.Vector3();
          box.getSize(sz);
          s.dissectSize = Math.max(sz.x, sz.y, sz.z);

          if (s.sys === 'integumentary') {
            s.dissectFrontCounts = { front: 0, back: 0, left: 0, right: 0, top: 0, bottom: 0 };
            s.dissectDepth = 0;
            s.dissectBestView = 'front';
            continue;
          }

          const cx = s.center.x;
          const cy = s.center.y;
          const cz = s.center.z;
          let cFront = 0;
          let cBack = 0;
          let cPosX = 0;
          let cNegX = 0;
          let cTop = 0;
          let cBottom = 0;

          for (let j = 0; j < validBoxes.length; j++) {
            const o = validBoxes[j];
            if (o === s) continue;
            const ob = o.bbox;
            const inX = cx >= ob.min.x && cx <= ob.max.x;
            const inY = cy >= ob.min.y && cy <= ob.max.y;
            const inZ = cz >= ob.min.z && cz <= ob.max.z;

            if (inX && inY) {
              if (ob.max.z > cz) cFront++;
              if (ob.min.z < cz) cBack++;
            }
            if (inY && inZ) {
              if (ob.max.x > cx) cPosX++;
              if (ob.min.x < cx) cNegX++;
            }
            if (inX && inZ) {
              if (ob.max.y > cy) cTop++;
              if (ob.min.y < cy) cBottom++;
            }
          }

          const counts = {
            front: cFront,
            back: cBack,
            left: leftSign > 0 ? cPosX : cNegX,
            right: leftSign > 0 ? cNegX : cPosX,
            top: cTop,
            bottom: cBottom,
          };

          let minD = Infinity;
          let bestV = 'front';
          for (const v of VIEW_DEFS) {
            if (counts[v.key] < minD) {
              minD = counts[v.key];
              bestV = v.key;
            }
          }
          s.dissectFrontCounts = counts;
          s.dissectDepth = minD;
          s.dissectBestView = bestV;
        }

        state.depthProgress = Math.round((idx / Math.max(1, total)) * 100);
        if (idx < total) {
          renderSidebarPane();
          requestAnimationFrame(processChunk);
        } else {
          finalizeDepthTiers();
          state.depthComputing = false;
          state.depthComputed = true;
          state.depthProgress = 100;
          renderSidebarPane();
          if (state.active && !state.missionActive && state.playMode === 'mission') {
            startDailyOrRandomPrompt();
          }
        }
      }

      requestAnimationFrame(processChunk);
    }

    function finalizeDepthTiers() {
      // Exclude integumentary skin & microscopic fragments from mission targets;
      // prefer structures with depth >= 1 so every mission requires dissection.
      const eligible = [];
      for (const s of allStructures) {
        if (s.sys === 'integumentary') continue;
        // Skip obscure sub-parts: hard to find and hard to learn as a mission target.
        if (/\b(tributary|branch|branches|set of|segment|subdivision|decussation|mesoappendix|intermediate tendon)\b/i.test(s.name)) continue;
        if (!s.bbox || s.bbox.isEmpty() || s.dissectSize < 0.022 || s.dissectDepth < 1) continue;
        eligible.push(s);
      }

      // Ensure every non-skin system has fallback targets if none met primary criteria
      for (const sys of api.systemOrder) {
        if (sys === 'integumentary') continue;
        if (!eligible.some((s) => s.sys === sys)) {
          for (const s of allStructures) {
            if (s.sys === sys && s.bbox && !s.bbox.isEmpty() && s.dissectSize >= 0.008) {
              eligible.push(s);
            }
          }
        }
      }

      const sortedDepths = eligible.map((s) => s.dissectDepth).sort((a, b) => a - b);
      const q33 = sortedDepths.length ? sortedDepths[Math.floor(sortedDepths.length * 0.33)] : 2;
      const q67 = sortedDepths.length ? sortedDepths[Math.floor(sortedDepths.length * 0.67)] : 5;

      for (const s of eligible) {
        if (s.dissectDepth <= q33) s.dissectTier = 'easy';
        else if (s.dissectDepth <= q67) s.dissectTier = 'medium';
        else s.dissectTier = 'hard';
      }

      eligible.sort((a, b) => a.name.localeCompare(b.name));
      state.eligibleTargets = eligible;
    }

    function getMissionPool(tierOverride) {
      const tier = tierOverride || state.tier;
      return state.eligibleTargets.filter(
        (s) => state.scopeSystems.has(s.sys) && s.dissectTier === tier
      );
    }

    // =======================================================================
    // ID-Render Exposure Test (256px WebGLRenderTarget)
    // =======================================================================
    function ensureIdRenderResources() {
      if (idRT) return;
      idRT = new THREE.WebGLRenderTarget(ID_RENDER_SIZE, ID_RENDER_SIZE, {
        minFilter: THREE.NearestFilter,
        magFilter: THREE.NearestFilter,
        format: THREE.RGBAFormat,
        type: THREE.UnsignedByteType,
        depthBuffer: true,
        stencilBuffer: false,
      });
      idCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.05, 6.0);
      idPixelBuf = new Uint8Array(ID_RENDER_SIZE * ID_RENDER_SIZE * 4);
      targetIdMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });

      // Cache one shared flat ID material per structure (channels kept <= 200/255)
      for (let i = 0; i < allStructures.length; i++) {
        const s = allStructures[i];
        const idNum = i + 1;
        const r = (idNum % 200) + 1;
        const g = (Math.floor(idNum / 200) % 200) + 1;
        const b = 1;
        const color = new THREE.Color();
        if ('LinearSRGBColorSpace' in THREE) {
          color.setRGB(r / 255, g / 255, b / 255, THREE.LinearSRGBColorSpace);
        } else {
          color.setRGB(r / 255, g / 255, b / 255);
        }
        s.dissectIdMat = new THREE.MeshBasicMaterial({ color, toneMapped: false });
      }
    }

    function frameIdCameraForTarget(target, viewDef) {
      const sz = new THREE.Vector3();
      target.bbox.getSize(sz);
      const half = Math.max(sz.x, sz.y, sz.z, 0.04) * 0.72;
      idCam.left = -half;
      idCam.right = half;
      idCam.top = half;
      idCam.bottom = -half;
      idCam.near = 0.05;
      idCam.far = 6.0;
      idCam.updateProjectionMatrix();

      const dx = viewDef.key === 'left' || viewDef.key === 'right'
        ? viewDef.dir[0] * api.anatomicalLeftSign
        : viewDef.dir[0];
      const dir = new THREE.Vector3(dx, viewDef.dir[1], viewDef.dir[2]);
      idCam.position.copy(target.center).addScaledVector(dir, 2.5);
      idCam.up.set(viewDef.up[0], viewDef.up[1], viewDef.up[2]);
      idCam.lookAt(target.center);
      idCam.updateMatrixWorld(true);
    }

    function countWhitePixels(buf) {
      let count = 0;
      for (let i = 0; i < buf.length; i += 4) {
        if (buf[i] >= 245 && buf[i + 1] >= 245 && buf[i + 2] >= 245) {
          count++;
        }
      }
      return count;
    }

    function renderTargetExposureViews(target, onlyTargetAlone) {
      ensureIdRenderResources();
      const renderer = api.renderer;
      const scene = api.scene;

      const oldRT = renderer.getRenderTarget();
      const oldTM = renderer.toneMapping;
      const oldClip = renderer.clippingPlanes;
      const oldBg = scene.background;
      const oldClearColor = renderer.getClearColor(new THREE.Color());
      const oldClearAlpha = renderer.getClearAlpha();
      const oldHintVis = state.hintGroup ? state.hintGroup.visible : false;

      const changedMaterials = [];
      const tempHidden = [];
      const tempShown = [];
      const counts = new Array(VIEW_DEFS.length).fill(0);

      try {
        renderer.toneMapping = THREE.NoToneMapping;
        renderer.clippingPlanes = [];
        scene.background = blackColor;
        renderer.setClearColor(blackColor, 1);
        renderer.setRenderTarget(idRT);
        if (state.hintGroup) state.hintGroup.visible = false;

        if (onlyTargetAlone) {
          for (const s of allStructures) {
            if (s === target) {
              for (const m of s.meshes) {
                if (!m.visible) {
                  m.visible = true;
                  tempShown.push(m);
                }
                changedMaterials.push({ m, prev: m.material });
                m.material = targetIdMat;
              }
            } else {
              for (const m of s.meshes) {
                if (m.visible) {
                  m.visible = false;
                  tempHidden.push(m);
                }
              }
            }
          }
        } else {
          for (const s of allStructures) {
            if (!s.visible) continue;
            const idMat = s === target ? targetIdMat : s.dissectIdMat;
            for (const m of s.meshes) {
              if (!m.visible) continue;
              changedMaterials.push({ m, prev: m.material });
              m.material = idMat;
            }
          }
        }

        for (let v = 0; v < VIEW_DEFS.length; v++) {
          frameIdCameraForTarget(target, VIEW_DEFS[v]);
          renderer.clear();
          renderer.render(scene, idCam);
          renderer.readRenderTargetPixels(idRT, 0, 0, ID_RENDER_SIZE, ID_RENDER_SIZE, idPixelBuf);
          counts[v] = countWhitePixels(idPixelBuf);
        }
      } finally {
        for (const item of changedMaterials) item.m.material = item.prev;
        for (const m of tempHidden) m.visible = true;
        for (const m of tempShown) m.visible = false;
        if (state.hintGroup) state.hintGroup.visible = oldHintVis;
        renderer.setRenderTarget(oldRT);
        renderer.toneMapping = oldTM;
        renderer.clippingPlanes = oldClip;
        scene.background = oldBg;
        renderer.setClearColor(oldClearColor, oldClearAlpha);
      }

      return counts;
    }

    function scheduleExposureCheck() {
      if (!state.active || state.playMode !== 'mission' || state.missionStatus !== 'playing' || !state.target) {
        return;
      }
      clearTimeout(state.exposureDebounceHandle);
      state.exposureDebounceHandle = setTimeout(() => {
        evaluateExposureNow();
      }, 90);
    }

    function evaluateExposureNow() {
      if (!state.active || state.playMode !== 'mission' || state.missionStatus !== 'playing' || !state.target || !state.refAreas) {
        return;
      }
      const visCounts = renderTargetExposureViews(state.target, false);
      let bestRatio = 0;
      let bestViewKey = VIEW_DEFS[0].key;

      for (let v = 0; v < VIEW_DEFS.length; v++) {
        const ref = state.refAreas[v];
        if (ref <= 0) continue;
        const ratio = Math.min(1, visCounts[v] / ref);
        if (ratio > bestRatio) {
          bestRatio = ratio;
          bestViewKey = VIEW_DEFS[v].key;
        }
      }

      state.exposureRatio = bestRatio;
      state.bestViewKey = bestViewKey;
      renderHud();

      if (bestRatio >= EXPOSURE_WIN_RATIO && state.removalsCount > 0) {
        handleMissionSuccess();
      }
    }

    // =======================================================================
    // Mesh Reset, Animations & Visual Helpers
    // =======================================================================
    function cacheOriginalMeshPositions() {
      for (const s of allStructures) {
        for (const m of s.meshes) {
          if (!m.userData.dissectOrigPos) {
            m.userData.dissectOrigPos = m.position.clone();
          }
        }
      }
    }

    function resetAllBodyStructures() {
      cacheOriginalMeshPositions();
      state.removingAnims.clear();
      state.removedStack = [];
      state.removedSet.clear();

      for (const s of allStructures) {
        for (const m of s.meshes) {
          if (m.userData.dissectOrigPos) {
            m.position.copy(m.userData.dissectOrigPos);
          }
          m.visible = true;
        }
        s.visible = true;
        s.material.opacity = 1.0;
        if (s.material.transparent) {
          s.material.transparent = false;
          s.material.depthWrite = true;
          s.material.needsUpdate = true;
        }
        s.material.emissive.setHex(0x000000);
        s.material.emissiveIntensity = 0;
      }
      api.setAllSystemsOpaque();
      renderTray();
    }

    function applyDissectVisibilityState() {
      cacheOriginalMeshPositions();
      for (const s of allStructures) {
        const vis = !state.removedSet.has(s);
        s.visible = vis;
        for (const m of s.meshes) {
          if (m.userData.dissectOrigPos) {
            m.position.copy(m.userData.dissectOrigPos);
          }
          m.visible = vis;
        }
        s.material.opacity = 1.0;
        if (s.material.transparent) {
          s.material.transparent = false;
          s.material.depthWrite = true;
          s.material.needsUpdate = true;
        }
        s.material.emissive.setHex(0x000000);
        s.material.emissiveIntensity = 0;
      }
      api.render();
      renderTray();
    }

    function clearHintOverlay() {
      state.hintUntil = 0;
      if (state.hintGroup) {
        api.scene.remove(state.hintGroup);
        state.hintGroup = null;
      }
      if (state.hintMat) {
        state.hintMat.dispose();
        state.hintMat = null;
      }
    }

    function activateHintPulse() {
      if (state.playMode !== 'mission' || state.missionStatus !== 'playing' || !state.target) return;
      clearHintOverlay();

      state.hintUses += 1;
      state.penaltyTotal += HINT_PENALTY;
      api.showToast(`Hint: target X-ray pulse for 3s (−${HINT_PENALTY})`);

      const group = new THREE.Group();
      const mat = new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        wireframe: true,
        transparent: true,
        opacity: 0.75,
        depthTest: false,
        depthWrite: false,
      });

      api.modelPivot.updateMatrixWorld(true);
      for (const origMesh of state.target.meshes) {
        const xm = new THREE.Mesh(origMesh.geometry, mat);
        xm.matrixAutoUpdate = false;
        xm.matrix.copy(origMesh.matrixWorld);
        xm.renderOrder = 999;
        xm.frustumCulled = false;
        group.add(xm);
      }

      api.scene.add(group);
      state.hintGroup = group;
      state.hintMat = mat;
      state.hintUntil = performance.now() + HINT_PULSE_MS;
      api.render();
      renderHud();
    }

    function startRemoveAnimation(structure) {
      if (state.removedSet.has(structure) || state.removingAnims.has(structure)) return;
      cacheOriginalMeshPositions();

      const outwardWorld = structure.center.clone();
      if (outwardWorld.lengthSq() < 1e-5) {
        outwardWorld.copy(api.camera.position).sub(api.controls.target);
      }
      if (outwardWorld.lengthSq() < 1e-5) outwardWorld.set(0, 0, 1);
      outwardWorld.normalize();

      const worldEnd = structure.center.clone().addScaledVector(outwardWorld, 0.14);
      const deltas = new Map();

      for (const mesh of structure.meshes) {
        if (mesh.parent) {
          const p0 = mesh.parent.worldToLocal(structure.center.clone());
          const p1 = mesh.parent.worldToLocal(worldEnd.clone());
          deltas.set(mesh, p1.sub(p0));
        } else {
          deltas.set(mesh, outwardWorld.clone().multiplyScalar(0.14));
        }
      }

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
      for (const mesh of structure.meshes) {
        if (mesh.userData.dissectOrigPos) {
          mesh.position.copy(mesh.userData.dissectOrigPos);
        }
        mesh.visible = false;
      }
      structure.visible = false;
      structure.material.opacity = 1.0;
      if (structure.material.transparent) {
        structure.material.transparent = false;
        structure.material.depthWrite = true;
        structure.material.needsUpdate = true;
      }
      if (!state.removedSet.has(structure)) {
        state.removedSet.add(structure);
        state.removedStack.push(structure);
      }
      api.render();
      renderTray();
      scheduleExposureCheck();
    }

    function onTick(now) {
      if (!state.active) return;

      // Update removal fly-away + fade animations
      if (state.removingAnims.size > 0) {
        const finished = [];
        for (const [s, anim] of state.removingAnims.entries()) {
          const u = Math.min(1, (now - anim.startTime) / REMOVE_ANIM_MS);
          const eased = 1 - Math.pow(1 - u, 3);
          for (const mesh of s.meshes) {
            const orig = mesh.userData.dissectOrigPos;
            const delta = anim.deltas.get(mesh);
            if (orig && delta) {
              mesh.position.copy(orig).addScaledVector(delta, eased);
            }
          }
          s.material.opacity = Math.max(0, 1 - eased);
          if (u >= 1) finished.push(s);
        }
        for (const s of finished) {
          finalizeRemoval(s);
        }
        api.render();
      }

      // Update Probe temporary highlight
      if (state.probeHighlight.structure && now >= state.probeHighlight.until) {
        const prev = state.probeHighlight.structure;
        state.probeHighlight.structure = null;
        if (!state.removedSet.has(prev)) {
          api.setStructureState(prev, { highlight: false });
        }
      }

      // Update Hint X-ray pulse
      if (state.hintGroup && state.hintMat) {
        if (now >= state.hintUntil) {
          clearHintOverlay();
          api.render();
        } else {
          const remaining = state.hintUntil - now;
          const pulse = 0.35 + 0.5 * (0.5 + 0.5 * Math.sin(remaining * 0.015));
          state.hintMat.opacity = pulse;
          api.render();
        }
      }
    }

    // =======================================================================
    // Dissection Tools: Scalpel, Layer Peel, Probe, Restore
    // =======================================================================
    function pickFrontStructure(clientX, clientY) {
      const rect = api.canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;

      pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, api.camera);

      const hits = raycaster.intersectObjects(api.getPickables(), false);
      const clipping = api.isClippingEnabled();
      const clipPlane = api.getClipPlane();

      for (const hit of hits) {
        const obj = hit.object;
        if (!obj.visible) continue;
        if (clipping && clipPlane.distanceToPoint(hit.point) < 0) continue;
        const s = obj.userData && obj.userData.structure;
        if (!s || !s.visible || state.removedSet.has(s) || state.removingAnims.has(s)) continue;
        return s;
      }
      return null;
    }

    function handleScalpelClick(hit) {
      if (!hit) return;

      if (state.playMode === 'mission' && hit === state.target) {
        handleMissionFailed(hit);
        return;
      }

      let damaged = false;
      if (
        state.playMode === 'mission' &&
        state.target &&
        (hit.sys === 'nervous' || hit.sys === 'circulatory') &&
        bboxDistance(hit.bbox, state.target.bbox) <= DAMAGE_DIST_METERS
      ) {
        damaged = true;
        state.damageCount += 1;
        state.penaltyTotal += DAMAGE_PENALTY;
        triggerDamageFlash();
        api.showToast(`Damaged neighbouring structure: ${api.getDisplayName(hit)} (−${DAMAGE_PENALTY})`);
      } else if (state.playMode === 'mission') {
        state.penaltyTotal += REMOVAL_PENALTY;
      }

      if (!damaged && state.playMode === 'sandbox') {
        api.showToast(`Removed ${api.getDisplayName(hit)}`);
      }

      state.removalsCount += 1;
      startRemoveAnimation(hit);
      renderHud();
    }

    /**
     * Layer Peel bulk shortcut (Tool 2):
     * Defines 5 outer-to-inner anatomical layers using system + precomputed depth:
     *   0. Skin (integumentary)
     *   1. Superficial Muscle (muscular, minDepth <= 2)
     *   2. Deep Muscle (muscular, minDepth > 2)
     *   3. Outer Skeleton & Viscera (skeletal/respiratory/digestive/endocrine/renal/reproductive, minDepth <= 4)
     *   4. Remaining Deep Structures (excluding target; and in mission mode, excluding nervous/circulatory)
     */
    function handleLayerPeelClick() {
      const isAvail = (s) =>
        s.visible &&
        !state.removedSet.has(s) &&
        !state.removingAnims.has(s) &&
        s !== state.target;

      const layers = [
        {
          label: 'Skin',
          match: (s) => isAvail(s) && s.sys === 'integumentary',
        },
        {
          label: 'Superficial Muscle',
          match: (s) => isAvail(s) && s.sys === 'muscular' && s.dissectDepth <= 2,
        },
        {
          label: 'Deep Muscle',
          match: (s) => isAvail(s) && s.sys === 'muscular' && s.dissectDepth > 2,
        },
        {
          label: 'Outer Skeleton & Viscera',
          match: (s) =>
            isAvail(s) &&
            s.sys !== 'nervous' &&
            s.sys !== 'circulatory' &&
            s.sys !== 'muscular' &&
            s.sys !== 'integumentary' &&
            s.dissectDepth <= 4,
        },
        {
          label: 'Remaining Outer Structures',
          match: (s) =>
            isAvail(s) &&
            (state.playMode === 'sandbox' || (s.sys !== 'nervous' && s.sys !== 'circulatory')),
        },
      ];

      let chosenLayer = null;
      let toRemove = [];
      for (const layer of layers) {
        const list = allStructures.filter(layer.match);
        if (list.length > 0) {
          chosenLayer = layer;
          toRemove = list;
          break;
        }
      }

      if (!chosenLayer || toRemove.length === 0) {
        api.showToast('No outer layers left to peel.');
        return;
      }

      if (state.playMode === 'mission') {
        state.peelUses += 1;
        state.penaltyTotal += PEEL_PENALTY;
        state.removalsCount += toRemove.length;
        api.showToast(`Layer Peel: ${chosenLayer.label} (${toRemove.length} removed, −${PEEL_PENALTY})`);
      } else {
        api.showToast(`Layer Peel: ${chosenLayer.label} (${toRemove.length} removed)`);
      }

      api.modelPivot.updateMatrixWorld(true);
      for (const s of toRemove) {
        startRemoveAnimation(s);
      }
      renderHud();
    }

    function handleProbeClick(hit) {
      if (!hit) return;

      if (state.probeHighlight.structure && !state.removedSet.has(state.probeHighlight.structure)) {
        api.setStructureState(state.probeHighlight.structure, { highlight: false });
      }
      state.probeHighlight = { structure: hit, until: performance.now() + 1200 };
      api.setStructureState(hit, { highlight: true, highlightColor: 0x38bdf8, emissiveIntensity: 0.7 });

      const name = api.getDisplayName(hit);
      const sysLabel = api.systemConfig[hit.sys] ? api.systemConfig[hit.sys].label : hit.sys;
      state.probesUsed += 1;

      if (state.playMode === 'mission') {
        if (state.probesUsed > FREE_PROBES) {
          state.penaltyTotal += PROBE_PENALTY;
          state.probeText = `${name} (${sysLabel}) [−${PROBE_PENALTY}]`;
          api.showToast(`Probe: ${name} (−${PROBE_PENALTY})`);
        } else {
          const left = FREE_PROBES - state.probesUsed;
          state.probeText = `${name} (${sysLabel})`;
          api.showToast(`Probe (${left} free left): ${name}`);
        }
      } else {
        state.probeText = `${name} (${sysLabel})`;
        api.showToast(`Probe: ${name}`);
      }
      renderHud();
    }

    function restoreStructure(targetStruct) {
      let s = targetStruct;
      if (!s) {
        if (state.removedStack.length === 0) {
          api.showToast('Tray is empty.');
          return;
        }
        s = state.removedStack.pop();
      } else {
        const idx = state.removedStack.lastIndexOf(s);
        if (idx >= 0) state.removedStack.splice(idx, 1);
      }

      if (!s) return;
      state.removedSet.delete(s);
      s.visible = true;
      for (const m of s.meshes) {
        if (m.userData.dissectOrigPos) {
          m.position.copy(m.userData.dissectOrigPos);
        }
        m.visible = true;
      }
      s.material.opacity = 1.0;
      if (s.material.transparent) {
        s.material.transparent = false;
        s.material.depthWrite = true;
        s.material.needsUpdate = true;
      }
      s.material.emissive.setHex(0x000000);
      s.material.emissiveIntensity = 0;

      if (state.playMode === 'mission' && state.missionStatus === 'playing') {
        state.penaltyTotal += RESTORE_PENALTY;
        api.showToast(`Restored ${api.getDisplayName(s)} (−${RESTORE_PENALTY})`);
      } else {
        api.showToast(`Restored ${api.getDisplayName(s)}`);
      }

      api.render();
      renderTray();
      renderHud();
      scheduleExposureCheck();
    }

    // =======================================================================
    // Mission Lifecycle, Scoring, Results Modal & Leaderboard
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
          updateHudTimerAndScore();
        }
      }, 1000);
    }

    function beginMission(target) {
      if (!target) {
        api.showToast('No matching target in selected scope and tier.');
        return;
      }
      clearTimeout(state.exposureDebounceHandle);
      clearHintOverlay();
      stopTimer();

      state.playMode = 'mission';
      savePrefs();
      state.missionActive = true;
      state.missionStatus = 'playing';
      state.target = target;
      state.exposureRatio = 0;
      state.bestViewKey = target.dissectBestView || 'front';
      state.penaltyTotal = 0;
      state.removalsCount = 0;
      state.damageCount = 0;
      state.probesUsed = 0;
      state.peelUses = 0;
      state.hintUses = 0;
      state.probeText = '';
      state.elapsedBeforePauseMs = 0;
      if (state.tool === 'none') state.tool = 'scalpel';

      resetAllBodyStructures();
      state.refAreas = renderTargetExposureViews(target, true);
      evaluateExposureNow();
      startTimer();
      updateCanvasCursor();
      renderSidebarPane();
      renderHud();
      api.setCameraPreset('reset');
    }

    function beginSandbox() {
      clearTimeout(state.exposureDebounceHandle);
      clearHintOverlay();
      stopTimer();

      state.playMode = 'sandbox';
      savePrefs();
      state.missionActive = true;
      state.missionStatus = 'playing';
      state.target = null;
      state.refAreas = null;
      state.exposureRatio = 0;
      state.penaltyTotal = 0;
      state.removalsCount = 0;
      state.damageCount = 0;
      state.probesUsed = 0;
      state.peelUses = 0;
      state.hintUses = 0;
      state.probeText = '';
      state.elapsedBeforePauseMs = 0;
      if (state.tool === 'none') state.tool = 'scalpel';

      resetAllBodyStructures();
      updateCanvasCursor();
      renderSidebarPane();
      renderHud();
    }

    function startRandomCase() {
      if (!state.depthComputed) {
        startDepthPrecompute();
        return;
      }
      const pool = getMissionPool();
      if (pool.length === 0) {
        api.showToast('No targets match the selected tier and systems.');
        return;
      }
      const candidates = pool.length > 1 && state.target
        ? pool.filter((s) => s !== state.target)
        : pool;
      const pick = candidates[Math.floor(Math.random() * candidates.length)];
      beginMission(pick);
      if (api.closeSidebarIfNarrow) api.closeSidebarIfNarrow();
    }

    function startDailyCase() {
      if (!state.depthComputed) {
        startDepthPrecompute();
        return;
      }
      let pool = getMissionPool();
      if (pool.length === 0) {
        pool = state.eligibleTargets.filter((s) => s.dissectTier === state.tier);
      }
      if (pool.length === 0) pool = state.eligibleTargets;
      if (pool.length === 0) {
        api.showToast('No eligible targets available.');
        return;
      }
      const seedStr = `${getTodaySeedStr()}|${state.tier}`;
      const idx = hashString(seedStr) % pool.length;
      beginMission(pool[idx]);
      if (api.closeSidebarIfNarrow) api.closeSidebarIfNarrow();
      api.showToast(`Daily Case (${getTodaySeedStr()} · ${state.tier})`);
    }

    function startDailyOrRandomPrompt() {
      const pool = getMissionPool();
      if (pool.length > 0) {
        const pick = pool[Math.floor(Math.random() * pool.length)];
        beginMission(pick);
      } else {
        renderSidebarPane();
        renderHud();
      }
    }

    /**
     * Star thresholds documented for Dissect missions:
     *   par = max(1, ceil(0.5 * frontCountOfBestView))
     *   3 stars: 0 damage, removals <= max(par + 1, ceil(par * 1.25)), score >= 700
     *   2 stars: score >= 450 and (damage <= 1 or removals <= par * 2 + 2)
     *   1 star:  mission exposure >= 60%
     */
    function computeStars(score, removals, damage, par) {
      if (damage === 0 && removals <= Math.max(par + 1, Math.ceil(par * 1.25)) && score >= 700) {
        return 3;
      }
      if (score >= 450 && (damage <= 1 || removals <= par * 2 + 2)) {
        return 2;
      }
      return 1;
    }

    function recordMissionCompletion(target, tier, score, stars, elapsedSec, removals, damage) {
      const missionId = `${target.name}|${tier}`;
      const prev = state.bests[missionId];
      if (!prev || score > prev.score) {
        state.bests[missionId] = {
          missionId,
          targetKey: target.key,
          tier,
          score,
          stars,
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

    function buildIdentifyChoices(target) {
      const mode = api.getNamesMode();
      const labelFor = (s) => api.getDisplayName(s, mode);
      const used = new Set([labelFor(target).toLowerCase()]);

      const sameSys = allStructures.filter(
        (s) => s.key !== target.key && s.sys === target.sys && !used.has(labelFor(s).toLowerCase())
      );
      const otherSys = allStructures.filter(
        (s) => s.key !== target.key && s.sys !== target.sys && !used.has(labelFor(s).toLowerCase())
      );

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

    function handleMissionSuccess() {
      if (state.missionStatus !== 'playing' || !state.target) return;
      clearTimeout(state.exposureDebounceHandle);
      clearHintOverlay();
      stopTimer();
      state.missionStatus = 'won';

      const target = state.target;
      const tier = state.tier;
      const elapsedSec = getElapsedSeconds();
      const baseScore = computeScore();
      const frontCount = (target.dissectFrontCounts && target.dissectFrontCounts[state.bestViewKey]) || target.dissectDepth || 1;
      const par = Math.max(1, Math.ceil(0.5 * frontCount));
      const stars = computeStars(baseScore, state.removalsCount, state.damageCount, par);

      api.setStructureState(target, {
        visible: true,
        opacity: 1.0,
        highlight: true,
        highlightColor: 0x22c55e,
        emissiveIntensity: 0.75,
      });
      api.flyTo(target);

      recordMissionCompletion(target, tier, baseScore, stars, elapsedSec, state.removalsCount, state.damageCount);
      addCareerXp(baseScore);
      renderHud();
      renderSidebarPane();

      // Open Results Modal with "Identify it" (+200)
      let currentScore = baseScore;
      let identifyAnswered = false;
      const choices = buildIdentifyChoices(target);

      api.openModal('Dissection Complete!', (body) => {
        const starStr = '★'.repeat(stars) + '☆'.repeat(3 - stars);
        const hero = document.createElement('div');
        hero.style.display = 'flex';
        hero.style.flexWrap = 'wrap';
        hero.style.justifyContent = 'space-between';
        hero.style.alignItems = 'center';
        hero.style.gap = '8px';
        hero.innerHTML = `
          <div>
            <div style="font-size:15px;font-weight:650;">${escapeHtml(api.getDisplayName(target))}</div>
            <div style="font-size:12px;color:var(--text-secondary);">Exposed ${Math.round(state.exposureRatio * 100)}% (${state.bestViewKey}) &middot; Par ${par} removals</div>
          </div>
          <div class="dissect-stars" style="font-size:20px;">${starStr}</div>
        `;
        body.appendChild(hero);

        const summary = document.createElement('div');
        summary.className = 'dissect-result-summary';
        const scoreCell = document.createElement('div');
        scoreCell.innerHTML = `Score: <strong>${currentScore}</strong>`;
        const remCell = document.createElement('div');
        remCell.innerHTML = `Removals: <strong>${state.removalsCount}</strong> (Par ${par})`;
        const dmgCell = document.createElement('div');
        dmgCell.innerHTML = `Damage: <strong>${state.damageCount}</strong>`;
        const timeCell = document.createElement('div');
        timeCell.innerHTML = `Time: <strong>${formatTime(elapsedSec)}</strong>`;
        summary.append(scoreCell, remCell, dmgCell, timeCell);
        body.appendChild(summary);

        // Identify it (+200)
        const idCard = document.createElement('div');
        idCard.className = 'quiz-card';
        const idTitle = document.createElement('h3');
        idTitle.textContent = `Follow-up: Identify it (+${IDENTIFY_BONUS})`;
        idCard.appendChild(idTitle);

        const choiceList = document.createElement('div');
        choiceList.className = 'choice-list';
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
              const newStars = computeStars(currentScore, state.removalsCount, state.damageCount, par);
              scoreCell.innerHTML = `Score: <strong>${currentScore}</strong> (+${IDENTIFY_BONUS})`;
              recordMissionCompletion(target, tier, currentScore, newStars, elapsedSec, state.removalsCount, state.damageCount);
              addCareerXp(IDENTIFY_BONUS);
              renderSidebarPane();
              fbDiv.classList.add('right');
              fbDiv.textContent = `Correct! +${IDENTIFY_BONUS} bonus XP & score.`;
            } else {
              fbDiv.classList.add('wrong');
              fbDiv.textContent = `Incorrect — the structure is ${api.getDisplayName(target)}.`;
            }
          });
          choiceList.appendChild(btn);
        }

        idCard.append(choiceList, fbDiv);
        body.appendChild(idCard);

        const actions = document.createElement('div');
        actions.className = 'dissect-btn-row';

        const bmBtn = document.createElement('button');
        bmBtn.type = 'button';
        bmBtn.className = 'modal-btn';
        const syncBmText = () => {
          bmBtn.textContent = api.isBookmarked(target) ? '★ Bookmarked' : '☆ Bookmark';
        };
        syncBmText();
        bmBtn.addEventListener('click', () => {
          api.toggleBookmark(target);
          syncBmText();
          renderSidebarPane();
        });

        const retryBtn = document.createElement('button');
        retryBtn.type = 'button';
        retryBtn.className = 'modal-btn';
        retryBtn.textContent = 'Retry';
        retryBtn.addEventListener('click', () => {
          api.closeModal();
          beginMission(target);
        });

        const nextBtn = document.createElement('button');
        nextBtn.type = 'button';
        nextBtn.className = 'primary-btn';
        nextBtn.textContent = 'Next Random Case';
        nextBtn.addEventListener('click', () => {
          api.closeModal();
          startRandomCase();
        });

        actions.append(bmBtn, retryBtn, nextBtn);
        body.appendChild(actions);
      });
    }

    function handleMissionFailed(hitTarget) {
      clearTimeout(state.exposureDebounceHandle);
      clearHintOverlay();
      stopTimer();
      state.missionStatus = 'failed';
      triggerDamageFlash();

      api.setStructureState(hitTarget, {
        visible: true,
        opacity: 1.0,
        highlight: true,
        highlightColor: 0xef4444,
        emissiveIntensity: 0.85,
      });
      renderHud();

      api.openModal('Mission Failed', (body) => {
        const msg = document.createElement('p');
        msg.style.margin = '0';
        msg.textContent = `You cut the target structure (${api.getDisplayName(hitTarget)}) with the scalpel instead of exposing it!`;
        body.appendChild(msg);

        const actions = document.createElement('div');
        actions.className = 'dissect-btn-row';

        const retryBtn = document.createElement('button');
        retryBtn.type = 'button';
        retryBtn.className = 'primary-btn';
        retryBtn.textContent = 'Retry Mission';
        retryBtn.addEventListener('click', () => {
          api.closeModal();
          beginMission(hitTarget);
        });

        const newBtn = document.createElement('button');
        newBtn.type = 'button';
        newBtn.className = 'modal-btn';
        newBtn.textContent = 'New Random Case';
        newBtn.addEventListener('click', () => {
          api.closeModal();
          startRandomCase();
        });

        actions.append(retryBtn, newBtn);
        body.appendChild(actions);
      });
    }

    // =======================================================================
    // UI Rendering: HUD, Tray & Sidebar Panel
    // =======================================================================
    function escapeHtml(str) {
      return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    }

    const TOOL_ICONS = {
      orbit: '<svg class="dissect-tool-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 11V6a2 2 0 0 0-4 0v5"/><path d="M14 10V4a2 2 0 0 0-4 0v6"/><path d="M10 10.5V6a2 2 0 0 0-4 0v8"/><path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15"/></svg>',
      scalpel: '<svg class="dissect-tool-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 21l4-4"/><path d="M7 17L19 5l2 2L9 19z"/><path d="M14 10l2 2"/></svg>',
      peel: '<svg class="dissect-tool-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 12 12 17 22 12"/><polyline points="2 17 12 22 22 17"/></svg>',
      probe: '<svg class="dissect-tool-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.35-4.35"/></svg>',
      restore: '<svg class="dissect-tool-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13"/></svg>',
      hint: '<svg class="dissect-tool-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18h6"/><path d="M10 22h4"/><path d="M12 2a7 7 0 0 0-4 12.7c.7.6 1 1.3 1 2.3h6c0-1 .3-1.7 1-2.3A7 7 0 0 0 12 2z"/></svg>',
      reset: '<svg class="dissect-tool-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><polyline points="21 3 21 9 15 9"/></svg>',
    };

    function updateHudTimerAndScore() {
      const timeEl = dom.hud.querySelector('[data-hud="time"]');
      const scoreEl = dom.hud.querySelector('[data-hud="score"]');
      if (!timeEl || !scoreEl) {
        renderHud();
        return;
      }
      timeEl.textContent = formatTime(getElapsedSeconds());
      scoreEl.textContent = String(computeScore());
    }

    function renderHud() {
      if (!state.active) {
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
        title.textContent = 'Sandbox Dissection';
      } else if (state.target) {
        title.textContent = `Expose: ${api.getDisplayName(state.target)}`;
      } else if (state.depthComputing) {
        title.textContent = `Preparing Dissect (${state.depthProgress}%)...`;
      } else {
        title.textContent = 'Select a mission from the Dissect panel';
      }

      const stats = document.createElement('div');
      stats.className = 'dissect-hud-stats';
      if (state.playMode === 'mission') {
        const probesLeft = Math.max(0, FREE_PROBES - state.probesUsed);
        stats.innerHTML = `
          <span class="dissect-stat-pill">Time <strong data-hud="time">${formatTime(getElapsedSeconds())}</strong></span>
          <span class="dissect-stat-pill">Score <strong data-hud="score">${computeScore()}</strong></span>
          <span class="dissect-stat-pill">Probes <strong>${probesLeft}/${FREE_PROBES}</strong></span>
        `;
      } else {
        stats.innerHTML = `<span class="dissect-stat-pill">Removed <strong>${state.removedStack.length}</strong></span>`;
      }

      topRow.append(title, stats);
      dom.hud.appendChild(topRow);

      if (state.playMode === 'mission' && state.target) {
        const expWrap = document.createElement('div');
        expWrap.className = 'dissect-exposure-wrap';
        const pct = Math.min(100, Math.round(state.exposureRatio * 100));
        const viewLabel = state.bestViewKey.charAt(0).toUpperCase() + state.bestViewKey.slice(1);
        expWrap.innerHTML = `
          <div class="dissect-exposure-track" aria-label="Target exposure progress">
            <div class="dissect-exposure-fill" style="width:${pct}%"></div>
            <div class="dissect-exposure-target" title="60% target exposure threshold"></div>
          </div>
          <span class="dissect-exposure-label">Exposure: <strong>${pct}%</strong> / 60% (${viewLabel})</span>
        `;
        dom.hud.appendChild(expWrap);
      }

      if (state.probeText) {
        const probeLine = document.createElement('div');
        probeLine.className = 'dissect-probe-readout';
        probeLine.textContent = `Probe: ${state.probeText}`;
        dom.hud.appendChild(probeLine);
      }

      const toolsRow = document.createElement('div');
      toolsRow.className = 'dissect-tools-row';

      const makeToolBtn = (iconKey, label, keyText, titleText, active, disabled, onClick) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'dissect-tool-btn' + (active ? ' active' : '');
        btn.setAttribute('aria-pressed', String(Boolean(active)));
        if (titleText) btn.title = titleText;
        btn.disabled = Boolean(disabled);
        const iconHtml = TOOL_ICONS[iconKey] || '';
        const keyHtml = keyText ? `<span class="dissect-tool-key">${escapeHtml(keyText)}</span>` : '';
        btn.innerHTML = `${iconHtml}<span>${escapeHtml(label)}</span>${keyHtml}`;
        btn.addEventListener('click', onClick);
        return btn;
      };

      const canAct = state.playMode === 'sandbox' || state.missionStatus === 'playing';
      toolsRow.append(
        makeToolBtn('orbit', 'Orbit', '', 'Orbit / Inspect without cutting (Esc)', state.tool === 'none', !canAct, () => setTool('none')),
        makeToolBtn('scalpel', 'Scalpel', '1', 'Scalpel: tap structure to remove (1)', state.tool === 'scalpel', !canAct, () => setTool('scalpel')),
        makeToolBtn('peel', 'Peel', '2', 'Layer Peel: tap body to peel outer layer (2)', state.tool === 'peel', !canAct, () => setTool('peel')),
        makeToolBtn('probe', 'Probe', '3', 'Probe: tap structure to identify it (3)', state.tool === 'probe', !canAct, () => setTool('probe')),
        makeToolBtn(
          'restore',
          state.playMode === 'mission' ? `Undo −${RESTORE_PENALTY}` : 'Undo',
          '4',
          'Restore last removed structure (4)',
          false,
          !canAct || state.removedStack.length === 0,
          () => restoreStructure()
        )
      );

      if (state.playMode === 'mission') {
        toolsRow.appendChild(
          makeToolBtn(
            'hint',
            `Hint −${HINT_PENALTY}`,
            '',
            `X-ray target hint (−${HINT_PENALTY} pts)`,
            false,
            !canAct || !state.target,
            activateHintPulse
          )
        );
      }

      toolsRow.appendChild(
        makeToolBtn(
          'reset',
          'Reset',
          '',
          'Reset body / restart mission',
          false,
          false,
          () => {
            if (state.playMode === 'sandbox') beginSandbox();
            else if (state.target) beginMission(state.target);
            else resetAllBodyStructures();
          }
        )
      );

      dom.hud.appendChild(toolsRow);
    }

    function renderTray() {
      if (!state.active) {
        dom.tray.classList.add('hidden');
        return;
      }
      dom.tray.classList.remove('hidden');
      dom.tray.innerHTML = '';

      const header = document.createElement('div');
      header.className = 'dissect-tray-header';

      const title = document.createElement('span');
      title.textContent = `Tray (${state.removedStack.length})`;

      const headerBtns = document.createElement('div');
      headerBtns.style.display = 'flex';
      headerBtns.style.gap = '4px';

      const undoBtn = document.createElement('button');
      undoBtn.type = 'button';
      undoBtn.className = 'mini-btn';
      undoBtn.textContent = 'Restore Last';
      undoBtn.disabled = state.removedStack.length === 0 || (state.playMode === 'mission' && state.missionStatus !== 'playing');
      undoBtn.addEventListener('click', () => restoreStructure());

      const toggleBtn = document.createElement('button');
      toggleBtn.type = 'button';
      toggleBtn.className = 'mini-btn';
      toggleBtn.textContent = state.trayCollapsed ? 'Show' : 'Hide';
      toggleBtn.setAttribute('aria-expanded', String(!state.trayCollapsed));
      toggleBtn.addEventListener('click', () => {
        state.trayCollapsed = !state.trayCollapsed;
        renderTray();
      });

      headerBtns.append(undoBtn, toggleBtn);
      header.append(title, headerBtns);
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
          resBtn.disabled = state.playMode === 'mission' && state.missionStatus !== 'playing';
          resBtn.addEventListener('click', () => restoreStructure(s));

          item.append(nameSpan, resBtn);
          body.appendChild(item);
        }
      }

      dom.tray.appendChild(body);
    }

    function renderSidebarPane() {
      dom.pane.innerHTML = '';

      // 1. Career XP & Level Card
      const { level, inLevel, nextLevelXp } = getLevelInfo(state.xp);
      const careerCard = document.createElement('div');
      careerCard.className = 'quiz-card';
      careerCard.innerHTML = `
        <div class="dissect-career-top">
          <strong>Dissector Level ${level}</strong>
          <span style="color:var(--text-secondary)">${state.xp} XP</span>
        </div>
        <div class="dissect-xp-track" aria-label="Career XP progress">
          <div class="dissect-xp-fill" style="width:${Math.round((inLevel / nextLevelXp) * 100)}%"></div>
        </div>
      `;
      dom.pane.appendChild(careerCard);

      // 2. Mode & Mission Setup Card
      const setupCard = document.createElement('div');
      setupCard.className = 'quiz-card';
      const setupH3 = document.createElement('h3');
      setupH3.textContent = 'Dissection Mode';
      setupCard.appendChild(setupH3);

      const modeRow = document.createElement('div');
      modeRow.className = 'dissect-seg-row two-col';
      const btnMissionMode = document.createElement('button');
      btnMissionMode.type = 'button';
      btnMissionMode.className = 'vp-btn' + (state.playMode === 'mission' ? ' active' : '');
      btnMissionMode.setAttribute('aria-pressed', String(state.playMode === 'mission'));
      btnMissionMode.textContent = 'Missions';
      btnMissionMode.addEventListener('click', () => {
        if (state.playMode !== 'mission') {
          state.playMode = 'mission';
          savePrefs();
          if (state.depthComputed) startRandomCase();
          else {
            renderSidebarPane();
            renderHud();
          }
        }
      });

      const btnSandboxMode = document.createElement('button');
      btnSandboxMode.type = 'button';
      btnSandboxMode.className = 'vp-btn' + (state.playMode === 'sandbox' ? ' active' : '');
      btnSandboxMode.setAttribute('aria-pressed', String(state.playMode === 'sandbox'));
      btnSandboxMode.textContent = 'Sandbox';
      btnSandboxMode.addEventListener('click', () => {
        beginSandbox();
        if (api.closeSidebarIfNarrow) api.closeSidebarIfNarrow();
      });
      modeRow.append(btnMissionMode, btnSandboxMode);
      setupCard.appendChild(modeRow);

      if (state.depthComputing) {
        const prog = document.createElement('div');
        prog.className = 'dissect-progress-box';
        prog.innerHTML = `
          <span>Analyzing anatomical depth... <strong>${state.depthProgress}%</strong></span>
          <div class="dissect-xp-track"><div class="dissect-xp-fill" style="width:${state.depthProgress}%"></div></div>
        `;
        setupCard.appendChild(prog);
      } else if (state.playMode === 'mission') {
        const tierRow = document.createElement('div');
        tierRow.className = 'dissect-seg-row';
        for (const t of ['easy', 'medium', 'hard']) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'vp-btn' + (state.tier === t ? ' active' : '');
          btn.setAttribute('aria-pressed', String(state.tier === t));
          btn.textContent = t.charAt(0).toUpperCase() + t.slice(1);
          btn.addEventListener('click', () => {
            state.tier = t;
            savePrefs();
            renderSidebarPane();
          });
          tierRow.appendChild(btn);
        }
        setupCard.appendChild(tierRow);

        const scopeLabel = document.createElement('div');
        scopeLabel.style.fontSize = '11px';
        scopeLabel.style.color = 'var(--text-secondary)';
        scopeLabel.textContent = 'Target System Scope';
        setupCard.appendChild(scopeLabel);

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

        const pool = getMissionPool();
        const poolNote = document.createElement('div');
        poolNote.style.fontSize = '12px';
        poolNote.style.color = pool.length ? 'var(--text-secondary)' : '#fca5a5';
        poolNote.textContent = pool.length
          ? `Matching targets: ${pool.length}`
          : 'No targets match this tier + scope. Add systems or change tier.';
        setupCard.appendChild(poolNote);

        const actionRow = document.createElement('div');
        actionRow.className = 'dissect-btn-row';
        const btnRandom = document.createElement('button');
        btnRandom.type = 'button';
        btnRandom.className = 'primary-btn';
        btnRandom.disabled = !state.depthComputed || pool.length === 0;
        btnRandom.textContent = 'Random Case';
        btnRandom.addEventListener('click', startRandomCase);

        const btnDaily = document.createElement('button');
        btnDaily.type = 'button';
        btnDaily.className = 'modal-btn';
        btnDaily.style.padding = '7px 10px';
        btnDaily.disabled = !state.depthComputed;
        btnDaily.textContent = 'Daily Case';
        btnDaily.title = `Seeded case for ${getTodaySeedStr()}`;
        btnDaily.addEventListener('click', startDailyCase);

        actionRow.append(btnRandom, btnDaily);
        setupCard.appendChild(actionRow);
      } else {
        const sbNote = document.createElement('div');
        sbNote.style.fontSize = '12px';
        sbNote.style.color = 'var(--text-secondary)';
        sbNote.textContent = 'Free dissection with no score or penalties. Use Scalpel (1), Layer Peel (2), Probe (3), or Restore (4 / Ctrl+Z).';
        setupCard.appendChild(sbNote);
      }

      dom.pane.appendChild(setupCard);

      // 3. Top 5 Personal Bests
      const bestCard = document.createElement('div');
      bestCard.className = 'quiz-card';
      const bestH3 = document.createElement('h3');
      bestH3.textContent = 'Personal Bests (Top 5)';
      bestCard.appendChild(bestH3);

      const topBests = Object.values(state.bests)
        .sort((a, b) => b.score - a.score || a.timeSec - b.timeSec)
        .slice(0, 5);

      if (topBests.length === 0) {
        const empty = document.createElement('div');
        empty.style.fontSize = '12px';
        empty.style.color = 'var(--text-muted)';
        empty.textContent = 'Complete a mission to record your best scores.';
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
              <span class="dissect-list-sub">${escapeHtml(b.tier)} &middot; ${formatTime(b.timeSec)}</span>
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

      // 4. Studied in Dissect
      const studiedCard = document.createElement('div');
      studiedCard.className = 'quiz-card';
      const studiedH3 = document.createElement('h3');
      studiedH3.textContent = `Studied in Dissect (${state.studied.length})`;
      studiedCard.appendChild(studiedH3);

      if (state.studied.length === 0) {
        const empty = document.createElement('div');
        empty.style.fontSize = '12px';
        empty.style.color = 'var(--text-muted)';
        empty.textContent = 'Completed mission targets appear here for quick bookmarking.';
        studiedCard.appendChild(empty);
      } else {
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
          tSpan.title = api.getDisplayName(s);
          const subSpan = document.createElement('span');
          subSpan.className = 'dissect-list-sub';
          subSpan.textContent = api.systemConfig[s.sys] ? api.systemConfig[s.sys].label : s.sys;
          main.append(tSpan, subSpan);

          const bmBtn = document.createElement('button');
          bmBtn.type = 'button';
          bmBtn.className = 'mini-btn';
          const isBm = api.isBookmarked(s);
          bmBtn.textContent = isBm ? '★' : '☆';
          bmBtn.title = isBm ? 'Remove bookmark' : 'Bookmark structure';
          bmBtn.setAttribute('aria-pressed', String(isBm));
          bmBtn.addEventListener('click', () => {
            api.toggleBookmark(s);
            renderSidebarPane();
          });

          row.append(main, bmBtn);
          list.appendChild(row);
        }
        studiedCard.appendChild(list);
      }
      dom.pane.appendChild(studiedCard);
    }

    // =======================================================================
    // Mode Lifecycle & Input Wiring
    // =======================================================================
    const activePointers = new Map();
    let multiTouchGesture = false;

    function enterDissectMode() {
      state.active = true;
      state.savedExploreSnapshot = api.getSystemsSnapshot();
      api.addTickHook(onTick);

      if (!state.depthComputed && !state.depthComputing) {
        startDepthPrecompute();
      }

      if (!state.missionActive) {
        resetAllBodyStructures();
        if (state.playMode === 'sandbox') {
          beginSandbox();
        } else if (state.depthComputed) {
          startDailyOrRandomPrompt();
        }
      } else {
        api.setAllSystemsOpaque();
        applyDissectVisibilityState();
        if (state.playMode === 'mission' && state.missionStatus === 'playing') {
          startTimer();
        }
      }

      updateCanvasCursor();
      renderSidebarPane();
      renderHud();
      renderTray();
    }

    function leaveDissectMode() {
      state.active = false;
      activePointers.clear();
      multiTouchGesture = false;
      clearTimeout(state.exposureDebounceHandle);
      clearHintOverlay();
      stopTimer();
      api.removeTickHook(onTick);

      // Finalize/clean any in-flight removal animations before restoring Explore
      for (const s of Array.from(state.removingAnims.keys())) {
        finalizeRemoval(s);
      }
      for (const s of allStructures) {
        for (const m of s.meshes) {
          if (m.userData.dissectOrigPos) {
            m.position.copy(m.userData.dissectOrigPos);
          }
        }
      }

      state.probeHighlight.structure = null;
      dom.hud.classList.add('hidden');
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
      if (state.tool !== 'none') {
        setTool('none');
        api.showToast('Orbit mode — select a tool in the HUD to dissect.');
        return true;
      }
      return false;
    });

    // Canvas tap/click handling (distinguish single-finger tap from orbit drag & multi-touch pinch/pan)
    api.canvas.addEventListener('pointerdown', (e) => {
      if (!state.active) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      activePointers.set(e.pointerId, {
        startX: e.clientX,
        startY: e.clientY,
        maxDist: 0,
        pointerType: e.pointerType || 'mouse',
        downTime: performance.now(),
      });
      if (activePointers.size > 1) {
        multiTouchGesture = true;
      }
    });

    window.addEventListener('pointermove', (e) => {
      const info = activePointers.get(e.pointerId);
      if (!info) return;
      const d = Math.hypot(e.clientX - info.startX, e.clientY - info.startY);
      if (d > info.maxDist) info.maxDist = d;
    });

    window.addEventListener('pointercancel', (e) => {
      if (!activePointers.has(e.pointerId)) return;
      activePointers.delete(e.pointerId);
      if (activePointers.size === 0) {
        multiTouchGesture = false;
      }
    });

    window.addEventListener('pointerup', (e) => {
      const info = activePointers.get(e.pointerId);
      if (!info) return;
      activePointers.delete(e.pointerId);

      const wasMulti = multiTouchGesture;
      if (activePointers.size === 0) {
        multiTouchGesture = false;
      }

      if (!state.active || wasMulti || e.target !== api.canvas) return;
      const dist = Math.max(info.maxDist, Math.hypot(e.clientX - info.startX, e.clientY - info.startY));
      const threshold = info.pointerType === 'touch' ? 12 : 6;
      if (dist >= threshold) return;
      if (info.pointerType === 'touch' && performance.now() - info.downTime > 600) return;
      if (state.playMode === 'mission' && state.missionStatus !== 'playing') return;
      if (state.tool === 'none') return;

      const hit = pickFrontStructure(e.clientX, e.clientY);
      if (state.tool === 'scalpel') {
        handleScalpelClick(hit);
      } else if (state.tool === 'peel') {
        if (hit) handleLayerPeelClick();
      } else if (state.tool === 'probe') {
        handleProbeClick(hit);
      }
    });

    // Keyboard shortcuts for Dissect tools (1-4, Ctrl+Z)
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
      const canAct = state.playMode === 'sandbox' || state.missionStatus === 'playing';
      if (!canAct) return;

      if (e.key === '1') {
        setTool('scalpel');
      } else if (e.key === '2') {
        setTool('peel');
      } else if (e.key === '3') {
        setTool('probe');
      } else if (e.key === '4') {
        restoreStructure();
      }
    });
  });
})();
