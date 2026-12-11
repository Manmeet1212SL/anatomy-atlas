(() => {
  'use strict';

  // =========================================================================
  // 1. Constants & System Configuration
  // =========================================================================
  const STORAGE_PREFIX = 'anatomyAtlas.';
  const KEYS = {
    notes: STORAGE_PREFIX + 'notes',
    bookmarks: STORAGE_PREFIX + 'bookmarks',
    stats: STORAGE_PREFIX + 'stats',
    namesMode: STORAGE_PREFIX + 'namesMode',
  };

  const SYSTEM_CONFIG = {
    skeletal:      { label: 'Skeletal',      color: 0xe8dfc8, hex: '#e8dfc8', roughness: 0.52, metalness: 0.05, defaultVisible: true,  defaultOpacity: 1.0 },
    muscular:      { label: 'Muscular',      color: 0xa84440, hex: '#a84440', roughness: 0.66, metalness: 0.04, defaultVisible: true,  defaultOpacity: 1.0 },
    circulatory:   { label: 'Circulatory',   color: 0xc42b33, hex: '#c42b33', roughness: 0.44, metalness: 0.08, defaultVisible: false, defaultOpacity: 1.0 },
    nervous:       { label: 'Nervous',       color: 0xe0be48, hex: '#e0be48', roughness: 0.48, metalness: 0.05, defaultVisible: false, defaultOpacity: 1.0 },
    respiratory:   { label: 'Respiratory',   color: 0xd8858e, hex: '#d8858e', roughness: 0.56, metalness: 0.03, defaultVisible: false, defaultOpacity: 1.0 },
    digestive:     { label: 'Digestive',     color: 0xc9986b, hex: '#c9986b', roughness: 0.58, metalness: 0.03, defaultVisible: false, defaultOpacity: 1.0 },
    endocrine:     { label: 'Endocrine',     color: 0xb97cd6, hex: '#b97cd6', roughness: 0.52, metalness: 0.05, defaultVisible: false, defaultOpacity: 1.0 },
    renal:         { label: 'Renal',         color: 0x9e5848, hex: '#9e5848', roughness: 0.50, metalness: 0.05, defaultVisible: false, defaultOpacity: 1.0 },
    reproductive:  { label: 'Reproductive',  color: 0xb56584, hex: '#b56584', roughness: 0.55, metalness: 0.04, defaultVisible: false, defaultOpacity: 1.0 },
    integumentary: { label: 'Skin',          color: 0xd8b29c, hex: '#d8b29c', roughness: 0.72, metalness: 0.02, defaultVisible: false, defaultOpacity: 0.25 },
  };

  const SYSTEM_ORDER = Object.keys(SYSTEM_CONFIG);
  const ROW_HEIGHT = 44;

  // =========================================================================
  // 2. DOM References
  // =========================================================================
  const dom = {
    loadingOverlay: document.getElementById('loading-overlay'),
    loadingStatus: document.getElementById('loading-status'),
    appShell: document.getElementById('app-shell'),
    sidebar: document.getElementById('sidebar'),
    sidebarBackdrop: document.getElementById('sidebar-backdrop'),
    btnCollapseSidebar: document.getElementById('btn-collapse-sidebar'),
    btnOpenSidebar: document.getElementById('btn-open-sidebar'),
    btnOpenData: document.getElementById('btn-open-data'),
    btnOpenAbout: document.getElementById('btn-open-about'),
    modeTabs: Array.from(document.querySelectorAll('.mode-tab')),
    panels: {
      explore: document.getElementById('panel-explore'),
      find: document.getElementById('panel-find'),
      name: document.getElementById('panel-name'),
      dissect: document.getElementById('panel-dissect'),
    },
    searchInput: document.getElementById('search-input'),
    btnClearSearch: document.getElementById('btn-clear-search'),
    btnFilterBookmarked: document.getElementById('btn-filter-bookmarked'),
    btnToggleSystems: document.getElementById('btn-toggle-systems'),
    systemsActivePill: document.getElementById('systems-active-pill'),
    systemsBody: document.getElementById('systems-body'),
    btnShowAll: document.getElementById('btn-show-all'),
    btnHideAll: document.getElementById('btn-hide-all'),
    peelSlider: document.getElementById('peel-slider'),
    peelReadout: document.getElementById('peel-readout'),
    systemsList: document.getElementById('systems-list'),
    btnToggleOpacity: document.getElementById('btn-toggle-opacity'),
    treeCount: document.getElementById('tree-count'),
    btnExpandTree: document.getElementById('btn-expand-tree'),
    btnCollapseTree: document.getElementById('btn-collapse-tree'),
    treeViewport: document.getElementById('tree-viewport'),
    treeSpacer: document.getElementById('tree-spacer'),
    treeItems: document.getElementById('tree-items'),
    treeEmpty: document.getElementById('tree-empty'),
    findQuizPane: document.getElementById('find-quiz-pane'),
    nameQuizPane: document.getElementById('name-quiz-pane'),
    viewportWrap: document.getElementById('viewport-wrap'),
    canvasStage: document.getElementById('canvas-stage'),
    canvas: document.getElementById('viewport-canvas'),
    hoverTooltip: document.getElementById('hover-tooltip'),
    viewPresetBtns: Array.from(document.querySelectorAll('[data-view]')),
    btnAutoRotate: document.getElementById('btn-auto-rotate'),
    btnFocusMode: document.getElementById('btn-focus-mode'),
    namesModeBtns: Array.from(document.querySelectorAll('[data-names-mode]')),
    clipEnable: document.getElementById('clip-enable'),
    clipAxisBtns: Array.from(document.querySelectorAll('[data-clip-axis]')),
    clipSlider: document.getElementById('clip-slider'),
    btnClipFlip: document.getElementById('btn-clip-flip'),
    infoCard: document.getElementById('info-card'),
    infoSysBadge: document.getElementById('info-sys-badge'),
    infoSideBadge: document.getElementById('info-side-badge'),
    btnBookmark: document.getElementById('btn-bookmark'),
    btnCloseInfo: document.getElementById('btn-close-info'),
    infoName: document.getElementById('info-name'),
    infoLatinRow: document.getElementById('info-latin-row'),
    infoFma: document.getElementById('info-fma'),
    btnCopyFma: document.getElementById('btn-copy-fma'),
    infoStats: document.getElementById('info-stats'),
    btnFocusCam: document.getElementById('btn-focus-cam'),
    btnIsolate: document.getElementById('btn-isolate'),
    btnHideSel: document.getElementById('btn-hide-sel'),
    btnToggleNotes: document.getElementById('btn-toggle-notes'),
    infoNotesBody: document.getElementById('info-notes-body'),
    infoNotes: document.getElementById('info-notes'),
    notesSavedStatus: document.getElementById('notes-saved-status'),
    toast: document.getElementById('toast'),
    modalBackdrop: document.getElementById('modal-backdrop'),
    modalTitle: document.getElementById('modal-title'),
    btnCloseModal: document.getElementById('btn-close-modal'),
    modalBody: document.getElementById('modal-body'),
    importJsonInput: document.getElementById('import-json-input'),
  };

  // =========================================================================
  // 3. Persistence & State
  // =========================================================================
  function loadStorage(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function saveStorage(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Ignore storage quota or private-mode errors
    }
  }

  const storedNamesMode = loadStorage(KEYS.namesMode, 'en');
  const initialNamesMode = storedNamesMode === 'la' || storedNamesMode === 'both' ? storedNamesMode : 'en';

  const state = {
    mode: 'explore', // 'explore' | 'find' | 'name' | 'dissect'
    namesMode: initialNamesMode, // 'en' | 'la' | 'both'
    searchQuery: '',
    onlyBookmarked: false,
    focusMode: true,
    autoRotate: false,
    selected: null,
    isolated: null,
    soloSystem: null,
    expandedSystems: new Set(['skeletal']),
    systemState: {},
    notes: loadStorage(KEYS.notes, {}),
    bookmarks: new Set(loadStorage(KEYS.bookmarks, [])),
    stats: loadStorage(KEYS.stats, {}),
    clip: { enabled: false, axis: 'axial', percent: 50, flipped: false },
    flash: { structure: null, color: 0x22c55e, until: 0 },
    quiz: {
      find: {
        systems: new Set(['skeletal', 'muscular']),
        onlyBookmarked: false,
        onlyMissed: false,
        answerInLatin: false,
        active: false,
        answered: false,
        target: null,
        promptText: '',
        acceptEitherSide: false,
        lastKey: null,
        score: 0,
        total: 0,
        streak: 0,
        feedback: null,
      },
      name: {
        systems: new Set(['skeletal', 'muscular']),
        onlyBookmarked: false,
        onlyMissed: false,
        answerInLatin: false,
        active: false,
        answered: false,
        target: null,
        choices: [],
        chosenKey: null,
        lastKey: null,
        score: 0,
        total: 0,
        streak: 0,
        feedback: null,
      },
    },
  };

  for (const sys of SYSTEM_ORDER) {
    const cfg = SYSTEM_CONFIG[sys];
    state.systemState[sys] = {
      visible: cfg.defaultVisible,
      opacity: cfg.defaultOpacity,
    };
  }

  // Model & structure collections populated after GLB load
  const structures = [];
  const structureByKey = new Map();
  const baseRowsBySystem = new Map();
  let flatTreeRows = [];
  let lastRenderSlice = { start: -1, end: -1, len: -1 };

  // =========================================================================
  // 4. Utilities
  // =========================================================================
  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatSentenceCase(str) {
    const s = String(str || '');
    if (!s) return '';
    return s.charAt(0).toUpperCase() + s.slice(1);
  }

  function normalizeSearchText(str) {
    return String(str || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
  }

  function stripLatinSide(la) {
    if (!la) return '';
    return String(la)
      .replace(/\b(dexter|dextra|dextrum|sinister|sinistra|sinistrum)\b/gi, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
  }

  function getDisplayName(s, modeOverride) {
    if (!s) return '';
    const mode = modeOverride || state.namesMode;
    const en = formatSentenceCase(s.name);
    const la = s.la ? formatSentenceCase(s.la) : '';
    if (mode === 'la') return la || en;
    if (mode === 'both') return la ? `${en} (${la})` : en;
    return en;
  }

  function getRowDisplayBase(row, modeOverride) {
    const mode = modeOverride || state.namesMode;
    const en = formatSentenceCase(row.base);
    const la = row.baseLa ? formatSentenceCase(row.baseLa) : '';
    if (mode === 'la') return la || en;
    if (mode === 'both') return la ? `${en} (${la})` : en;
    return en;
  }

  let toastTimer = null;
  function showToast(msg) {
    dom.toast.textContent = msg;
    dom.toast.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      dom.toast.classList.add('hidden');
    }, 2400);
  }

  function getStats(key) {
    return state.stats[key] || { seen: 0, correct: 0 };
  }

  function isMissed(key) {
    const st = getStats(key);
    if (st.seen === 0) return false;
    const wrong = st.seen - st.correct;
    return wrong > st.correct;
  }

  function recordQuizAttempt(key, isRight) {
    const cur = state.stats[key] || { seen: 0, correct: 0 };
    cur.seen += 1;
    if (isRight) cur.correct += 1;
    state.stats[key] = cur;
    saveStorage(KEYS.stats, state.stats);
  }

  function downloadFile(filename, content, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // =========================================================================
  // 5. Three.js Viewport, Lighting, Camera & Clipping
  // =========================================================================
  const THREE = LIB.THREE;
  const isTouchDevice =
    (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches) ||
    'ontouchstart' in window ||
    (navigator.maxTouchPoints > 0);
  const renderer = new THREE.WebGLRenderer({
    canvas: dom.canvas,
    antialias: !isTouchDevice,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isTouchDevice ? 1.25 : 1.5));
  if ('SRGBColorSpace' in THREE) {
    renderer.outputColorSpace = THREE.SRGBColorSpace;
  }
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.localClippingEnabled = true;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x12151c);

  const camera = new THREE.PerspectiveCamera(40, 1, 0.01, 50);
  const controls = new LIB.OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.screenSpacePanning = true;
  controls.enableRotate = true;
  controls.enableZoom = true;
  controls.enablePan = true;
  if (THREE.TOUCH && controls.touches) {
    controls.touches = {
      ONE: THREE.TOUCH.ROTATE,
      TWO: THREE.TOUCH.DOLLY_PAN,
    };
  }
  controls.autoRotate = false;
  controls.autoRotateSpeed = 1.5;

  // Lighting: hemisphere + 2 directional lights
  const hemiLight = new THREE.HemisphereLight(0xf4f7fc, 0x262c3a, 1.15);
  scene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight(0xfff8f0, 1.35);
  keyLight.position.set(2.5, 4.0, 3.0);
  scene.add(keyLight);

  const fillLight = new THREE.DirectionalLight(0x9ec5ff, 0.75);
  fillLight.position.set(-3.0, 1.5, -2.5);
  scene.add(fillLight);

  const modelPivot = new THREE.Group();
  scene.add(modelPivot);

  const modelBox = new THREE.Box3();
  const modelSize = new THREE.Vector3(0.6, 1.7, 0.3);
  let defaultCamDist = 2.6;
  let anatomicalLeftSign = 1; // +1 if patient left is +X when facing +Z

  const clipPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 0);
  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();
  const _focusSize = new THREE.Vector3();
  const _focusDir = new THREE.Vector3();
  const _focusEndPos = new THREE.Vector3();

  // Incrementally maintained pickable structures & reusable raycast buffers
  const pickableStructs = new Set();
  let pickableStructList = [];
  let pickableMeshList = [];
  let pickablesDirty = true;
  const _rayCandidates = [];
  const _rayHits = [];

  function setStructureMeshesVisible(s, visible) {
    const vis = Boolean(visible);
    if (s._meshesVisible !== vis) {
      s._meshesVisible = vis;
      for (let i = 0; i < s.meshes.length; i++) {
        s.meshes[i].visible = vis;
      }
      if (vis) pickableStructs.add(s);
      else pickableStructs.delete(s);
      pickablesDirty = true;
    }
  }

  function rebuildPickablesIfNeeded() {
    if (!pickablesDirty) return;
    pickableStructList = Array.from(pickableStructs);
    pickableMeshList.length = 0;
    for (let i = 0; i < pickableStructList.length; i++) {
      const meshes = pickableStructList[i].meshes;
      for (let j = 0; j < meshes.length; j++) {
        if (meshes[j].visible) pickableMeshList.push(meshes[j]);
      }
    }
    pickablesDirty = false;
  }

  function syncPickablesFromScene() {
    pickableStructs.clear();
    for (let i = 0; i < structures.length; i++) {
      const s = structures[i];
      let anyVis = false;
      for (let j = 0; j < s.meshes.length; j++) {
        if (s.meshes[j].visible) {
          anyVis = true;
          break;
        }
      }
      s._meshesVisible = anyVis;
      if (anyVis) pickableStructs.add(s);
    }
    pickablesDirty = true;
    rebuildPickablesIfNeeded();
  }

  function getFilteredPickableMeshes(ray) {
    rebuildPickablesIfNeeded();
    _rayCandidates.length = 0;
    for (let i = 0; i < pickableStructList.length; i++) {
      const s = pickableStructList[i];
      if (!s.box.isEmpty() && !ray.intersectsBox(s.box)) continue;
      for (let j = 0; j < s.meshes.length; j++) {
        const m = s.meshes[j];
        if (m.visible) _rayCandidates.push(m);
      }
    }
    return _rayCandidates;
  }

  let renderDirty = true;
  let camTween = null;
  let modelReady = false;
  let rafId = 0;
  let controlsDragging = false;
  let flashTimer = null;

  function scheduleTick() {
    if (!modelReady || rafId) return;
    rafId = requestAnimationFrame(tick);
  }

  function markDirty() {
    renderDirty = true;
    scheduleTick();
  }

  controls.addEventListener('start', () => {
    controlsDragging = true;
    markDirty();
  });
  controls.addEventListener('end', () => {
    controlsDragging = false;
    markDirty();
  });
  controls.addEventListener('change', markDirty);

  function resizeViewport() {
    const rect = dom.canvasStage.getBoundingClientRect();
    const w = Math.max(1, Math.floor(rect.width));
    const h = Math.max(1, Math.floor(rect.height));
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
    if (modelReady) {
      renderer.render(scene, camera);
      renderDirty = false;
    } else {
      markDirty();
    }
  }

  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(resizeViewport).observe(dom.canvasStage);
  } else {
    window.addEventListener('resize', resizeViewport);
  }
  window.addEventListener('orientationchange', () => {
    setTimeout(resizeViewport, 120);
  });
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', resizeViewport);
  }

  function tweenCamera(targetPos, targetLookAt, durationMs = 420) {
    camTween = {
      startPos: camera.position.clone(),
      endPos: targetPos.clone(),
      startTarget: controls.target.clone(),
      endTarget: targetLookAt.clone(),
      startTime: performance.now(),
      duration: durationMs,
    };
    markDirty();
  }

  function setCameraPreset(view) {
    const d = defaultCamDist;
    const target = new THREE.Vector3(0, 0, 0);
    let pos;
    switch (view) {
      case 'front':
        pos = new THREE.Vector3(0, 0, d);
        break;
      case 'back':
        pos = new THREE.Vector3(0, 0, -d);
        break;
      case 'left':
        pos = new THREE.Vector3(anatomicalLeftSign * d, 0, 0);
        break;
      case 'right':
        pos = new THREE.Vector3(-anatomicalLeftSign * d, 0, 0);
        break;
      case 'top':
        pos = new THREE.Vector3(0, d, 0.02);
        break;
      case 'bottom':
        pos = new THREE.Vector3(0, -d, 0.02);
        break;
      case 'reset':
      default:
        pos = new THREE.Vector3(d * 0.16, d * 0.08, d);
        break;
    }
    tweenCamera(pos, target, 420);
  }

  function focusCameraOnStructure(structure) {
    if (!structure || structure.box.isEmpty()) return;
    structure.box.getSize(_focusSize);
    const maxDim = Math.max(_focusSize.x, _focusSize.y, _focusSize.z, 0.05);
    const fovRad = THREE.MathUtils.degToRad(camera.fov);
    const dist = Math.max(0.22, (maxDim / 2) / Math.tan(fovRad / 2) * 2.25);

    _focusDir.subVectors(camera.position, controls.target);
    if (_focusDir.lengthSq() < 1e-6) _focusDir.set(0.2, 0.1, 1);
    _focusDir.normalize();

    _focusEndPos.copy(structure.center).addScaledVector(_focusDir, dist);
    tweenCamera(_focusEndPos, structure.center, 450);
  }

  function updateClipPlane() {
    if (!state.clip.enabled) {
      renderer.clippingPlanes = [];
      markDirty();
      return;
    }

    const frac = state.clip.percent / 100;
    const flipped = state.clip.flipped;
    let minVal = -1;
    let maxVal = 1;

    if (state.clip.axis === 'axial') {
      const pad = modelSize.y * 0.03;
      minVal = modelBox.min.y - pad;
      maxVal = modelBox.max.y + pad;
      clipPlane.normal.set(0, flipped ? 1 : -1, 0);
    } else if (state.clip.axis === 'sagittal') {
      const pad = modelSize.x * 0.05;
      minVal = modelBox.min.x - pad;
      maxVal = modelBox.max.x + pad;
      clipPlane.normal.set(flipped ? 1 : -1, 0, 0);
    } else {
      const pad = modelSize.z * 0.05;
      minVal = modelBox.min.z - pad;
      maxVal = modelBox.max.z + pad;
      clipPlane.normal.set(0, 0, flipped ? 1 : -1);
    }

    const t = minVal + (maxVal - minVal) * frac;
    clipPlane.constant = flipped ? -t : t;
    renderer.clippingPlanes = [clipPlane];
    markDirty();
  }

  // On-demand render loop: runs only while camera, tween, controls damping, or active hooks need frames
  const tickHooks = new Set();

  function tick(now) {
    rafId = 0;
    let keepGoing = false;

    for (const hook of tickHooks) {
      if (hook(now) === true) keepGoing = true;
    }

    if (camTween) {
      const elapsed = now - camTween.startTime;
      const u = Math.min(1, elapsed / camTween.duration);
      const eased = 1 - Math.pow(1 - u, 3);
      camera.position.lerpVectors(camTween.startPos, camTween.endPos, eased);
      controls.target.lerpVectors(camTween.startTarget, camTween.endTarget, eased);
      if (u >= 1) camTween = null;
      else keepGoing = true;
      renderDirty = true;
    }

    const moved = controls.update();
    if (moved || controlsDragging || controls.autoRotate) {
      keepGoing = true;
    }

    if (moved || renderDirty || controls.autoRotate) {
      renderer.render(scene, camera);
      renderDirty = false;
    }

    if (keepGoing) {
      scheduleTick();
    }
  }

  // =========================================================================
  // 6. Materials, Visibility & Visual State
  // =========================================================================
  function getCirculatoryColor(name) {
    const lower = name.toLowerCase();
    if (/\b(vein|venous|vena|venae)\b/.test(lower)) return 0x3568a8;
    if (/\b(lymph|lymphatic|thoracic duct)\b/.test(lower)) return 0x6ba678;
    return SYSTEM_CONFIG.circulatory.color;
  }

  function createStructureMaterial(meta) {
    const cfg = SYSTEM_CONFIG[meta.sys] || SYSTEM_CONFIG.skeletal;
    const color = meta.sys === 'circulatory' ? getCirculatoryColor(meta.name) : cfg.color;
    const opacity = cfg.defaultOpacity >= 0.99 ? 1.0 : cfg.defaultOpacity;
    const isTransparent = opacity < 1.0;
    return new THREE.MeshStandardMaterial({
      color,
      roughness: cfg.roughness,
      metalness: cfg.metalness,
      transparent: isTransparent,
      opacity,
      depthWrite: !isTransparent,
    });
  }

  function applyVisualState() {
    if (state.mode === 'dissect') {
      markDirty();
      return;
    }
    const now = performance.now();
    const flashStruct = state.flash.structure && now < state.flash.until ? state.flash.structure : null;
    const quizHighlight = state.mode === 'name' && state.quiz.name.active ? state.quiz.name.target : null;
    const activeHighlight = quizHighlight || (state.mode === 'explore' ? state.selected : null);
    const dimOthers = Boolean(quizHighlight || (state.focusMode && activeHighlight && !state.isolated));

    for (let i = 0; i < structures.length; i++) {
      const s = structures[i];
      const sysCfg = state.systemState[s.sys] || { visible: true, opacity: 1 };
      let visible = false;
      let opacity = 0;

      if (state.isolated) {
        visible = s === state.isolated;
        opacity = visible ? 1.0 : 0;
      } else if (s === quizHighlight || s === flashStruct) {
        visible = true;
        opacity = 1.0;
      } else {
        visible = sysCfg.visible && s.visible;
        if (visible) {
          if (s === activeHighlight) {
            opacity = 1.0;
          } else if (dimOthers) {
            opacity = Math.min(sysCfg.opacity, 0.15);
          } else {
            opacity = sysCfg.opacity;
          }
        }
      }

      if (visible && opacity <= 0.01) {
        visible = false;
      }

      setStructureMeshesVisible(s, visible);
      if (!visible) continue;

      const finalOpacity = opacity >= 0.99 ? 1.0 : opacity;
      const mat = s.material;
      mat.opacity = finalOpacity;
      const isTransparent = finalOpacity < 1.0;
      if (mat.transparent !== isTransparent || mat.depthWrite !== !isTransparent) {
        mat.transparent = isTransparent;
        mat.depthWrite = !isTransparent;
        mat.needsUpdate = true;
      }

      if (s === flashStruct) {
        mat.emissive.setHex(state.flash.color);
        mat.emissiveIntensity = 0.85;
      } else if (s === activeHighlight) {
        mat.emissive.setHex(0x38bdf8);
        mat.emissiveIntensity = 0.55;
      } else if (mat.emissiveIntensity !== 0) {
        mat.emissive.setHex(0x000000);
        mat.emissiveIntensity = 0;
      }
    }

    markDirty();
  }

  function flashStructure(structure, isRight) {
    clearTimeout(flashTimer);
    state.flash = {
      structure,
      color: isRight ? 0x22c55e : 0xef4444,
      until: performance.now() + 1500,
    };
    applyVisualState();
    flashTimer = setTimeout(() => {
      if (state.flash.structure && performance.now() >= state.flash.until) {
        state.flash.structure = null;
        if (state.mode !== 'dissect') applyVisualState();
      }
    }, 1520);
  }

  // =========================================================================
  // 7. Model Loading & Orientation Normalization
  // =========================================================================
  function findAnchorCenter(regex) {
    for (const s of structures) {
      if (regex.test(s.name)) {
        const b = new THREE.Box3();
        for (const m of s.meshes) b.expandByObject(m);
        if (!b.isEmpty()) {
          const c = new THREE.Vector3();
          b.getCenter(c);
          return c;
        }
      }
    }
    return null;
  }

  function normalizeModelOrientation(root) {
    modelPivot.add(root);
    modelPivot.updateMatrixWorld(true);

    const rawBox = new THREE.Box3().setFromObject(modelPivot);
    const rawSize = new THREE.Vector3();
    rawBox.getSize(rawSize);

    // Ensure tallest axis is Y (up)
    if (rawSize.z > rawSize.y && rawSize.z > rawSize.x) {
      root.rotateOnWorldAxis(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
    } else if (rawSize.x > rawSize.y && rawSize.x > rawSize.z) {
      root.rotateOnWorldAxis(new THREE.Vector3(0, 0, 1), Math.PI / 2);
    }
    modelPivot.updateMatrixWorld(true);

    // Ensure head is at +Y
    const headPos = findAnchorCenter(/\b(skull|cranium|frontal bone|parietal bone|brain)\b/i);
    const footPos = findAnchorCenter(/\b(calcaneus|talus|tibia|femur)\b/i);
    if (headPos && footPos && headPos.y < footPos.y) {
      root.rotateOnWorldAxis(new THREE.Vector3(0, 0, 1), Math.PI);
      modelPivot.updateMatrixWorld(true);
    }

    // Ensure anterior (front) faces +Z
    const antPos = findAnchorCenter(/\b(sternum|patella|xiphoid)\b/i);
    const postPos = findAnchorCenter(/\b(sacrum|scapula|thoracic vertebra)\b/i);
    if (antPos && postPos && antPos.z < postPos.z) {
      root.rotateOnWorldAxis(new THREE.Vector3(0, 1, 0), Math.PI);
      modelPivot.updateMatrixWorld(true);
    }

    // Center modelPivot at world origin (0, 0, 0)
    const alignedBox = new THREE.Box3().setFromObject(modelPivot);
    const center = new THREE.Vector3();
    alignedBox.getCenter(center);
    modelPivot.position.sub(center);
    modelPivot.updateMatrixWorld(true);

    modelBox.setFromObject(modelPivot);
    modelBox.getSize(modelSize);

    // Check anatomical left X direction
    const leftPos = findAnchorCenter(/\bleft (femur|humerus|clavicle|lung)\b/i);
    const rightPos = findAnchorCenter(/\bright (femur|humerus|clavicle|lung)\b/i);
    if (leftPos && rightPos) {
      anatomicalLeftSign = leftPos.x >= rightPos.x ? 1 : -1;
    }

    // Compute final world bounding boxes per structure
    for (const s of structures) {
      s.box = new THREE.Box3();
      for (const m of s.meshes) {
        s.box.expandByObject(m);
      }
      s.bbox = s.box;
      s.center = new THREE.Vector3();
      if (!s.box.isEmpty()) {
        s.box.getCenter(s.center);
      }
    }

    // Auto-fit camera
    const fovRad = THREE.MathUtils.degToRad(camera.fov);
    const fitHeight = (modelSize.y / 2) / Math.tan(fovRad / 2);
    const fitWidth = (modelSize.x / 2) / (Math.tan(fovRad / 2) * Math.max(0.5, camera.aspect));
    defaultCamDist = Math.max(fitHeight, fitWidth, 0.5) * 1.18;

    camera.near = Math.max(0.005, defaultCamDist * 0.002);
    camera.far = defaultCamDist * 25;
    camera.updateProjectionMatrix();

    controls.minDistance = Math.max(0.05, modelSize.y * 0.04);
    controls.maxDistance = defaultCamDist * 4;
    controls.target.set(0, 0, 0);
    camera.position.set(defaultCamDist * 0.16, defaultCamDist * 0.08, defaultCamDist);
    controls.update();
  }

  function freezeSceneMatrices() {
    scene.updateMatrixWorld(true);
    scene.traverse((obj) => {
      if (obj !== camera) {
        obj.matrixAutoUpdate = false;
        obj.updateMatrix();
      }
    });
    scene.matrixWorldAutoUpdate = false;
  }

  function buildStructuresFromScene(gltfScene) {
    const metaById = new Map();
    for (const m of ANATOMY_META) {
      metaById.set(m.id, m);
    }

    gltfScene.traverse((obj) => {
      if (!obj.isMesh) return;
      const metaId = (obj.userData && obj.userData.name) || '';
      const meta = metaById.get(metaId) || metaById.get(obj.name);
      if (!meta) {
        obj.visible = false;
        return;
      }

      obj.frustumCulled = true;
      if (obj.geometry && !obj.geometry.attributes.normal) {
        obj.geometry.computeVertexNormals();
      }

      let s = structureByKey.get(meta.name);
      if (!s) {
        const sys = SYSTEM_CONFIG[meta.sys] ? meta.sys : 'skeletal';
        const la = meta.la ? String(meta.la).trim() : '';
        const laSrc = meta.laSrc ? String(meta.laSrc) : '';
        const box = new THREE.Box3();
        s = {
          key: meta.name,
          name: meta.name,
          base: meta.base || meta.name,
          sys,
          side: meta.side || '',
          la,
          laSrc,
          searchEn: normalizeSearchText(meta.name),
          searchLa: normalizeSearchText(la),
          fma: meta.fma || '',
          fmas: meta.fma ? [meta.fma] : [],
          ids: [meta.id],
          meta: [meta],
          meshes: [],
          material: createStructureMaterial({ ...meta, sys }),
          visible: true,
          box,
          bbox: box,
          center: new THREE.Vector3(),
        };
        structureByKey.set(meta.name, s);
        structures.push(s);
      } else {
        s.ids.push(meta.id);
        s.meta.push(meta);
        if (!s.la && meta.la) {
          s.la = String(meta.la).trim();
          s.laSrc = meta.laSrc ? String(meta.laSrc) : '';
          s.searchLa = normalizeSearchText(s.la);
        }
        if (meta.fma && !s.fmas.includes(meta.fma)) {
          s.fmas.push(meta.fma);
          if (!s.fma) s.fma = meta.fma;
        }
      }

      obj.material = s.material;
      obj.userData.structure = s;
      s.meshes.push(obj);
    });

    // Build grouped base rows per system
    for (const sys of SYSTEM_ORDER) {
      baseRowsBySystem.set(sys, []);
    }

    const rowMap = new Map();
    for (const s of structures) {
      const rowKey = s.sys + '|' + s.base.toLowerCase();
      let row = rowMap.get(rowKey);
      if (!row) {
        row = {
          rowKey,
          sys: s.sys,
          base: s.base,
          left: null,
          right: null,
          midline: [],
        };
        rowMap.set(rowKey, row);
        baseRowsBySystem.get(s.sys).push(row);
      }
      if (s.side === 'left' && !row.left) {
        row.left = s;
      } else if (s.side === 'right' && !row.right) {
        row.right = s;
      } else {
        row.midline.push(s);
      }
    }

    for (const rows of baseRowsBySystem.values()) {
      for (const row of rows) {
        const laRaw =
          (row.right && row.right.la) ||
          (row.left && row.left.la) ||
          (row.midline[0] && row.midline[0].la) ||
          '';
        row.baseLa = (row.left || row.right) && laRaw ? stripLatinSide(laRaw) || laRaw : laRaw;
        row.searchBase = normalizeSearchText(row.base);
        row.searchBaseLa = normalizeSearchText(row.baseLa);
      }
      rows.sort((a, b) => a.base.localeCompare(b.base));
    }
  }

  // =========================================================================
  // 8. Systems Panel & Layer Peel UI
  // =========================================================================
  const systemControls = new Map();

  function renderSystemsPanel() {
    dom.systemsList.innerHTML = '';
    for (const sys of SYSTEM_ORDER) {
      const cfg = SYSTEM_CONFIG[sys];
      const st = state.systemState[sys];
      const count = (baseRowsBySystem.get(sys) || []).length;

      const row = document.createElement('div');
      row.className = 'system-row';
      row.setAttribute('role', 'listitem');

      const top = document.createElement('div');
      top.className = 'system-chip-top';

      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.id = 'sys-cb-' + sys;
      cb.checked = st.visible;
      cb.setAttribute('aria-label', `Toggle ${cfg.label} system`);

      const dot = document.createElement('span');
      dot.className = 'sys-dot';
      dot.style.background = cfg.hex;

      const label = document.createElement('label');
      label.className = 'sys-name-label';
      label.htmlFor = cb.id;
      label.textContent = `${cfg.label} (${count})`;
      label.title = `${cfg.label} (${count} entries)`;

      const soloBtn = document.createElement('button');
      soloBtn.type = 'button';
      soloBtn.className = 'solo-btn';
      soloBtn.textContent = 'S';
      soloBtn.setAttribute('aria-pressed', 'false');
      soloBtn.setAttribute('aria-label', `Solo ${cfg.label}`);
      soloBtn.title = `Solo ${cfg.label}`;

      top.append(cb, dot, label, soloBtn);

      const opRow = document.createElement('div');
      opRow.className = 'system-chip-opacity';

      const slider = document.createElement('input');
      slider.type = 'range';
      slider.className = 'sys-opacity';
      slider.min = '0';
      slider.max = '100';
      slider.value = String(Math.round(st.opacity * 100));
      slider.setAttribute('aria-label', `${cfg.label} opacity`);

      const pct = document.createElement('span');
      pct.className = 'sys-op-pct';
      pct.textContent = `${Math.round(st.opacity * 100)}%`;

      opRow.append(slider, pct);

      cb.addEventListener('change', () => {
        state.isolated = null;
        state.soloSystem = null;
        st.visible = cb.checked;
        dom.peelReadout.textContent = 'Custom';
        syncSystemPanelUI();
        applyVisualState();
        renderTreeVisibleSlice(true);
        updateInfoCard();
      });

      slider.addEventListener('input', () => {
        state.isolated = null;
        st.opacity = Number(slider.value) / 100;
        pct.textContent = `${slider.value}%`;
        if (st.opacity > 0.01 && !st.visible) {
          st.visible = true;
          cb.checked = true;
          syncSystemPanelUI();
        }
        dom.peelReadout.textContent = 'Custom';
        applyVisualState();
      });

      soloBtn.addEventListener('click', () => {
        state.isolated = null;
        if (state.soloSystem === sys) {
          state.soloSystem = null;
          for (const k of SYSTEM_ORDER) {
            state.systemState[k].visible = SYSTEM_CONFIG[k].defaultVisible;
            state.systemState[k].opacity = SYSTEM_CONFIG[k].defaultOpacity;
          }
        } else {
          state.soloSystem = sys;
          for (const k of SYSTEM_ORDER) {
            state.systemState[k].visible = k === sys;
            if (k === sys && state.systemState[k].opacity < 0.15) {
              state.systemState[k].opacity = SYSTEM_CONFIG[k].defaultOpacity;
            }
          }
        }
        dom.peelReadout.textContent = 'Custom';
        syncSystemPanelUI();
        applyVisualState();
        renderTreeVisibleSlice(true);
        updateInfoCard();
      });

      row.append(top, opRow);
      dom.systemsList.appendChild(row);
      systemControls.set(sys, { row, cb, slider, pct, soloBtn });
    }
    syncSystemPanelUI();
  }

  function syncSystemPanelUI() {
    let activeCount = 0;
    for (const sys of SYSTEM_ORDER) {
      const ctrl = systemControls.get(sys);
      const st = state.systemState[sys];
      if (st.visible) activeCount += 1;
      if (!ctrl) continue;
      ctrl.row.classList.toggle('active-sys', st.visible);
      ctrl.cb.checked = st.visible;
      const pctVal = Math.round(st.opacity * 100);
      ctrl.slider.value = String(pctVal);
      ctrl.pct.textContent = `${pctVal}%`;
      const isSolo = state.soloSystem === sys;
      ctrl.soloBtn.classList.toggle('active', isSolo);
      ctrl.soloBtn.setAttribute('aria-pressed', String(isSolo));
    }
    if (dom.systemsActivePill) {
      dom.systemsActivePill.textContent = `${activeCount}/${SYSTEM_ORDER.length}`;
    }
  }

  function applyLayerPeel(depthValue) {
    state.isolated = null;
    state.soloSystem = null;

    // 0..35: Skin fades 0.75 -> 0
    // 35..75: Muscle fades 1.0 -> 0
    // 75..100: Bone fades 1.0 -> 0.15 (reveals deep systems if on)
    if (depthValue < 35) {
      const skinOp = 0.75 * (1 - depthValue / 35);
      state.systemState.integumentary.visible = skinOp > 0.02;
      state.systemState.integumentary.opacity = Math.max(0, skinOp);
      state.systemState.muscular.visible = true;
      state.systemState.muscular.opacity = 1.0;
      state.systemState.skeletal.visible = true;
      state.systemState.skeletal.opacity = 1.0;
      dom.peelReadout.textContent = 'Skin';
    } else if (depthValue < 75) {
      const musOp = 1.0 - (depthValue - 35) / 40;
      state.systemState.integumentary.visible = false;
      state.systemState.integumentary.opacity = 0.25;
      state.systemState.muscular.visible = musOp > 0.02;
      state.systemState.muscular.opacity = Math.max(0, musOp);
      state.systemState.skeletal.visible = true;
      state.systemState.skeletal.opacity = 1.0;
      dom.peelReadout.textContent = 'Muscle';
    } else {
      const skelOp = 1.0 - ((depthValue - 75) / 25) * 0.85;
      state.systemState.integumentary.visible = false;
      state.systemState.muscular.visible = false;
      state.systemState.muscular.opacity = 1.0;
      state.systemState.skeletal.visible = true;
      state.systemState.skeletal.opacity = Math.max(0.15, skelOp);
      dom.peelReadout.textContent = depthValue >= 90 ? 'Deep Core' : 'Bone';
    }

    syncSystemPanelUI();
    applyVisualState();
    renderTreeVisibleSlice(true);
  }

  // =========================================================================
  // 9. Virtualized Structure Tree
  // =========================================================================
  function getRowStructures(row) {
    const list = [];
    if (row.left) list.push(row.left);
    if (row.right) list.push(row.right);
    for (const m of row.midline) list.push(m);
    return list;
  }

  function rowMatchesFilter(row, queryNorm, onlyBookmarked) {
    const items = getRowStructures(row);
    if (onlyBookmarked && !items.some((s) => state.bookmarks.has(s.key))) {
      return false;
    }
    if (!queryNorm) return true;
    if (row.searchBase.includes(queryNorm)) return true;
    if (row.searchBaseLa && row.searchBaseLa.includes(queryNorm)) return true;
    return items.some(
      (s) => s.searchEn.includes(queryNorm) || (s.searchLa && s.searchLa.includes(queryNorm))
    );
  }

  function rebuildFlatTree() {
    const q = normalizeSearchText(state.searchQuery.trim());
    const filterActive = Boolean(q || state.onlyBookmarked);
    const nextRows = [];
    let matchCount = 0;

    for (const sys of SYSTEM_ORDER) {
      const allSysRows = baseRowsBySystem.get(sys) || [];
      const filtered = filterActive
        ? allSysRows.filter((r) => rowMatchesFilter(r, q, state.onlyBookmarked))
        : allSysRows;

      if (filtered.length === 0) continue;
      matchCount += filtered.length;

      const isExpanded = filterActive || state.expandedSystems.has(sys);
      nextRows.push({
        type: 'group',
        sys,
        label: SYSTEM_CONFIG[sys].label,
        count: filtered.length,
        expanded: isExpanded,
        filterActive,
      });

      if (isExpanded) {
        for (const r of filtered) {
          nextRows.push({ type: 'item', row: r });
        }
      }
    }

    flatTreeRows = nextRows;
    dom.treeCount.textContent = String(matchCount);
    dom.treeSpacer.style.height = `${flatTreeRows.length * ROW_HEIGHT}px`;
    dom.treeEmpty.classList.toggle('hidden', flatTreeRows.length > 0);
    lastRenderSlice = { start: -1, end: -1, len: -1 };
    renderTreeVisibleSlice(true);
  }

  function isRowVisibleIn3D(row) {
    const sysOn = state.systemState[row.sys]?.visible;
    if (!sysOn) return false;
    return getRowStructures(row).some((s) => s.visible);
  }

  function renderTreeVisibleSlice(force = false) {
    const scrollTop = dom.treeViewport.scrollTop;
    const viewHeight = dom.treeViewport.clientHeight || 400;
    const total = flatTreeRows.length;

    const start = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - 6);
    const end = Math.min(total, Math.ceil((scrollTop + viewHeight) / ROW_HEIGHT) + 6);

    if (!force && start === lastRenderSlice.start && end === lastRenderSlice.end && total === lastRenderSlice.len) {
      return;
    }
    lastRenderSlice = { start, end, len: total };

    dom.treeItems.style.transform = `translateY(${start * ROW_HEIGHT}px)`;
    const frag = document.createDocumentFragment();

    for (let i = start; i < end; i++) {
      const entry = flatTreeRows[i];
      if (entry.type === 'group') {
        const div = document.createElement('div');
        div.className = 'tree-row tree-row-group';

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'tree-group-btn';
        btn.setAttribute('aria-expanded', String(entry.expanded));

        const caret = document.createElement('span');
        caret.textContent = entry.expanded ? '▾' : '▸';
        caret.setAttribute('aria-hidden', 'true');

        const dot = document.createElement('span');
        dot.className = 'sys-dot';
        dot.style.background = SYSTEM_CONFIG[entry.sys].hex;

        const nameSpan = document.createElement('span');
        nameSpan.className = 'tree-group-name';
        nameSpan.textContent = entry.label;

        const countSpan = document.createElement('span');
        countSpan.className = 'count-pill';
        countSpan.textContent = String(entry.count);

        btn.append(caret, dot, nameSpan, countSpan);
        btn.addEventListener('click', () => {
          if (entry.filterActive) return;
          if (state.expandedSystems.has(entry.sys)) {
            state.expandedSystems.delete(entry.sys);
          } else {
            state.expandedSystems.add(entry.sys);
          }
          rebuildFlatTree();
        });

        div.appendChild(btn);
        frag.appendChild(div);
      } else {
        const row = entry.row;
        const items = getRowStructures(row);
        const primary = row.right || row.left || row.midline[0];
        const rowSelected = items.some((s) => s === state.selected);
        const anyBookmarked = items.some((s) => state.bookmarks.has(s.key));
        const rowVis = isRowVisibleIn3D(row);

        const div = document.createElement('div');
        div.className = 'tree-row tree-row-item' + (rowSelected ? ' selected' : '');

        const displayBase = getRowDisplayBase(row);
        const labelBtn = document.createElement('button');
        labelBtn.type = 'button';
        labelBtn.className = 'tree-item-label' + (rowVis ? '' : ' dimmed-row');
        labelBtn.textContent = displayBase;
        labelBtn.title = getRowDisplayBase(row, 'both');
        labelBtn.addEventListener('click', () => {
          if (primary) selectStructure(primary, { ensureVisible: true, focusCam: false });
        });

        div.appendChild(labelBtn);

        if (anyBookmarked) {
          const star = document.createElement('span');
          star.className = 'row-star';
          star.textContent = '★';
          star.title = 'Bookmarked';
          div.appendChild(star);
        }

        if (row.left || row.right) {
          const chips = document.createElement('div');
          chips.className = 'lr-chips';
          if (row.left) {
            const lBtn = document.createElement('button');
            lBtn.type = 'button';
            lBtn.className = 'lr-chip' + (state.selected === row.left ? ' selected' : '');
            lBtn.textContent = 'L';
            lBtn.title = getDisplayName(row.left);
            lBtn.addEventListener('click', (e) => {
              e.stopPropagation();
              selectStructure(row.left, { ensureVisible: true, focusCam: false });
            });
            chips.appendChild(lBtn);
          }
          if (row.right) {
            const rBtn = document.createElement('button');
            rBtn.type = 'button';
            rBtn.className = 'lr-chip' + (state.selected === row.right ? ' selected' : '');
            rBtn.textContent = 'R';
            rBtn.title = getDisplayName(row.right);
            rBtn.addEventListener('click', (e) => {
              e.stopPropagation();
              selectStructure(row.right, { ensureVisible: true, focusCam: false });
            });
            chips.appendChild(rBtn);
          }
          div.appendChild(chips);
        }

        const eyeBtn = document.createElement('button');
        eyeBtn.type = 'button';
        eyeBtn.className = 'eye-btn' + (rowVis ? '' : ' off');
        eyeBtn.textContent = rowVis ? '👁' : '✕';
        eyeBtn.title = rowVis ? 'Hide structure' : 'Show structure';
        eyeBtn.setAttribute('aria-label', `${rowVis ? 'Hide' : 'Show'} ${displayBase}`);
        eyeBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          state.isolated = null;
          const makeVisible = !rowVis;
          if (makeVisible && !state.systemState[row.sys].visible) {
            state.systemState[row.sys].visible = true;
            syncSystemPanelUI();
          }
          for (const s of items) {
            s.visible = makeVisible;
          }
          applyVisualState();
          renderTreeVisibleSlice(true);
          updateInfoCard();
        });

        div.appendChild(eyeBtn);
        frag.appendChild(div);
      }
    }

    dom.treeItems.innerHTML = '';
    dom.treeItems.appendChild(frag);
  }

  function scrollTreeToStructure(structure) {
    if (!structure) return;
    if (!state.expandedSystems.has(structure.sys)) {
      state.expandedSystems.add(structure.sys);
      rebuildFlatTree();
    }
    const idx = flatTreeRows.findIndex(
      (e) => e.type === 'item' && getRowStructures(e.row).includes(structure)
    );
    if (idx >= 0) {
      const targetTop = idx * ROW_HEIGHT - dom.treeViewport.clientHeight / 2 + ROW_HEIGHT / 2;
      dom.treeViewport.scrollTop = Math.max(0, targetTop);
      renderTreeVisibleSlice(true);
    }
  }

  // =========================================================================
  // 10. Selection & Info Card
  // =========================================================================
  function selectStructure(structure, opts = {}) {
    const { ensureVisible = false, focusCam = false, scrollTree = false } = opts;
    state.selected = structure || null;

    if (structure && ensureVisible) {
      state.isolated = null;
      if (!state.systemState[structure.sys].visible) {
        state.systemState[structure.sys].visible = true;
        syncSystemPanelUI();
      }
      structure.visible = true;
    }

    applyVisualState();
    updateInfoCard();
    renderTreeVisibleSlice(true);

    if (structure && scrollTree) {
      scrollTreeToStructure(structure);
    }
    if (structure && focusCam) {
      focusCameraOnStructure(structure);
    }
  }

  let lastInfoStructureKey = null;

  function setNotesExpanded(expanded) {
    dom.btnToggleNotes.setAttribute('aria-expanded', String(expanded));
    dom.infoNotesBody.classList.toggle('hidden', !expanded);
  }

  function updateInfoCard() {
    const s = state.selected;
    const wasHidden = dom.infoCard.classList.contains('hidden');
    if (!s || state.mode !== 'explore') {
      lastInfoStructureKey = null;
      dom.infoCard.classList.add('hidden');
      if (!wasHidden) requestAnimationFrame(resizeViewport);
      return;
    }

    dom.infoCard.classList.remove('hidden');
    if (wasHidden) requestAnimationFrame(resizeViewport);
    const cfg = SYSTEM_CONFIG[s.sys];
    dom.infoSysBadge.textContent = cfg.label;
    dom.infoSysBadge.style.borderColor = cfg.hex;

    if (s.side) {
      dom.infoSideBadge.textContent = s.side;
      dom.infoSideBadge.classList.remove('hidden');
    } else {
      dom.infoSideBadge.textContent = 'Midline';
      dom.infoSideBadge.classList.remove('hidden');
    }

    dom.infoName.textContent = getDisplayName(s);
    dom.infoLatinRow.innerHTML = '';
    if (state.namesMode === 'la' && s.la) {
      const lbl = document.createElement('span');
      lbl.textContent = 'English: ';
      const val = document.createElement('span');
      val.className = 'info-latin-text';
      val.style.fontStyle = 'normal';
      val.textContent = formatSentenceCase(s.name);
      dom.infoLatinRow.append(lbl, val);
    } else {
      const lbl = document.createElement('span');
      lbl.textContent = 'Latin: ';
      const val = document.createElement('span');
      if (s.la) {
        val.className = 'info-latin-text';
        val.textContent = formatSentenceCase(s.la);
      } else {
        val.className = 'info-latin-missing';
        val.textContent = '—';
      }
      dom.infoLatinRow.append(lbl, val);
    }
    if (s.la && s.laSrc === 'draft') {
      const badge = document.createElement('button');
      badge.type = 'button';
      badge.className = 'draft-badge';
      badge.textContent = 'draft';
      badge.title = 'AI-drafted, not yet verified against Terminologia Anatomica';
      badge.setAttribute('aria-label', 'Draft Latin name info');
      badge.addEventListener('click', () => {
        showToast('Latin name is AI-drafted, not yet verified against Terminologia Anatomica.');
      });
      dom.infoLatinRow.appendChild(badge);
    }
    dom.infoFma.textContent = s.fmas.length ? s.fmas.join(', ') : 'N/A';

    const st = getStats(s.key);
    dom.infoStats.textContent = st.seen > 0 ? `Quiz: ${st.correct}/${st.seen}` : '';

    const bookmarked = state.bookmarks.has(s.key);
    dom.btnBookmark.textContent = bookmarked ? '★' : '☆';
    dom.btnBookmark.setAttribute('aria-pressed', String(bookmarked));

    const isIso = state.isolated === s;
    dom.btnIsolate.setAttribute('aria-pressed', String(isIso));
    dom.btnIsolate.textContent = isIso ? 'Un-isolate' : 'Isolate';

    const isVis = state.systemState[s.sys].visible && s.visible;
    dom.btnHideSel.textContent = isVis ? 'Hide' : 'Show';

    const noteText = state.notes[s.key] || '';
    dom.infoNotes.value = noteText;
    dom.notesSavedStatus.textContent = '';

    if (s.key !== lastInfoStructureKey) {
      lastInfoStructureKey = s.key;
      setNotesExpanded(Boolean(noteText.trim()));
    }
  }

  // =========================================================================
  // 11. Viewport Picking & Hover Tooltip
  // =========================================================================
  function pickStructureAtClientPos(clientX, clientY, filterFn) {
    const rect = dom.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;

    pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    camera.updateMatrixWorld();
    raycaster.setFromCamera(pointerNdc, camera);

    const candidates = getFilteredPickableMeshes(raycaster.ray);
    _rayHits.length = 0;
    raycaster.intersectObjects(candidates, false, _rayHits);
    let ghostFallback = null;

    for (let i = 0; i < _rayHits.length; i++) {
      const hit = _rayHits[i];
      const obj = hit.object;
      if (!obj.visible) continue;
      if (state.clip.enabled && clipPlane.distanceToPoint(hit.point) < 0) continue;

      const s = obj.userData && obj.userData.structure;
      if (!s) continue;
      if (filterFn) {
        if (filterFn(s, hit)) return s;
        continue;
      }
      if (s.material.opacity <= 0.02) continue;

      // Let clicks pass through ghosted skin (<0.35 opacity) to hit underlying structures first
      if (s.sys === 'integumentary' && s.material.opacity < 0.35 && state.soloSystem !== 'integumentary') {
        if (!ghostFallback) ghostFallback = s;
        continue;
      }
      return s;
    }

    return ghostFallback;
  }

  const activePointers = new Map();
  let multiTouchGesture = false;
  let longPressTimer = null;
  let longPressAutoHideTimer = null;
  let longPressShown = false;
  let hoverRafPending = false;
  let lastPointerEvent = null;

  function canShowStructureTooltip() {
    if (state.mode === 'dissect') return false;
    if (state.mode === 'name' && state.quiz.name.active && !state.quiz.name.answered) return false;
    return true;
  }

  function hideTooltip() {
    clearTimeout(longPressAutoHideTimer);
    dom.hoverTooltip.classList.add('hidden');
  }

  function showTooltipForStructure(hit, clientX, clientY, isTouch) {
    const wrapRect = dom.canvasStage.getBoundingClientRect();
    const maxW = Math.max(8, wrapRect.width - 190);
    const x = Math.min(maxW, Math.max(8, clientX - wrapRect.left + (isTouch ? -70 : 14)));
    const yOffset = isTouch ? -62 : 14;
    const y = Math.min(Math.max(8, wrapRect.height - 56), Math.max(8, clientY - wrapRect.top + yOffset));
    dom.hoverTooltip.innerHTML = `${escapeHtml(getDisplayName(hit))}<span class="hover-tooltip-sys">${escapeHtml(SYSTEM_CONFIG[hit.sys].label)}</span>`;
    dom.hoverTooltip.style.left = `${x}px`;
    dom.hoverTooltip.style.top = `${y}px`;
    dom.hoverTooltip.classList.remove('hidden');
  }

  dom.canvas.addEventListener('contextmenu', (e) => {
    e.preventDefault();
  });

  dom.canvas.addEventListener('pointerdown', (e) => {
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
    hideTooltip();

    if (activePointers.size > 1) {
      multiTouchGesture = true;
      return;
    }

    longPressShown = false;
    if (e.pointerType !== 'mouse' && canShowStructureTooltip()) {
      const pid = e.pointerId;
      longPressTimer = setTimeout(() => {
        const info = activePointers.get(pid);
        if (!info || activePointers.size !== 1 || multiTouchGesture || info.maxDist >= 12) return;
        if (!canShowStructureTooltip()) return;
        const hit = pickStructureAtClientPos(info.lastX, info.lastY);
        if (!hit) return;
        longPressShown = true;
        showTooltipForStructure(hit, info.lastX, info.lastY, true);
        clearTimeout(longPressAutoHideTimer);
        longPressAutoHideTimer = setTimeout(() => {
          dom.hoverTooltip.classList.add('hidden');
        }, 2800);
      }, 420);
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

    if (wasMulti) return;
    if (longPressShown) {
      longPressShown = false;
      return;
    }
    if (e.target !== dom.canvas) return;

    const dist = Math.max(info.maxDist, Math.hypot(e.clientX - info.startX, e.clientY - info.startY));
    const threshold = info.pointerType === 'touch' ? 12 : 6;
    if (dist >= threshold) return;
    if (info.pointerType === 'touch' && performance.now() - info.downTime > 600) return;

    const hit = pickStructureAtClientPos(e.clientX, e.clientY);
    if (state.mode === 'find' && state.quiz.find.active && !state.quiz.find.answered) {
      if (hit) handleFindAnswer(hit);
      return;
    }

    if (state.mode === 'explore') {
      selectStructure(hit, { ensureVisible: false, focusCam: false, scrollTree: Boolean(hit) });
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

  window.addEventListener('pointermove', (e) => {
    const tracked = activePointers.get(e.pointerId);
    if (!tracked) return;
    tracked.lastX = e.clientX;
    tracked.lastY = e.clientY;
    const d = Math.hypot(e.clientX - tracked.startX, e.clientY - tracked.startY);
    if (d > tracked.maxDist) tracked.maxDist = d;
    if (tracked.maxDist >= (tracked.pointerType === 'touch' ? 12 : 6)) {
      clearTimeout(longPressTimer);
    }
  });

  dom.canvas.addEventListener('pointerleave', (e) => {
    if (e.pointerType === 'mouse') {
      hideTooltip();
    }
  });

  dom.canvas.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch' || e.buttons !== 0 || activePointers.size > 0) {
      if (e.buttons !== 0) hideTooltip();
      return;
    }
    lastPointerEvent = e;
    if (hoverRafPending) return;
    hoverRafPending = true;
    requestAnimationFrame(() => {
      hoverRafPending = false;
      if (!lastPointerEvent) return;
      const ev = lastPointerEvent;
      if (!canShowStructureTooltip()) {
        hideTooltip();
        return;
      }
      const hit = pickStructureAtClientPos(ev.clientX, ev.clientY);
      if (!hit) {
        hideTooltip();
        return;
      }

      showTooltipForStructure(hit, ev.clientX, ev.clientY, false);
    });
  });

  // =========================================================================
  // 12. Study Modes (Find It & Name It) with Leitner Weighting
  // =========================================================================
  function getQuizPool(quizCfg) {
    return structures.filter((s) => {
      if (!quizCfg.systems.has(s.sys)) return false;
      if (quizCfg.onlyBookmarked && !state.bookmarks.has(s.key)) return false;
      if (quizCfg.onlyMissed && !isMissed(s.key)) return false;
      if (quizCfg.answerInLatin && !s.la) return false;
      return true;
    });
  }

  function pickLeitnerTarget(pool, lastKey) {
    const candidates = pool.length > 1 ? pool.filter((s) => s.key !== lastKey) : pool;
    let totalWeight = 0;
    const weights = candidates.map((s) => {
      const st = getStats(s.key);
      let w;
      if (st.seen === 0) {
        w = 3;
      } else {
        const wrong = st.seen - st.correct;
        if (wrong > st.correct) {
          w = 5 + Math.min(6, wrong - st.correct);
        } else if (wrong === st.correct) {
          w = 3;
        } else {
          w = Math.max(0.5, 2.5 - (st.correct - wrong) * 0.5);
        }
      }
      totalWeight += w;
      return w;
    });

    let r = Math.random() * totalWeight;
    for (let i = 0; i < candidates.length; i++) {
      r -= weights[i];
      if (r <= 0) return candidates[i];
    }
    return candidates[candidates.length - 1];
  }

  function ensureQuizVisibility(target) {
    state.isolated = null;
    if (!state.systemState[target.sys].visible) {
      state.systemState[target.sys].visible = true;
    }
    if (state.systemState[target.sys].opacity < 0.4) {
      state.systemState[target.sys].opacity = 1.0;
    }
    target.visible = true;
    // Keep skin off unless skin itself is the target
    if (target.sys !== 'integumentary' && state.systemState.integumentary.visible && state.systemState.integumentary.opacity > 0.35) {
      state.systemState.integumentary.opacity = 0.25;
    }
    syncSystemPanelUI();
  }

  function getFindPromptText(q) {
    if (!q.target) return '';
    const useLatin = q.answerInLatin;
    const t = q.target;
    if (q.acceptEitherSide) {
      if (useLatin) return formatSentenceCase(stripLatinSide(t.la) || t.la);
      const enBase = formatSentenceCase(t.base);
      const laBase = t.la ? formatSentenceCase(stripLatinSide(t.la) || t.la) : '';
      if (state.namesMode === 'la') return laBase || enBase;
      if (state.namesMode === 'both') return laBase ? `${enBase} (${laBase})` : enBase;
      return enBase;
    }
    if (useLatin) return formatSentenceCase(t.la);
    return getDisplayName(t);
  }

  function startFindQuestion() {
    const q = state.quiz.find;
    const pool = getQuizPool(q);
    if (pool.length === 0) {
      q.active = false;
      q.target = null;
      q.feedback = { type: 'wrong', text: 'No structures match the selected scope.' };
      renderFindQuizPane();
      return;
    }

    const target = pickLeitnerTarget(pool, q.lastKey);
    q.lastKey = target.key;
    q.target = target;
    q.active = true;
    q.answered = false;
    q.feedback = null;

    // Allow side-omitted prompt when both left & right exist in pool (~35% chance)
    const pairedOther = (target.side === 'left' || target.side === 'right')
      ? pool.find((s) => s.sys === target.sys && s.base.toLowerCase() === target.base.toLowerCase() && s.side !== target.side)
      : null;

    const canOmitSideInLatin = !q.answerInLatin || (pairedOther && stripLatinSide(target.la).toLowerCase() === stripLatinSide(pairedOther.la).toLowerCase());
    if (pairedOther && canOmitSideInLatin && Math.random() < 0.35) {
      q.acceptEitherSide = true;
    } else {
      q.acceptEitherSide = false;
    }
    q.promptText = getFindPromptText(q);

    ensureQuizVisibility(target);
    applyVisualState();
    renderFindQuizPane();
  }

  function handleFindAnswer(clicked) {
    const q = state.quiz.find;
    if (!q.active || q.answered || !q.target) return;

    const exact = clicked === q.target;
    const sideMatch =
      q.acceptEitherSide &&
      clicked.sys === q.target.sys &&
      clicked.base.toLowerCase() === q.target.base.toLowerCase();
    const isRight = exact || sideMatch;

    q.answered = true;
    q.total += 1;
    const clickedLabel = q.answerInLatin && clicked.la ? formatSentenceCase(clicked.la) : getDisplayName(clicked);
    const targetLabel = q.answerInLatin && q.target.la ? formatSentenceCase(q.target.la) : getDisplayName(q.target);
    if (isRight) {
      q.score += 1;
      q.streak += 1;
      q.feedback = { type: 'right', text: `Correct! (${clickedLabel})` };
    } else {
      q.streak = 0;
      q.feedback = {
        type: 'wrong',
        text: `Missed — you clicked "${clickedLabel}". Highlighting "${targetLabel}".`,
      };
      focusCameraOnStructure(q.target);
    }

    recordQuizAttempt(q.target.key, isRight);
    flashStructure(q.target, isRight);
    renderFindQuizPane();
  }

  function startNameQuestion() {
    const q = state.quiz.name;
    const pool = getQuizPool(q);
    if (pool.length === 0) {
      q.active = false;
      q.target = null;
      q.choices = [];
      q.feedback = { type: 'wrong', text: 'No structures match the selected scope.' };
      applyVisualState();
      renderNameQuizPane();
      return;
    }

    const target = pickLeitnerTarget(pool, q.lastKey);
    q.lastKey = target.key;
    q.target = target;
    q.active = true;
    q.answered = false;
    q.chosenKey = null;
    q.feedback = null;

    // 3 distractors from same system (fallback to any other structure if system has <4)
    const needLatin = q.answerInLatin;
    const usedLabels = new Set([(needLatin ? target.la : getDisplayName(target)).toLowerCase()]);
    const isEligibleDistractor = (s) => {
      if (s.key === target.key) return false;
      if (needLatin && !s.la) return false;
      const lbl = (needLatin ? s.la : getDisplayName(s)).toLowerCase();
      return !usedLabels.has(lbl);
    };

    const sameSys = structures.filter((s) => s.sys === target.sys && isEligibleDistractor(s));
    const otherSys = structures.filter((s) => s.sys !== target.sys && isEligibleDistractor(s));
    const distractors = [];
    const pickRandom = (arr) => arr.splice(Math.floor(Math.random() * arr.length), 1)[0];

    const sysPool = sameSys.slice();
    while (distractors.length < 3 && sysPool.length > 0) {
      const cand = pickRandom(sysPool);
      const lbl = (needLatin ? cand.la : getDisplayName(cand)).toLowerCase();
      if (!usedLabels.has(lbl)) {
        usedLabels.add(lbl);
        distractors.push(cand);
      }
    }
    const fallbackPool = otherSys.slice();
    while (distractors.length < 3 && fallbackPool.length > 0) {
      const cand = pickRandom(fallbackPool);
      const lbl = (needLatin ? cand.la : getDisplayName(cand)).toLowerCase();
      if (!usedLabels.has(lbl)) {
        usedLabels.add(lbl);
        distractors.push(cand);
      }
    }

    const choices = [target, ...distractors];
    for (let i = choices.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [choices[i], choices[j]] = [choices[j], choices[i]];
    }
    q.choices = choices;

    ensureQuizVisibility(target);
    applyVisualState();
    focusCameraOnStructure(target);
    renderNameQuizPane();
  }

  function handleNameChoice(chosenKey) {
    const q = state.quiz.name;
    if (!q.active || q.answered || !q.target) return;

    const isRight = chosenKey === q.target.key;
    q.answered = true;
    q.chosenKey = chosenKey;
    q.total += 1;

    const targetLabel = q.answerInLatin && q.target.la ? formatSentenceCase(q.target.la) : getDisplayName(q.target);
    if (isRight) {
      q.score += 1;
      q.streak += 1;
      q.feedback = { type: 'right', text: `Correct! ${targetLabel}` };
    } else {
      q.streak = 0;
      q.feedback = { type: 'wrong', text: `Incorrect — it is "${targetLabel}".` };
    }

    recordQuizAttempt(q.target.key, isRight);
    flashStructure(q.target, isRight);
    renderNameQuizPane();
  }

  function buildScopeCard(quizKey, rerenderFn) {
    const q = state.quiz[quizKey];
    const card = document.createElement('div');
    card.className = 'quiz-card';

    const title = document.createElement('h3');
    title.textContent = 'Quiz Scope';
    card.appendChild(title);

    const chips = document.createElement('div');
    chips.className = 'scope-chips';
    for (const sys of SYSTEM_ORDER) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'scope-chip';
      const active = q.systems.has(sys);
      btn.setAttribute('aria-pressed', String(active));
      btn.textContent = SYSTEM_CONFIG[sys].label;
      btn.addEventListener('click', () => {
        if (q.systems.has(sys)) {
          if (q.systems.size > 1) q.systems.delete(sys);
        } else {
          q.systems.add(sys);
        }
        rerenderFn();
      });
      chips.appendChild(btn);
    }
    card.appendChild(chips);

    const filters = document.createElement('div');
    filters.className = 'scope-filters';

    const bmLabel = document.createElement('label');
    const bmCb = document.createElement('input');
    bmCb.type = 'checkbox';
    bmCb.checked = q.onlyBookmarked;
    bmCb.addEventListener('change', () => {
      q.onlyBookmarked = bmCb.checked;
      rerenderFn();
    });
    bmLabel.append(bmCb, document.createTextNode('Only bookmarked'));

    const missLabel = document.createElement('label');
    const missCb = document.createElement('input');
    missCb.type = 'checkbox';
    missCb.checked = q.onlyMissed;
    missCb.addEventListener('change', () => {
      q.onlyMissed = missCb.checked;
      rerenderFn();
    });
    missLabel.append(missCb, document.createTextNode('Only missed'));

    const latLabel = document.createElement('label');
    const latCb = document.createElement('input');
    latCb.type = 'checkbox';
    latCb.checked = q.answerInLatin;
    latCb.addEventListener('change', () => {
      q.answerInLatin = latCb.checked;
      q.active = false;
      q.target = null;
      q.feedback = null;
      applyVisualState();
      rerenderFn();
    });
    latLabel.append(latCb, document.createTextNode('Answer in Latin'));

    filters.append(bmLabel, missLabel, latLabel);
    card.appendChild(filters);

    const poolCount = getQuizPool(q).length;
    const countInfo = document.createElement('div');
    countInfo.className = 'quiz-scoreboard';
    countInfo.innerHTML = `<span>Matching pool: <strong>${poolCount}</strong></span><span>Score: <strong>${q.score}/${q.total}</strong> &middot; Streak: <strong>${q.streak}</strong></span>`;
    card.appendChild(countInfo);

    return { card, poolCount };
  }

  function renderFindQuizPane() {
    const q = state.quiz.find;
    dom.findQuizPane.innerHTML = '';

    const { card: scopeCard, poolCount } = buildScopeCard('find', renderFindQuizPane);
    dom.findQuizPane.appendChild(scopeCard);

    const playCard = document.createElement('div');
    playCard.className = 'quiz-card';

    const h3 = document.createElement('h3');
    h3.textContent = 'Find It in 3D';
    playCard.appendChild(h3);

    if (q.active && q.target) {
      const prompt = document.createElement('div');
      prompt.className = 'quiz-prompt-name';
      prompt.textContent = getFindPromptText(q);
      playCard.appendChild(prompt);

      const hint = document.createElement('div');
      hint.style.color = 'var(--text-secondary)';
      hint.style.fontSize = '12px';
      hint.textContent = `System: ${SYSTEM_CONFIG[q.target.sys].label}` + (q.acceptEitherSide ? ' (either side accepted)' : '');
      playCard.appendChild(hint);
    } else {
      const desc = document.createElement('div');
      desc.style.color = 'var(--text-secondary)';
      desc.textContent = 'Click Start, then click the prompted anatomical structure in the 3D viewport.';
      playCard.appendChild(desc);
    }

    if (q.feedback) {
      const fb = document.createElement('div');
      fb.className = `quiz-feedback ${q.feedback.type}`;
      fb.textContent = q.feedback.text;
      playCard.appendChild(fb);
    }

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'primary-btn';
    btn.disabled = poolCount === 0;
    btn.textContent = !q.active ? 'Start Find It' : q.answered ? 'Next Structure' : 'Skip / Next';
    btn.addEventListener('click', startFindQuestion);
    playCard.appendChild(btn);

    dom.findQuizPane.appendChild(playCard);
  }

  function renderNameQuizPane() {
    const q = state.quiz.name;
    dom.nameQuizPane.innerHTML = '';

    const { card: scopeCard, poolCount } = buildScopeCard('name', renderNameQuizPane);
    dom.nameQuizPane.appendChild(scopeCard);

    const playCard = document.createElement('div');
    playCard.className = 'quiz-card';

    const h3 = document.createElement('h3');
    h3.textContent = 'Name the Highlighted Structure';
    playCard.appendChild(h3);

    if (q.active && q.target) {
      const list = document.createElement('div');
      list.className = 'choice-list';
      for (const ch of q.choices) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'choice-btn';
        btn.textContent = q.answerInLatin && ch.la ? formatSentenceCase(ch.la) : getDisplayName(ch);
        btn.disabled = q.answered;
        if (q.answered) {
          if (ch.key === q.target.key) btn.classList.add('correct');
          else if (ch.key === q.chosenKey) btn.classList.add('incorrect');
        }
        btn.addEventListener('click', () => handleNameChoice(ch.key));
        list.appendChild(btn);
      }
      playCard.appendChild(list);
    } else {
      const desc = document.createElement('div');
      desc.style.color = 'var(--text-secondary)';
      desc.textContent = 'Click Start to highlight a structure and choose its matching FMA name.';
      playCard.appendChild(desc);
    }

    if (q.feedback) {
      const fb = document.createElement('div');
      fb.className = `quiz-feedback ${q.feedback.type}`;
      fb.textContent = q.feedback.text;
      playCard.appendChild(fb);
    }

    const nextBtn = document.createElement('button');
    nextBtn.type = 'button';
    nextBtn.className = 'primary-btn';
    nextBtn.disabled = poolCount === 0;
    nextBtn.textContent = !q.active ? 'Start Name It' : q.answered ? 'Next Structure' : 'Skip / Next';
    nextBtn.addEventListener('click', startNameQuestion);
    playCard.appendChild(nextBtn);

    dom.nameQuizPane.appendChild(playCard);
  }

  // =========================================================================
  // 13. Modals: Export / Import JSON, Anki CSV, About
  // =========================================================================
  let modalOnClose = null;

  function openModal(title, buildFn, onClose) {
    modalOnClose = typeof onClose === 'function' ? onClose : null;
    dom.modalTitle.textContent = title;
    dom.modalBody.innerHTML = '';
    buildFn(dom.modalBody);
    dom.modalBackdrop.classList.remove('hidden');
  }

  function closeModal() {
    if (dom.modalBackdrop.classList.contains('hidden')) return;
    dom.modalBackdrop.classList.add('hidden');
    const cb = modalOnClose;
    modalOnClose = null;
    if (cb) cb();
  }

  function csvCell(value) {
    const str = String(value ?? '').replace(/\r?\n/g, ' ');
    if (/[";]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  }

  function exportAnkiCsv(onlyBookmarked) {
    const list = onlyBookmarked
      ? structures.filter((s) => state.bookmarks.has(s.key))
      : structures;

    if (list.length === 0) {
      showToast('No structures to export.');
      return;
    }

    const lines = ['name;latin;system;fma_id;notes'];
    for (const s of list) {
      const note = state.notes[s.key] || '';
      const fma = s.fmas.join(', ');
      lines.push([csvCell(s.name), csvCell(s.la || ''), csvCell(s.sys), csvCell(fma), csvCell(note)].join(';'));
    }

    const suffix = onlyBookmarked ? 'bookmarked' : 'all';
    downloadFile(`anatomy_atlas_anki_${suffix}.csv`, lines.join('\n'), 'text/csv;charset=utf-8');
    showToast(`Exported ${list.length} rows to Anki CSV.`);
  }

  function openDataModal() {
    openModal('Data, Export & Import', (body) => {
      const summary = document.createElement('div');
      const noteCount = Object.values(state.notes).filter((v) => v && v.trim()).length;
      const statCount = Object.keys(state.stats).length;
      summary.textContent = `Saved locally: ${state.bookmarks.size} bookmarks, ${noteCount} notes, ${statCount} quiz records.`;
      body.appendChild(summary);

      const grid = document.createElement('div');
      grid.className = 'modal-btn-grid';

      const btnExpJson = document.createElement('button');
      btnExpJson.type = 'button';
      btnExpJson.className = 'modal-btn';
      btnExpJson.textContent = 'Export JSON Backup';
      btnExpJson.addEventListener('click', () => {
        const payload = {
          version: 1,
          exportedAt: new Date().toISOString(),
          notes: state.notes,
          bookmarks: Array.from(state.bookmarks),
          stats: state.stats,
        };
        downloadFile('anatomy_atlas_backup.json', JSON.stringify(payload, null, 2), 'application/json');
        showToast('Exported JSON backup.');
      });

      const btnImpJson = document.createElement('button');
      btnImpJson.type = 'button';
      btnImpJson.className = 'modal-btn';
      btnImpJson.textContent = 'Import JSON Backup';
      btnImpJson.addEventListener('click', () => {
        dom.importJsonInput.value = '';
        dom.importJsonInput.click();
      });

      const btnAnkiBm = document.createElement('button');
      btnAnkiBm.type = 'button';
      btnAnkiBm.className = 'modal-btn';
      btnAnkiBm.textContent = 'Export Anki CSV (Bookmarked)';
      btnAnkiBm.addEventListener('click', () => exportAnkiCsv(true));

      const btnAnkiAll = document.createElement('button');
      btnAnkiAll.type = 'button';
      btnAnkiAll.className = 'modal-btn';
      btnAnkiAll.textContent = 'Export Anki CSV (All)';
      btnAnkiAll.addEventListener('click', () => exportAnkiCsv(false));

      grid.append(btnExpJson, btnImpJson, btnAnkiBm, btnAnkiAll);
      body.appendChild(grid);

      const hint = document.createElement('p');
      hint.style.margin = '0';
      hint.style.color = 'var(--text-secondary)';
      hint.style.fontSize = '12px';
      hint.textContent = 'Anki CSV uses semicolon delimiters with columns: name; latin; system; fma_id; notes.';
      body.appendChild(hint);

      const clearBtn = document.createElement('button');
      clearBtn.type = 'button';
      clearBtn.className = 'modal-btn danger';
      clearBtn.textContent = 'Clear Quiz Stats';
      clearBtn.addEventListener('click', () => {
        state.stats = {};
        saveStorage(KEYS.stats, state.stats);
        updateInfoCard();
        renderFindQuizPane();
        renderNameQuizPane();
        showToast('Quiz stats cleared.');
        closeModal();
      });
      body.appendChild(clearBtn);
    });
  }

  function openAboutModal() {
    openModal('About & Shortcuts', (body) => {
      const p1 = document.createElement('p');
      p1.style.margin = '0';
      p1.textContent = 'Offline 3D Human Anatomy Study Atlas using English FMA terminology.';
      body.appendChild(p1);

      const p2 = document.createElement('p');
      p2.style.margin = '0';
      p2.style.color = 'var(--text-secondary)';
      p2.textContent = 'Model data: BodyParts3D, © The Database Center for Life Science, licensed CC BY 4.0 (dbcls.rois.ac.jp).';
      body.appendChild(p2);

      const touchP = document.createElement('p');
      touchP.style.margin = '0';
      touchP.style.color = 'var(--text-secondary)';
      touchP.style.fontSize = '12px';
      touchP.textContent = 'Touch: 1-finger drag to orbit, 2-finger pinch/drag to zoom & pan, tap to select or dissect, long-press to preview structure name.';
      body.appendChild(touchP);

      const table = document.createElement('table');
      table.className = 'shortcut-table';
      table.innerHTML = `
        <thead><tr><th>Key</th><th>Action</th></tr></thead>
        <tbody>
          <tr><td><span class="kbd">/</span></td><td>Focus structure search</td></tr>
          <tr><td><span class="kbd">Esc</span></td><td>Clear selection / close dialog</td></tr>
          <tr><td><span class="kbd">H</span></td><td>Hide / show selected structure</td></tr>
          <tr><td><span class="kbd">I</span></td><td>Isolate / un-isolate selected structure</td></tr>
          <tr><td><span class="kbd">R</span></td><td>Reset camera view</td></tr>
        </tbody>
      `;
      body.appendChild(table);
    });
  }

  // =========================================================================
  // 14. Event Wiring & AtlasAPI
  // =========================================================================
  const readyCallbacks = [];
  const modeChangeCallbacks = [];
  const namesModeCallbacks = [];
  const escapeCallbacks = [];

  function syncNamesModeUI() {
    for (const btn of dom.namesModeBtns) {
      const active = btn.dataset.namesMode === state.namesMode;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    }
  }

  function setNamesMode(nextNamesMode) {
    if (nextNamesMode !== 'en' && nextNamesMode !== 'la' && nextNamesMode !== 'both') return;
    state.namesMode = nextNamesMode;
    saveStorage(KEYS.namesMode, nextNamesMode);
    syncNamesModeUI();
    updateInfoCard();
    renderTreeVisibleSlice(true);
    if (state.mode === 'find') renderFindQuizPane();
    else if (state.mode === 'name') renderNameQuizPane();
    for (const cb of namesModeCallbacks) cb(nextNamesMode);
  }

  function setMode(nextMode) {
    const prevMode = state.mode;
    if (prevMode === nextMode) return;
    state.mode = nextMode;
    state.flash.structure = null;
    for (const tab of dom.modeTabs) {
      const active = tab.dataset.mode === nextMode;
      tab.classList.toggle('active', active);
      tab.setAttribute('aria-selected', String(active));
    }
    for (const [k, panel] of Object.entries(dom.panels)) {
      panel.classList.toggle('hidden', k !== nextMode);
      panel.classList.toggle('active', k === nextMode);
    }

    for (const cb of modeChangeCallbacks) cb(nextMode, prevMode);

    if (nextMode === 'find') {
      renderFindQuizPane();
    } else if (nextMode === 'name') {
      renderNameQuizPane();
    }
    applyVisualState();
    updateInfoCard();
  }

  function isNarrowScreen() {
    return window.innerWidth < 900;
  }

  function setSidebarCollapsed(collapsed) {
    dom.appShell.classList.toggle('sidebar-collapsed', collapsed);
    dom.btnOpenSidebar.classList.toggle('hidden', !collapsed);
    dom.btnCollapseSidebar.setAttribute('aria-expanded', String(!collapsed));
    dom.btnOpenSidebar.setAttribute('aria-expanded', String(!collapsed));
    if (dom.sidebarBackdrop) {
      dom.sidebarBackdrop.classList.toggle('hidden', collapsed || !isNarrowScreen());
    }
    if ('inert' in dom.sidebar) {
      dom.sidebar.inert = collapsed;
    }
    requestAnimationFrame(resizeViewport);
    setTimeout(resizeViewport, 230);
  }

  function bindUIEvents() {
    dom.btnCollapseSidebar.addEventListener('click', () => {
      const isCollapsed = dom.appShell.classList.contains('sidebar-collapsed');
      setSidebarCollapsed(!isCollapsed);
    });

    dom.btnOpenSidebar.addEventListener('click', () => {
      setSidebarCollapsed(false);
    });

    if (dom.sidebarBackdrop) {
      dom.sidebarBackdrop.addEventListener('click', () => {
        setSidebarCollapsed(true);
      });
    }

    dom.sidebar.addEventListener('transitionend', (e) => {
      if (e.target === dom.sidebar && (e.propertyName === 'margin-left' || e.propertyName === 'transform')) {
        resizeViewport();
      }
    });

    if (typeof window.matchMedia === 'function') {
      const narrowMq = window.matchMedia('(max-width: 899px)');
      const handleNarrowChange = (ev) => {
        if (ev.matches) {
          setSidebarCollapsed(true);
        } else {
          if (dom.sidebarBackdrop) dom.sidebarBackdrop.classList.add('hidden');
          resizeViewport();
        }
      };
      if (narrowMq.addEventListener) {
        narrowMq.addEventListener('change', handleNarrowChange);
      } else if (narrowMq.addListener) {
        narrowMq.addListener(handleNarrowChange);
      }
    }

    dom.modeTabs.forEach((tab) => {
      tab.addEventListener('click', () => setMode(tab.dataset.mode));
    });

    dom.searchInput.addEventListener('input', () => {
      state.searchQuery = dom.searchInput.value;
      dom.btnClearSearch.classList.toggle('hidden', !state.searchQuery);
      rebuildFlatTree();
    });

    dom.btnClearSearch.addEventListener('click', () => {
      state.searchQuery = '';
      dom.searchInput.value = '';
      dom.btnClearSearch.classList.add('hidden');
      rebuildFlatTree();
      dom.searchInput.focus();
    });

    dom.btnFilterBookmarked.addEventListener('click', () => {
      state.onlyBookmarked = !state.onlyBookmarked;
      dom.btnFilterBookmarked.setAttribute('aria-pressed', String(state.onlyBookmarked));
      rebuildFlatTree();
    });

    dom.btnToggleSystems.addEventListener('click', () => {
      const expanded = dom.btnToggleSystems.getAttribute('aria-expanded') === 'true';
      dom.btnToggleSystems.setAttribute('aria-expanded', String(!expanded));
      dom.systemsBody.classList.toggle('hidden', expanded);
    });

    dom.btnToggleOpacity.addEventListener('click', () => {
      const expanded = dom.btnToggleOpacity.getAttribute('aria-expanded') === 'true';
      dom.btnToggleOpacity.setAttribute('aria-expanded', String(!expanded));
      dom.systemsList.classList.toggle('show-opacity', !expanded);
    });

    dom.btnShowAll.addEventListener('click', () => {
      state.isolated = null;
      state.soloSystem = null;
      for (const sys of SYSTEM_ORDER) {
        state.systemState[sys].visible = true;
      }
      dom.peelReadout.textContent = 'All';
      syncSystemPanelUI();
      applyVisualState();
      renderTreeVisibleSlice(true);
      updateInfoCard();
    });

    dom.btnHideAll.addEventListener('click', () => {
      state.isolated = null;
      state.soloSystem = null;
      for (const sys of SYSTEM_ORDER) {
        state.systemState[sys].visible = false;
      }
      dom.peelReadout.textContent = 'None';
      syncSystemPanelUI();
      applyVisualState();
      renderTreeVisibleSlice(true);
      updateInfoCard();
    });

    dom.peelSlider.addEventListener('input', () => {
      applyLayerPeel(Number(dom.peelSlider.value));
    });

    dom.btnExpandTree.addEventListener('click', () => {
      for (const sys of SYSTEM_ORDER) state.expandedSystems.add(sys);
      rebuildFlatTree();
    });

    dom.btnCollapseTree.addEventListener('click', () => {
      state.expandedSystems.clear();
      rebuildFlatTree();
    });

    dom.treeViewport.addEventListener('scroll', () => renderTreeVisibleSlice(false));

    // View presets & toggles
    dom.viewPresetBtns.forEach((btn) => {
      btn.addEventListener('click', () => setCameraPreset(btn.dataset.view));
    });

    dom.btnAutoRotate.addEventListener('click', () => {
      state.autoRotate = !state.autoRotate;
      controls.autoRotate = state.autoRotate;
      dom.btnAutoRotate.classList.toggle('active', state.autoRotate);
      dom.btnAutoRotate.setAttribute('aria-pressed', String(state.autoRotate));
      markDirty();
    });

    dom.btnFocusMode.addEventListener('click', () => {
      state.focusMode = !state.focusMode;
      dom.btnFocusMode.classList.toggle('active', state.focusMode);
      dom.btnFocusMode.setAttribute('aria-pressed', String(state.focusMode));
      applyVisualState();
    });

    dom.namesModeBtns.forEach((btn) => {
      btn.addEventListener('click', () => setNamesMode(btn.dataset.namesMode));
    });
    syncNamesModeUI();

    // Cross-section controls
    dom.clipEnable.addEventListener('change', () => {
      state.clip.enabled = dom.clipEnable.checked;
      updateClipPlane();
    });

    dom.clipAxisBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        state.clip.axis = btn.dataset.clipAxis;
        for (const b of dom.clipAxisBtns) {
          const active = b === btn;
          b.classList.toggle('active', active);
          b.setAttribute('aria-pressed', String(active));
        }
        if (!state.clip.enabled) {
          state.clip.enabled = true;
          dom.clipEnable.checked = true;
        }
        updateClipPlane();
      });
    });

    dom.clipSlider.addEventListener('input', () => {
      state.clip.percent = Number(dom.clipSlider.value);
      if (!state.clip.enabled) {
        state.clip.enabled = true;
        dom.clipEnable.checked = true;
      }
      updateClipPlane();
    });

    dom.btnClipFlip.addEventListener('click', () => {
      state.clip.flipped = !state.clip.flipped;
      dom.btnClipFlip.classList.toggle('active', state.clip.flipped);
      dom.btnClipFlip.setAttribute('aria-pressed', String(state.clip.flipped));
      if (!state.clip.enabled) {
        state.clip.enabled = true;
        dom.clipEnable.checked = true;
      }
      updateClipPlane();
    });

    // Info card actions
    dom.btnCloseInfo.addEventListener('click', () => {
      state.isolated = null;
      selectStructure(null);
    });

    dom.btnBookmark.addEventListener('click', () => {
      const s = state.selected;
      if (!s) return;
      if (state.bookmarks.has(s.key)) {
        state.bookmarks.delete(s.key);
      } else {
        state.bookmarks.add(s.key);
      }
      saveStorage(KEYS.bookmarks, Array.from(state.bookmarks));
      updateInfoCard();
      if (state.onlyBookmarked) rebuildFlatTree();
      else renderTreeVisibleSlice(true);
    });

    dom.btnCopyFma.addEventListener('click', () => {
      const text = dom.infoFma.textContent;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(() => showToast('Copied FMA ID: ' + text)).catch(() => {});
      }
    });

    dom.btnFocusCam.addEventListener('click', () => {
      if (state.selected) focusCameraOnStructure(state.selected);
    });

    dom.btnIsolate.addEventListener('click', () => {
      if (!state.selected) return;
      state.isolated = state.isolated === state.selected ? null : state.selected;
      applyVisualState();
      updateInfoCard();
    });

    dom.btnHideSel.addEventListener('click', () => {
      const s = state.selected;
      if (!s) return;
      if (state.isolated === s) state.isolated = null;
      const currentlyVisible = state.systemState[s.sys].visible && s.visible;
      if (!currentlyVisible && !state.systemState[s.sys].visible) {
        state.systemState[s.sys].visible = true;
        syncSystemPanelUI();
      }
      s.visible = !currentlyVisible;
      applyVisualState();
      updateInfoCard();
      renderTreeVisibleSlice(true);
    });

    dom.btnToggleNotes.addEventListener('click', () => {
      const expanded = dom.btnToggleNotes.getAttribute('aria-expanded') === 'true';
      const next = !expanded;
      setNotesExpanded(next);
      if (next) dom.infoNotes.focus();
      requestAnimationFrame(resizeViewport);
    });

    let noteSaveTimer = null;
    dom.infoNotes.addEventListener('input', () => {
      const s = state.selected;
      if (!s) return;
      const val = dom.infoNotes.value;
      if (val.trim()) {
        state.notes[s.key] = val;
      } else {
        delete state.notes[s.key];
      }
      dom.notesSavedStatus.textContent = 'Saving...';
      clearTimeout(noteSaveTimer);
      noteSaveTimer = setTimeout(() => {
        saveStorage(KEYS.notes, state.notes);
        dom.notesSavedStatus.textContent = 'Saved';
      }, 220);
    });

    // Modals & Import
    dom.btnOpenData.addEventListener('click', openDataModal);
    dom.btnOpenAbout.addEventListener('click', openAboutModal);
    dom.btnCloseModal.addEventListener('click', closeModal);
    dom.modalBackdrop.addEventListener('click', (e) => {
      if (e.target === dom.modalBackdrop) closeModal();
    });

    dom.importJsonInput.addEventListener('change', () => {
      const file = dom.importJsonInput.files && dom.importJsonInput.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(String(reader.result));
          if (parsed.notes && typeof parsed.notes === 'object') {
            state.notes = { ...state.notes, ...parsed.notes };
            saveStorage(KEYS.notes, state.notes);
          }
          if (Array.isArray(parsed.bookmarks)) {
            for (const b of parsed.bookmarks) state.bookmarks.add(String(b));
            saveStorage(KEYS.bookmarks, Array.from(state.bookmarks));
          }
          if (parsed.stats && typeof parsed.stats === 'object') {
            state.stats = { ...state.stats, ...parsed.stats };
            saveStorage(KEYS.stats, state.stats);
          }
          updateInfoCard();
          rebuildFlatTree();
          renderFindQuizPane();
          renderNameQuizPane();
          closeModal();
          showToast('Imported study data.');
        } catch {
          showToast('Invalid JSON backup file.');
        }
      };
      reader.readAsText(file);
    });

    // Keyboard shortcuts
    window.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      if (e.key === 'Escape') {
        if (!dom.modalBackdrop.classList.contains('hidden')) {
          closeModal();
          return;
        }
        if (state.mode === 'dissect') {
          for (const cb of escapeCallbacks) {
            if (cb() === true) return;
          }
          return;
        }
        if (document.activeElement === dom.searchInput) {
          dom.searchInput.blur();
          return;
        }
        if (isNarrowScreen() && !dom.appShell.classList.contains('sidebar-collapsed')) {
          setSidebarCollapsed(true);
          return;
        }
        state.isolated = null;
        selectStructure(null);
        return;
      }

      const targetTag = e.target && e.target.tagName;
      if (targetTag === 'INPUT' || targetTag === 'TEXTAREA' || targetTag === 'SELECT' || (e.target && e.target.isContentEditable)) {
        return;
      }

      if (e.key === '/') {
        e.preventDefault();
        if (state.mode !== 'explore') setMode('explore');
        if (dom.appShell.classList.contains('sidebar-collapsed')) {
          setSidebarCollapsed(false);
        }
        dom.searchInput.focus();
        dom.searchInput.select();
      } else if (e.key === 'r' || e.key === 'R') {
        setCameraPreset('reset');
      } else if (state.mode === 'explore' && (e.key === 'h' || e.key === 'H')) {
        if (state.selected) dom.btnHideSel.click();
      } else if (state.mode === 'explore' && (e.key === 'i' || e.key === 'I')) {
        if (state.selected) dom.btnIsolate.click();
      }
    });
  }

  /**
   * Public AtlasAPI exposed for extension modules (such as dissect.js).
   * - isReady: boolean, true once GLB model & structures are initialized.
   * - onReady(cb): invokes cb(AtlasAPI) immediately if ready, else after model load.
   * - THREE, scene, camera, renderer, controls, canvas, modelPivot, modelRoot, modelBox, modelSize,
   *   defaultCamDist, anatomicalLeftSign
   * - structures: Map<string, Structure> keyed by structure name.
   * - systemOrder, systemConfig
   * - render(): requests redraw on next frame.
   * - selectStructure(s, opts), setStructureState(s, {visible, opacity, highlight, highlightColor, emissiveIntensity})
   * - flyTo(s), tweenCamera(targetPos, targetLookAt, durationMs), setCameraPreset(view), showToast(msg)
   * - getPickables(): returns incrementally cached visible pickable THREE.Mesh array.
   * - syncPickables(): refreshes pickable cache after bulk mesh visibility changes.
   * - pickStructureAt(clientX, clientY, filterFn): bbox-prefiltered raycast against visible structures.
   * - isClippingEnabled(), getClipPlane()
   * - storage: { load(key, fallback), save(key, value), prefix }
   * - getDisplayName(s, modeOverride), getNamesMode(), onNamesModeChange(cb)
   * - getMode(), setMode(mode), onModeChange(cb), onEscape(cb)
   * - getSystemsSnapshot(), restoreSystemsSnapshot(snap), setAllSystemsOpaque()
   * - isBookmarked(s), toggleBookmark(s)
   * - openModal(title, buildFn, onClose), closeModal(), isModalOpen()
   * - addTickHook(fn), removeTickHook(fn)
   */
  const AtlasAPI = {
    isReady: false,
    onReady(cb) {
      if (typeof cb !== 'function') return;
      if (AtlasAPI.isReady) cb(AtlasAPI);
      else readyCallbacks.push(cb);
    },
    THREE,
    scene,
    camera,
    renderer,
    controls,
    canvas: dom.canvas,
    modelPivot,
    get modelRoot() {
      return modelPivot.children[0] || null;
    },
    modelBox,
    modelSize,
    get defaultCamDist() {
      return defaultCamDist;
    },
    get anatomicalLeftSign() {
      return anatomicalLeftSign;
    },
    structures: structureByKey,
    systemOrder: SYSTEM_ORDER,
    systemConfig: SYSTEM_CONFIG,
    render() {
      markDirty();
    },
    selectStructure(s, opts) {
      selectStructure(s, opts);
    },
    setStructureState(s, opts = {}) {
      if (!s) return;
      if (typeof opts.visible === 'boolean') {
        s.visible = opts.visible;
        setStructureMeshesVisible(s, opts.visible);
      }
      const mat = s.material;
      if (typeof opts.opacity === 'number') {
        const clampedOp = opts.opacity >= 0.99 ? 1.0 : Math.max(0, opts.opacity);
        mat.opacity = clampedOp;
        const isTransparent = clampedOp < 1.0;
        if (mat.transparent !== isTransparent || mat.depthWrite !== !isTransparent) {
          mat.transparent = isTransparent;
          mat.depthWrite = !isTransparent;
          mat.needsUpdate = true;
        }
      }
      if (opts.highlight) {
        mat.emissive.setHex(opts.highlightColor != null ? opts.highlightColor : 0x38bdf8);
        mat.emissiveIntensity = opts.emissiveIntensity != null ? opts.emissiveIntensity : 0.65;
      } else if (opts.highlight === false) {
        mat.emissive.setHex(0x000000);
        mat.emissiveIntensity = 0;
      }
      markDirty();
    },
    flyTo(s) {
      focusCameraOnStructure(s);
    },
    tweenCamera(targetPos, targetLookAt, durationMs = 420) {
      tweenCamera(targetPos, targetLookAt, durationMs);
    },
    setCameraPreset(view) {
      setCameraPreset(view);
    },
    showToast(msg) {
      showToast(msg);
    },
    storage: {
      prefix: STORAGE_PREFIX,
      load: loadStorage,
      save: saveStorage,
    },
    getPickables() {
      rebuildPickablesIfNeeded();
      return pickableMeshList;
    },
    syncPickables() {
      syncPickablesFromScene();
    },
    pickStructureAt(clientX, clientY, filterFn) {
      return pickStructureAtClientPos(clientX, clientY, filterFn);
    },
    isClippingEnabled() {
      return state.clip.enabled;
    },
    getClipPlane() {
      return clipPlane;
    },
    getDisplayName(s, modeOverride) {
      return getDisplayName(s, modeOverride);
    },
    getNamesMode() {
      return state.namesMode;
    },
    onNamesModeChange(cb) {
      if (typeof cb === 'function') namesModeCallbacks.push(cb);
    },
    getMode() {
      return state.mode;
    },
    setMode(mode) {
      setMode(mode);
    },
    onModeChange(cb) {
      if (typeof cb === 'function') modeChangeCallbacks.push(cb);
    },
    onEscape(cb) {
      if (typeof cb === 'function') escapeCallbacks.push(cb);
    },
    getSystemsSnapshot() {
      const systems = {};
      for (const sys of SYSTEM_ORDER) {
        systems[sys] = { ...state.systemState[sys] };
      }
      const structVis = new Map();
      for (const s of structures) {
        structVis.set(s.key, s.visible);
      }
      return {
        systems,
        structVis,
        isolated: state.isolated,
        soloSystem: state.soloSystem,
      };
    },
    restoreSystemsSnapshot(snap) {
      if (!snap) return;
      for (const sys of SYSTEM_ORDER) {
        if (snap.systems[sys]) {
          state.systemState[sys].visible = snap.systems[sys].visible;
          state.systemState[sys].opacity = snap.systems[sys].opacity;
        }
      }
      if (snap.structVis) {
        for (const s of structures) {
          if (snap.structVis.has(s.key)) {
            s.visible = snap.structVis.get(s.key);
          }
        }
      }
      state.isolated = snap.isolated || null;
      state.soloSystem = snap.soloSystem || null;
      syncSystemPanelUI();
      applyVisualState();
      renderTreeVisibleSlice(true);
    },
    setAllSystemsOpaque() {
      state.isolated = null;
      state.soloSystem = null;
      for (const sys of SYSTEM_ORDER) {
        state.systemState[sys].visible = true;
        state.systemState[sys].opacity = 1.0;
      }
      for (let i = 0; i < structures.length; i++) {
        const s = structures[i];
        s.visible = true;
        setStructureMeshesVisible(s, true);
        s.material.opacity = 1.0;
        if (s.material.transparent || !s.material.depthWrite) {
          s.material.transparent = false;
          s.material.depthWrite = true;
          s.material.needsUpdate = true;
        }
        s.material.emissive.setHex(0x000000);
        s.material.emissiveIntensity = 0;
      }
      syncSystemPanelUI();
      markDirty();
    },
    isBookmarked(s) {
      return Boolean(s && state.bookmarks.has(s.key));
    },
    toggleBookmark(s) {
      if (!s) return false;
      if (state.bookmarks.has(s.key)) {
        state.bookmarks.delete(s.key);
      } else {
        state.bookmarks.add(s.key);
      }
      saveStorage(KEYS.bookmarks, Array.from(state.bookmarks));
      updateInfoCard();
      if (state.onlyBookmarked) rebuildFlatTree();
      else renderTreeVisibleSlice(true);
      return state.bookmarks.has(s.key);
    },
    openModal(title, buildFn, onClose) {
      openModal(title, buildFn, onClose);
    },
    closeModal() {
      closeModal();
    },
    isModalOpen() {
      return !dom.modalBackdrop.classList.contains('hidden');
    },
    addTickHook(fn) {
      if (typeof fn === 'function') tickHooks.add(fn);
    },
    removeTickHook(fn) {
      tickHooks.delete(fn);
    },
    closeSidebarIfNarrow() {
      if (isNarrowScreen() && !dom.appShell.classList.contains('sidebar-collapsed')) {
        setSidebarCollapsed(true);
      }
    },
  };
  window.AtlasAPI = AtlasAPI;

  // =========================================================================
  // 15. Boot Sequence
  // =========================================================================
  function init() {
    bindUIEvents();
    setSidebarCollapsed(isNarrowScreen());
    resizeViewport();
    dom.loadingStatus.textContent = 'Unpacking model…';

    // Yield to paint "Unpacking model…" before synchronous buffer unpack & GLB parse
    requestAnimationFrame(() => {
      setTimeout(() => {
        try {
          const buffer = getModelBuffer();
          makeGLTFLoader().parse(
            buffer,
            '',
            (gltf) => {
              dom.loadingStatus.textContent = 'Building structures…';
              requestAnimationFrame(() => {
                setTimeout(() => {
                  try {
                    buildStructuresFromScene(gltf.scene);
                    renderSystemsPanel();
                    rebuildFlatTree();
                    normalizeModelOrientation(gltf.scene);
                    freezeSceneMatrices();
                    applyVisualState();
                    updateClipPlane();
                    modelReady = true;
                    resizeViewport();
                    dom.loadingStatus.textContent = 'Ready';
                    AtlasAPI.isReady = true;
                    while (readyCallbacks.length > 0) {
                      const cb = readyCallbacks.shift();
                      try {
                        cb(AtlasAPI);
                      } catch (cbErr) {
                        console.error('AtlasAPI ready callback error:', cbErr);
                      }
                    }
                    requestAnimationFrame(() => {
                      dom.loadingOverlay.classList.add('hidden');
                      markDirty();
                    });
                  } catch (buildErr) {
                    dom.loadingStatus.textContent = 'Build error: ' + (buildErr && buildErr.message ? buildErr.message : String(buildErr));
                  }
                }, 0);
              });
            },
            (err) => {
              dom.loadingStatus.textContent = 'Failed to load model: ' + (err && err.message ? err.message : String(err));
            }
          );
        } catch (err) {
          dom.loadingStatus.textContent = 'Initialization error: ' + (err && err.message ? err.message : String(err));
        }
      }, 0);
    });
  }

  init();
})();
