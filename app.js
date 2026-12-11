(() => {
  'use strict';

  const params = new URLSearchParams(window.location.search);
  const isScreenshotMode = params.get('screenshot') === '1';
  const paramP = params.has('p') ? parseFloat(params.get('p')) : null;
  // Only freeze parallax for explicit ?reducedMotion=1 (many Windows PCs disable OS window animations by default)
  const forceReducedMotion = params.get('reducedMotion') === '1';
  const osReducedMotion =
    !forceReducedMotion && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const clamp01 = (v) => clamp(v, 0, 1);
  const smoothstep = (edge0, edge1, x) => {
    const t = clamp01((x - edge0) / (edge1 - edge0));
    return t * t * (3 - 2 * t);
  };
  const easeInOutCubic = (t) =>
    t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

  const loaderEl = document.getElementById('stage-loader');
  const headerEl = document.getElementById('site-header');
  const brandHomeBtn = document.getElementById('brand-home');
  const scrollTrack = document.getElementById('scroll-track');
  const glCanvas = document.getElementById('gl-stage');
  const coverSandwich = document.getElementById('cover-sandwich');
  const s1TitleLayer = document.getElementById('s1-title-layer');
  const s1MidFront = document.getElementById('s1-mid-front');
  const s1NearFront = document.getElementById('s1-near-front');
  const prismHotspot = document.getElementById('prism-hotspot');

  const copyEls = {
    s2: document.getElementById('s2-copy'),
    s3: document.getElementById('s3-copy'),
    s4: document.getElementById('s4-copy'),
    s5: document.getElementById('s5-copy'),
  };

  // WebGL2 / WebGL1 Cinema Shader Stage
  const glStage = new window.SukuWebGLStage(glCanvas);
  window.__SUKU_GL__ = glStage;

  // Texture Bank Mapping
  const bankImgs = new Map();
  document.querySelectorAll('#texture-bank img[data-tex]').forEach((img) => {
    bankImgs.set(img.dataset.tex, img);
  });

  // Timeline Constants — Widened 11% Physical Transition Windows (centered chapters stay calm at 0.00/0.25/0.50/0.75/0.96)
  const T12_START = 0.10;
  const T12_END = 0.21;
  const T12_SWAP = 0.155;
  const T23_START = 0.33;
  const T23_END = 0.44;
  const T34_START = 0.56;
  const T34_END = 0.67;
  const T45_START = 0.79;
  const T45_END = 0.90;
  const T45_SWAP = 0.845;

  const LAPIS_RGB = [0.22, 0.48, 0.88];
  const AMBER_RGB = [0.82, 0.60, 0.34];

  let ptrTargetX = 0;
  let ptrTargetY = 0;
  let ptrX = 0;
  let ptrY = 0;
  let forcePtrOverride = null;
  let prismTargetGlow = 0;
  let prismGlow = 0;

  window.__SUKU_SET_POINTER__ = (x, y) => {
    forcePtrOverride = { x: clamp(x, -1, 1), y: clamp(y, -1, 1) };
    ptrTargetX = forcePtrOverride.x;
    ptrTargetY = forcePtrOverride.y;
    ptrX = forcePtrOverride.x;
    ptrY = forcePtrOverride.y;
    renderFrame(performance.now());
  };

  let targetP = Number.isFinite(paramP) ? clamp01(paramP) : 0;
  let currentP = targetP;

  function setCopyVisibility(el, opacity, tyPx = 0, centeredX = false) {
    const cleanOp = clamp01(opacity);
    if (cleanOp <= 0.005) {
      el.style.opacity = '0';
      el.style.visibility = 'hidden';
      el.style.pointerEvents = 'none';
    } else {
      el.style.opacity = cleanOp.toFixed(3);
      el.style.visibility = 'visible';
      el.style.pointerEvents = cleanOp > 0.45 ? 'auto' : 'none';
      const y = forceReducedMotion ? 0 : tyPx;
      el.style.transform = centeredX
        ? `translate3d(-50%, ${y.toFixed(1)}px, 0)`
        : `translate3d(0, ${y.toFixed(1)}px, 0)`;
    }
  }

  function setDomLayerTransform(el, txPct, tyPct, scale, blurPx = 0) {
    el.style.transform = `translate3d(${txPct.toFixed(3)}%, ${tyPct.toFixed(3)}%, 0) scale(${scale.toFixed(4)})`;
    if (blurPx > 0.08 && !forceReducedMotion) {
      el.style.filter = `blur(${blurPx.toFixed(2)}px)`;
    } else {
      el.style.filter = 'none';
    }
  }

  function uploadLoadedTextures() {
    for (const [key, img] of bankImgs.entries()) {
      if (img.complete && img.naturalWidth > 0) {
        glStage.uploadImage(key, img);
      }
    }
  }

  function renderFrame(nowMs) {
    const timeSec = isScreenshotMode ? 2.4 : nowMs * 0.001;
    const px = forcePtrOverride ? forcePtrOverride.x : forceReducedMotion || isScreenshotMode ? 0 : ptrX;
    const py = forcePtrOverride ? forcePtrOverride.y : forceReducedMotion || isScreenshotMode ? 0 : ptrY;
    const audioLevel =
      window.__SUKU_AUDIO__ && typeof window.__SUKU_AUDIO__.getAmplitude === 'function'
        ? window.__SUKU_AUDIO__.getAmplitude()
        : 0;

    // Update subtle pointer-reactive paper cast shadow CSS vars
    document.documentElement.style.setProperty('--sh-x', `${(-px * 5).toFixed(1)}px`);
    document.documentElement.style.setProperty('--sh-y', `${(2 - py * 3).toFixed(1)}px`);

    const p = currentP;

    // 1. Frameless Architectural Header Chrome
    const headerVisible = p >= 0.025;
    if (headerVisible) {
      headerEl.classList.remove('is-hidden');
      headerEl.removeAttribute('inert');
      const headerOp = p < 0.052 ? smoothstep(0.025, 0.052, p) : 1;
      headerEl.style.opacity = headerOp.toFixed(3);
    } else {
      headerEl.classList.add('is-hidden');
      headerEl.setAttribute('inert', '');
      headerEl.style.opacity = '0';
    }

    // Header ink switches cleanly with architectural light & shadow polarity
    const onDarkSlate = p >= 0.385 && p < T45_SWAP;
    const onColonnadeRightShadow = p >= T12_SWAP && p < 0.385;
    headerEl.classList.toggle('header-on-slate', onDarkSlate);
    headerEl.classList.toggle('header-right-light', onColonnadeRightShadow);

    // Scene Activation Flags
    const s1Active = p < T12_SWAP;
    const s2Active = p >= T12_SWAP && p <= T23_END;
    const s3Active = p >= T23_START && p <= T34_END;
    const s4Active = p >= T34_START && p < T45_SWAP;
    const s5Active = p >= T45_SWAP;

    coverSandwich.classList.toggle('is-culled', !s1Active);

    if (!s2Active) setCopyVisibility(copyEls.s2, 0);
    if (!s3Active) setCopyVisibility(copyEls.s3, 0);
    if (!s4Active) setCopyVisibility(copyEls.s4, 0);
    if (!s5Active) setCopyVisibility(copyEls.s5, 0, 0, true);
    prismHotspot.classList.toggle('is-active', s5Active && p >= 0.90);

    // Begin WebGL2 Rigid-Plane Paper Diorama Compositing Pass
    uploadLoadedTextures();
    glStage.beginFrame();

    const common = { px, py, time: timeSec, audio: audioLevel };
    const isPlaying = window.__SUKU_AUDIO__ && window.__SUKU_AUDIO__.isPlaying();
    const activePrismBloom = s5Active ? Math.max(prismGlow, isPlaying ? 0.55 : 0.14) : 0;

    // --- SCENE 1: Opening Cover (Backdrop + Volumetric Beam in WebGL2 -> Z-Sandwiched Title -> DOM Cutouts) ---
    if (s1Active) {
      const u = clamp01(p / T12_SWAP);
      const motion = forceReducedMotion ? 0 : u;
      glStage.drawLayer({
        ...common,
        key: 's1-scene',
        tx: px * 0.35,
        ty: -motion * 1.8 + py * 0.22,
        scale: 1.07 + motion * 0.05,
        lightColor: LAPIS_RGB,
        lightBoost: 0.75,
      });
      // Volumetric gallery shaft sits physically behind the paper mountain ridge & title
      glStage.drawAtmosphere({
        time: timeSec,
        px,
        py,
        beamColor: LAPIS_RGB,
        beamStrength: 0.62,
        audio: audioLevel,
        prismGlow: 0,
      });

      const titleOp = 1 - smoothstep(0.32, 0.66, u);
      s1TitleLayer.style.opacity = titleOp.toFixed(3);
      s1TitleLayer.style.visibility = titleOp > 0.01 ? 'visible' : 'hidden';
      s1TitleLayer.style.transform = `translate3d(${(-px * 0.15).toFixed(2)}%, ${(-motion * 13 - py * 0.1).toFixed(2)}%, 0) scale(${(1 + motion * 0.03).toFixed(4)})`;

      setDomLayerTransform(s1MidFront, -px * 0.55, 1.2 + motion * 10.5 - py * 0.32, 1.04 + motion * 0.14);
      const nearBlur = motion > 0.42 ? (motion - 0.42) * 3.2 : 0;
      setDomLayerTransform(s1NearFront, -px * 1.25, -py * 0.72, 1.0 + motion * 0.055, nearBlur);
    }

    // --- SCENE 2: Morning Colonnade (Monotonic 3-Plane Stack + Inter-Plane Shadows + Light Sandwich) ---
    if (s2Active) {
      const u = clamp01((p - T12_SWAP) / (T23_END - T12_SWAP));
      const m = forceReducedMotion ? 0.45 : u;
      glStage.drawLayer({
        ...common,
        key: 's2-scene',
        tx: (0.5 - m) * 2.6 + px * 0.35,
        ty: -0.5 + m * 1.4 + py * 0.22,
        scale: 1.10,
        lightColor: LAPIS_RGB,
        lightBoost: 0.72,
      });
      glStage.drawLayer({
        ...common,
        key: 's2-mid',
        tx: -3.5 - m * 4.5 - px * 0.48,
        ty: 4.2 - m * 2.4 - py * 0.28,
        scale: 1.06,
        castShadow: true,
        shadowDepth: 0.011,
        shadowAlpha: 0.16,
        lightColor: LAPIS_RGB,
        lightBoost: 0.8,
      });
      if (p <= T23_START) {
        glStage.drawAtmosphere({
          time: timeSec,
          px,
          py,
          beamColor: LAPIS_RGB,
          beamStrength: 0.56,
          audio: audioLevel,
          prismGlow: 0,
        });
      }
      glStage.drawLayer({
        ...common,
        key: 's2-near',
        tx: 23.5 + (1 - m) * 5.5 - px * 1.25,
        ty: 4.5 + m * 1.6 - py * 0.72,
        scale: 1.06,
        castShadow: true,
        shadowDepth: 0.018,
        shadowAlpha: 0.18,
        lightColor: LAPIS_RGB,
        lightBoost: 0.65,
      });

      const copyIn = smoothstep(0.195, 0.225, p);
      const copyOut = 1 - smoothstep(0.320, 0.345, p);
      setCopyVisibility(copyEls.s2, copyIn * copyOut, (1 - copyIn) * 14);
    }

    // --- SCENE 3: Geometric Caisson Oculus (Clipped strictly during Pillar Wipe) ---
    if (s3Active) {
      const u = clamp01((p - T23_START) / (T34_END - T23_START));
      const m = forceReducedMotion ? 0.5 : u;
      let clip = [0, 0, 0, 0];
      if (p >= T23_START && p <= T23_END) {
        const t = clamp01((p - T23_START) / (T23_END - T23_START));
        const wipeTx = 66 - 132 * t;
        const seamX = clamp((49.94 + wipeTx) / 100.0, 0, 1);
        clip = [0, 0, 0, seamX];
      }
      glStage.drawLayer({
        ...common,
        key: 's3-scene',
        tx: 2.2 + (0.5 - m) * 2.4 + px * 0.35,
        ty: 3.6 - m * 1.4 + py * 0.22,
        scale: 1.12,
        clip,
        lightColor: LAPIS_RGB,
        lightBoost: 0.9,
      });
      glStage.drawLayer({
        ...common,
        key: 's3-mid',
        tx: 3.8 + (1 - m) * 5.2 - px * 0.48,
        ty: 7.5 - m * 2.8 - py * 0.28,
        scale: 1.05,
        clip,
        castShadow: true,
        shadowDepth: 0.012,
        shadowAlpha: 0.18,
        lightColor: LAPIS_RGB,
        lightBoost: 0.95,
      });
      if (p > T23_END && p <= T34_START) {
        glStage.drawAtmosphere({
          time: timeSec,
          px,
          py,
          beamColor: LAPIS_RGB,
          beamStrength: 0.68,
          audio: audioLevel,
          prismGlow: 0,
        });
      }
      glStage.drawLayer({
        ...common,
        key: 's3-near',
        tx: -29.5 - m * 5.5 - px * 1.25,
        ty: -0.6 + m * 1.2 - py * 0.72,
        scale: 1.06,
        clip,
        castShadow: true,
        shadowDepth: 0.018,
        shadowAlpha: 0.2,
        lightColor: LAPIS_RGB,
        lightBoost: 0.75,
      });

      const copyIn = smoothstep(0.425, 0.455, p);
      const copyOut = 1 - smoothstep(0.548, 0.575, p);
      setCopyVisibility(copyEls.s3, copyIn * copyOut, (1 - copyIn) * 14);
    }

    // --- SCENE 4: Singing Sand Acoustic Waves (Clipped strictly during Lintel Beam Wipe) ---
    if (s4Active) {
      const u = clamp01((p - T34_START) / (T45_SWAP - T34_START));
      const m = forceReducedMotion ? 0.5 : u;
      let clip = [0, 0, 0, 0];
      if (p >= T34_START && p <= T34_END) {
        const t = clamp01((p - T34_START) / (T34_END - T34_START));
        const wipeTy = 73 - 146 * t;
        const seamY = clamp((49.72 + wipeTy) / 100.0, 0, 1);
        clip = [seamY, 0, 0, 0];
      }
      glStage.drawLayer({
        ...common,
        key: 's4-scene',
        tx: (m - 0.5) * 2.6 + px * 0.35,
        ty: 1.2 - m * 2.4 + py * 0.22,
        scale: 1.10,
        clip,
        lightColor: AMBER_RGB,
        lightBoost: 0.85,
      });
      glStage.drawLayer({
        ...common,
        key: 's4-mid',
        tx: 2.5 + (1 - m) * 5.0 - px * 0.48,
        ty: 10.5 - m * 2.6 - py * 0.28,
        scale: 1.08,
        clip,
        castShadow: true,
        shadowDepth: 0.012,
        shadowAlpha: 0.18,
        lightColor: AMBER_RGB,
        lightBoost: 0.9,
      });
      if (p > T34_END) {
        glStage.drawAtmosphere({
          time: timeSec,
          px,
          py,
          beamColor: AMBER_RGB,
          beamStrength: 0.62,
          audio: audioLevel,
          prismGlow: 0,
        });
      }
      glStage.drawLayer({
        ...common,
        key: 's4-near',
        tx: 4.8 + (1 - m) * 4.2 - px * 1.25,
        ty: 1.5 - m * 1.2 - py * 0.72,
        scale: 1.04,
        clip,
        castShadow: true,
        shadowDepth: 0.018,
        shadowAlpha: 0.18,
        lightColor: AMBER_RGB,
        lightBoost: 0.75,
      });

      const copyIn = smoothstep(0.655, 0.685, p);
      const copyOut = 1 - smoothstep(0.778, 0.805, p);
      setCopyVisibility(copyEls.s4, copyIn * copyOut, (1 - copyIn) * 14);
    }

    // --- SCENE 5: Acoustic Sanctuary Finale (Razor-Crisp Folded Paper Prism + Inter-Plane Light) ---
    if (s5Active) {
      const u = clamp01((p - T45_SWAP) / (1 - T45_SWAP));
      const m = forceReducedMotion ? 1 : u;
      glStage.drawLayer({
        ...common,
        key: 's5-scene',
        tx: px * 0.32,
        ty: 0.6 - m * 1.0 + py * 0.2,
        scale: 1.06 + m * 0.03,
        lightColor: LAPIS_RGB,
        lightBoost: 0.75,
      });
      glStage.drawLayer({
        ...common,
        key: 's5-mid',
        tx: -px * 0.42,
        ty: 3.2 - m * 2.2 - py * 0.25,
        scale: 1.04 + (1 - m) * 0.04,
        castShadow: true,
        shadowDepth: 0.008,
        shadowAlpha: 0.12,
        lightColor: LAPIS_RGB,
        lightBoost: 0.85,
      });
      // Volumetric gallery shaft + prism inner glow sit physically inside the sanctuary behind s1-near frame
      glStage.drawAtmosphere({
        time: timeSec,
        px,
        py,
        beamColor: LAPIS_RGB,
        beamStrength: 0.5,
        audio: audioLevel,
        prismGlow: activePrismBloom,
        prismPos: [0.5 - px * 0.0042, 0.76 - py * 0.0025],
      });
      glStage.drawLayer({
        ...common,
        key: 's1-near',
        tx: -px * 1.15,
        ty: -py * 0.65,
        scale: 1.02 + (1 - m) * 0.03,
        castShadow: true,
        shadowDepth: 0.016,
        shadowAlpha: 0.16,
        lightColor: LAPIS_RGB,
        lightBoost: 0.6,
      });

      const copyIn = smoothstep(0.885, 0.918, p);
      setCopyVisibility(copyEls.s5, copyIn, (1 - copyIn) * 14, true);
    }

    // --- PHYSICAL ONE-WAY TRANSITIONS IN WEBGL2 ---
    const inT12 = p >= T12_START && p <= T12_END;
    const inT45 = p >= T45_START && p <= T45_END;
    if (inT12 || inT45) {
      const t = inT12
        ? clamp01((p - T12_START) / (T12_END - T12_START))
        : clamp01((p - T45_START) / (T45_END - T45_START));
      let leftTx;
      let rightTx;
      if (t < 0.42) {
        const e = easeInOutCubic(t / 0.42);
        leftTx = -54 + 54.6 * e;
        rightTx = 54 - 54.6 * e;
      } else if (t <= 0.58) {
        leftTx = 0.6;
        rightTx = -0.6;
      } else {
        const e = easeInOutCubic((t - 0.58) / 0.42);
        leftTx = 0.6 - 54.6 * e;
        rightTx = -0.6 + 54.6 * e;
      }
      glStage.drawLayer({ ...common, key: 't12-left', tx: leftTx, ty: 0, scale: 1.02, castShadow: true, shadowDepth: 0.014, shadowAlpha: 0.2, lightColor: LAPIS_RGB, lightBoost: 0.5 });
      glStage.drawLayer({ ...common, key: 't12-right', tx: rightTx, ty: 0, scale: 1.02, castShadow: true, shadowDepth: 0.014, shadowAlpha: 0.2, lightColor: LAPIS_RGB, lightBoost: 0.5 });
    }

    if (p >= T23_START && p <= T23_END) {
      const t = clamp01((p - T23_START) / (T23_END - T23_START));
      const tx = 66 - 132 * t;
      glStage.drawLayer({ ...common, key: 't23-wipe', tx, ty: 0, scale: 1.04, castShadow: true, shadowDepth: 0.015, shadowAlpha: 0.22, lightColor: LAPIS_RGB, lightBoost: 0.6 });
    }

    if (p >= T34_START && p <= T34_END) {
      const t = clamp01((p - T34_START) / (T34_END - T34_START));
      const ty = 73 - 146 * t;
      glStage.drawLayer({ ...common, key: 't34-wipe', tx: 0, ty, scale: 1.04, castShadow: true, shadowDepth: 0.015, shadowAlpha: 0.22, lightColor: AMBER_RGB, lightBoost: 0.6 });
    }
  }

  function readScrollProgress() {
    const maxScroll = Math.max(1, scrollTrack.offsetHeight - window.innerHeight);
    return clamp01(window.scrollY / maxScroll);
  }

  function isInTransitionZone(pVal) {
    return (
      (pVal >= T12_START - 0.015 && pVal <= T12_END + 0.015) ||
      (pVal >= T23_START - 0.015 && pVal <= T23_END + 0.015) ||
      (pVal >= T34_START - 0.015 && pVal <= T34_END + 0.015) ||
      (pVal >= T45_START - 0.015 && pVal <= T45_END + 0.015)
    );
  }

  function animate(nowMs) {
    if (!isScreenshotMode && !Number.isFinite(paramP)) {
      targetP = readScrollProgress();
    }
    if (isScreenshotMode || forceReducedMotion) {
      currentP = targetP;
      ptrX = 0;
      ptrY = 0;
      prismGlow = prismTargetGlow;
    } else {
      const diff = targetP - currentP;
      const inTransition = isInTransitionZone(currentP) || isInTransitionZone(targetP);
      // Museum-paced velvety scroll glide; gentle speed ceiling inside transitions so paper doors/wipes never flash past
      const lerpFactor = inTransition ? 0.055 : 0.095;
      const maxStep = inTransition ? 0.0042 : 0.012;
      const step = clamp(diff * lerpFactor, -maxStep, maxStep);
      currentP += step;
      if (Math.abs(targetP - currentP) < 0.00012) currentP = targetP;
      ptrX += (ptrTargetX - ptrX) * 0.08;
      ptrY += (ptrTargetY - ptrY) * 0.08;
      prismGlow += (prismTargetGlow - prismGlow) * 0.1;
    }

    renderFrame(nowMs);

    if (!isScreenshotMode) {
      requestAnimationFrame(animate);
    }
  }

  window.addEventListener(
    'scroll',
    () => {
      if (Number.isFinite(paramP) && isScreenshotMode) return;
      targetP = readScrollProgress();
    },
    { passive: true }
  );

  window.addEventListener(
    'resize',
    () => {
      glStage.resize();
      renderFrame(performance.now());
    },
    { passive: true }
  );

  if (!forceReducedMotion && !isScreenshotMode) {
    window.addEventListener(
      'pointermove',
      (e) => {
        if (e.pointerType === 'touch') return;
        ptrTargetX = (e.clientX / window.innerWidth - 0.5) * 2;
        ptrTargetY = (e.clientY / window.innerHeight - 0.5) * 2;
      },
      { passive: true }
    );
  }

  // Diegetic Physical Paper Prism Interaction (Ignites soundscape + triggers WebGL shockwave ripple)
  prismHotspot.addEventListener('pointerenter', () => {
    prismTargetGlow = 1.0;
  });
  prismHotspot.addEventListener('pointerleave', () => {
    prismTargetGlow = 0.0;
  });
  prismHotspot.addEventListener('click', () => {
    glStage.triggerRipple(0.5, 0.76);
    if (window.__SUKU_AUDIO__ && typeof window.__SUKU_AUDIO__.toggleMaster === 'function') {
      window.__SUKU_AUDIO__.toggleMaster();
    }
  });

  // Frameless Light-Slit Portal click also sends a subtle acoustic ripple across the white gallery wall
  document.querySelectorAll('.slit-portal').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      const rect = btn.getBoundingClientRect();
      glStage.triggerRipple((rect.left + rect.width / 2) / window.innerWidth, (rect.top + rect.height / 2) / window.innerHeight);
    });
  });

  brandHomeBtn.addEventListener('click', () => {
    window.scrollTo({ top: 0, behavior: forceReducedMotion ? 'auto' : 'smooth' });
  });

  function waitForImage(img, timeoutMs = 8000) {
    return new Promise((resolve) => {
      if (img.complete && img.naturalWidth > 0) {
        resolve();
        return;
      }
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        img.removeEventListener('load', done);
        img.removeEventListener('error', done);
        resolve();
      };
      img.addEventListener('load', done, { once: true });
      img.addEventListener('error', done, { once: true });
      setTimeout(done, timeoutMs);
    });
  }

  async function boot() {
    if (Number.isFinite(paramP)) {
      targetP = clamp01(paramP);
      currentP = targetP;
      const maxScroll = Math.max(1, scrollTrack.offsetHeight - window.innerHeight);
      window.scrollTo(0, Math.round(targetP * maxScroll));
    }

    // Wait for active textures & fonts (with short 900ms font timeout so offline machines boot immediately)
    const allImgs = [
      ...Array.from(bankImgs.values()),
      s1MidFront,
      s1NearFront,
    ];
    const fontsReadyOrTimeout = document.fonts
      ? Promise.race([
          document.fonts.ready.catch(() => {}),
          new Promise((r) => setTimeout(r, 900)),
        ])
      : Promise.resolve();
    await Promise.all([
      ...allImgs.map((img) => waitForImage(img)),
      fontsReadyOrTimeout,
    ]);

    glStage.resize();
    uploadLoadedTextures();
    renderFrame(performance.now());

    if (isScreenshotMode) {
      loaderEl.classList.add('is-instant-hidden');
    } else {
      loaderEl.classList.add('is-ready');
      requestAnimationFrame(animate);
    }

    requestAnimationFrame(() => {
      renderFrame(performance.now());
      requestAnimationFrame(() => {
        document.body.id = 'screenshot-ready';
      });
    });
  }

  boot();
})();
