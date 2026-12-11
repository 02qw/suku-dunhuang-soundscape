(() => {
  'use strict';

  const dialog = document.getElementById('acoustic-dialog');
  const closeBtn = document.getElementById('acoustic-close');
  const powerBtn = document.getElementById('master-toggle-btn');
  const powerText = document.getElementById('master-toggle-text');
  const audioStateLabel = document.getElementById('audio-state-label');
  const ctabs = Array.from(document.querySelectorAll('.chamber-tab'));
  const cpanels = Array.from(document.querySelectorAll('.chamber-panel'));
  const openTriggers = Array.from(document.querySelectorAll('[data-open-acoustic]'));

  const CHANNEL_ORDER = ['wind', 'drone', 'pipa', 'rain', 'pulse'];
  const ALCOVE_X = [0.228, 0.365, 0.502, 0.639, 0.776];
  const CREVICE_X = [0.2088, 0.2902, 0.3732, 0.4559, 0.5373, 0.6189, 0.7025, 0.785];

  // Pentatonic Dunhuang Pipa Scale (D major pentatonic: D4, E4, F#4, A4, B4, D5, E5, F#5)
  const PENTATONIC_HZ = [293.66, 329.63, 369.99, 440.0, 493.88, 587.33, 659.25, 739.99];
  const PRESETS = {
    midnight: {
      name: '凌晨自习窟',
      levels: { wind: 55, drone: 42, pipa: 38, rain: 25, pulse: 0 },
      accent: [0.22, 0.48, 0.88],
    },
    library: {
      name: '雨落图书馆',
      levels: { wind: 22, drone: 18, pipa: 15, rain: 68, pulse: 20 },
      accent: [0.25, 0.52, 0.82],
    },
    exam: {
      name: '考前静心室',
      levels: { wind: 32, drone: 56, pipa: 0, rain: 14, pulse: 34 },
      accent: [0.19, 0.45, 0.86],
    },
    desert: {
      name: '大漠独行者',
      levels: { wind: 78, drone: 46, pipa: 62, rain: 0, pulse: 0 },
      accent: [0.8, 0.44, 0.14],
    },
  };

  const levels = { ...PRESETS.midnight.levels };
  const displayLevels = new Float32Array([0.55, 0.42, 0.38, 0.25, 0.0]);
  const slitEnergies = new Float32Array(8);

  let activePresetKey = 'midnight';
  let activeTab = 'mixer';
  let targetAccent = [...PRESETS.midnight.accent];
  let currentAccent = [...PRESETS.midnight.accent];
  let hoverSlot = -1;
  let pointerTarget = { x: 0, y: 0 };
  let pointerSmooth = { x: 0, y: 0 };

  // =========================================================================
  // Full-Screen WebGL2 Physical Paper Chamber Renderer
  // =========================================================================
  const studioCanvas = document.getElementById('studio-gl-canvas');
  const studioGL = window.SukuStudioGL && studioCanvas ? new window.SukuStudioGL(studioCanvas) : null;
  let studioRafId = 0;

  function syncStudioTextures() {
    if (!studioGL || !studioGL.ready) return;
    document.querySelectorAll('img[data-studio-tex]').forEach((img) => {
      const key = img.dataset.studioTex;
      if (img.complete && img.naturalWidth > 0) {
        studioGL.uploadImage(key, img);
      } else {
        img.addEventListener('load', () => studioGL.uploadImage(key, img), { once: true });
      }
    });
  }
  syncStudioTextures();

  window.addEventListener('resize', () => {
    if (studioGL) studioGL.resize();
  });

  dialog.addEventListener('pointermove', (e) => {
    pointerTarget.x = (e.clientX / Math.max(window.innerWidth, 1) - 0.5) * 2;
    pointerTarget.y = (e.clientY / Math.max(window.innerHeight, 1) - 0.5) * 2;
  });

  // =========================================================================
  // Real-Time Web Audio API Procedural Soundscape Engine
  // =========================================================================
  let ctx = null;
  let masterGain = null;
  let analyser = null;
  let isPlaying = false;
  let chGains = {};
  let pipaInterval = null;
  let pulseInterval = null;
  let windLfo = null;
  let caveConvolver = null;

  function createNoiseBuffer(audioCtx, type = 'pink') {
    const sampleRate = audioCtx.sampleRate;
    const length = sampleRate * 4;
    const buffer = audioCtx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      if (type === 'white') {
        data[i] = white * 0.5;
      } else {
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.96900 * b2 + white * 0.1538520;
        b3 = 0.86650 * b3 + white * 0.3104856;
        b4 = 0.55000 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.0168980;
        data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.045;
        b6 = white * 0.115926;
      }
    }
    return buffer;
  }

  function createReverbImpulse(audioCtx, durationSec = 2.8) {
    const rate = audioCtx.sampleRate;
    const len = Math.floor(rate * durationSec);
    const impulse = audioCtx.createBuffer(2, len, rate);
    for (let c = 0; c < 2; c++) {
      const ch = impulse.getChannelData(c);
      for (let i = 0; i < len; i++) {
        const decay = Math.pow(1 - i / len, 2.6);
        ch[i] = (Math.random() * 2 - 1) * decay * 0.45;
      }
    }
    return impulse;
  }

  function ensureAudioEngine() {
    if (ctx) return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    ctx = new AudioCtx();

    masterGain = ctx.createGain();
    masterGain.gain.value = 0.0001;

    analyser = ctx.createAnalyser();
    analyser.fftSize = 256;

    caveConvolver = ctx.createConvolver();
    caveConvolver.buffer = createReverbImpulse(ctx, 3.0);

    const reverbGain = ctx.createGain();
    reverbGain.gain.value = 0.42;
    caveConvolver.connect(reverbGain);
    reverbGain.connect(masterGain);

    masterGain.connect(analyser);
    analyser.connect(ctx.destination);

    // Channel 1: Singing Sand Wind (modulated bandpass pink noise)
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = createNoiseBuffer(ctx, 'pink');
    windSrc.loop = true;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 340;
    windFilter.Q.value = 1.6;

    windLfo = ctx.createOscillator();
    windLfo.frequency.value = 0.09;
    const windLfoGain = ctx.createGain();
    windLfoGain.gain.value = 160;
    windLfo.connect(windLfoGain);
    windLfoGain.connect(windFilter.frequency);
    windLfo.start();

    chGains.wind = ctx.createGain();
    windSrc.connect(windFilter);
    windFilter.connect(chGains.wind);
    chGains.wind.connect(masterGain);
    chGains.wind.connect(caveConvolver);
    windSrc.start();

    // Channel 2: Grotto Resonance Drone (D3 + A3 + subtle D4 shimmer)
    chGains.drone = ctx.createGain();
    const droneFilter = ctx.createBiquadFilter();
    droneFilter.type = 'lowpass';
    droneFilter.frequency.value = 420;
    [146.83, 220.0, 293.66].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      osc.type = idx === 0 ? 'sine' : 'triangle';
      osc.frequency.value = freq;
      const g = ctx.createGain();
      g.gain.value = idx === 0 ? 0.14 : idx === 1 ? 0.065 : 0.03;
      osc.connect(g);
      g.connect(droneFilter);
      osc.start();
    });
    droneFilter.connect(chGains.drone);
    chGains.drone.connect(masterGain);
    chGains.drone.connect(caveConvolver);

    // Channel 3: Dunhuang Pipa Plucks gain bus
    chGains.pipa = ctx.createGain();
    chGains.pipa.connect(masterGain);
    chGains.pipa.connect(caveConvolver);

    // Channel 4: Campus Rain / Library Eave (bandpass filtered texture)
    const rainSrc = ctx.createBufferSource();
    rainSrc.buffer = createNoiseBuffer(ctx, 'white');
    rainSrc.loop = true;
    const rainHp = ctx.createBiquadFilter();
    rainHp.type = 'bandpass';
    rainHp.frequency.value = 2400;
    rainHp.Q.value = 0.55;
    chGains.rain = ctx.createGain();
    rainSrc.connect(rainHp);
    rainHp.connect(chGains.rain);
    chGains.rain.connect(masterGain);
    rainSrc.start();

    // Channel 5: Sand Clock Wood/Paper Pulse bus
    chGains.pulse = ctx.createGain();
    chGains.pulse.connect(masterGain);

    applyAllChannelGains();
    startSchedulers();
  }

  function applyAllChannelGains() {
    if (!ctx) return;
    const now = ctx.currentTime;
    const scaleMap = { wind: 0.55, drone: 0.55, pipa: 0.65, rain: 0.22, pulse: 0.45 };
    for (const key of Object.keys(scaleMap)) {
      if (chGains[key]) {
        chGains[key].gain.setTargetAtTime((levels[key] / 100) * scaleMap[key], now, 0.12);
      }
    }
  }

  function triggerPluck(freqHz, targetBus = null, gainScale = 0.24, opts = {}) {
    ensureAudioEngine();
    if (ctx.state === 'suspended') ctx.resume();
    const now = ctx.currentTime;
    const decaySec = opts.decay ?? 2.6;
    const bright = opts.bright ?? 1.0;

    const osc = ctx.createOscillator();
    const overtone = ctx.createOscillator();
    const thirdHarm = ctx.createOscillator();
    osc.type = 'triangle';
    overtone.type = 'sine';
    thirdHarm.type = 'sine';
    osc.frequency.setValueAtTime(freqHz, now);
    overtone.frequency.setValueAtTime(freqHz * 2, now);
    thirdHarm.frequency.setValueAtTime(freqHz * 3, now);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(Math.min(7200, freqHz * 4.8 * bright), now);
    filter.frequency.exponentialRampToValueAtTime(Math.max(180, freqHz * 1.18), now + decaySec * 0.62);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(gainScale, now + 0.01);
    env.gain.exponentialRampToValueAtTime(0.0001, now + decaySec);

    const otGain = ctx.createGain();
    otGain.gain.value = 0.26 * bright;
    const h3Gain = ctx.createGain();
    h3Gain.gain.value = 0.08 * bright;

    osc.connect(filter);
    overtone.connect(otGain);
    otGain.connect(filter);
    thirdHarm.connect(h3Gain);
    h3Gain.connect(filter);
    filter.connect(env);

    // Optional warm sub-octave sympathetic bass string for chord foundations (Dunhuang Pipa / Konghou)
    let bassOsc = null;
    if (opts.bass) {
      bassOsc = ctx.createOscillator();
      bassOsc.type = 'sine';
      bassOsc.frequency.setValueAtTime(freqHz * 0.5, now);
      const bassEnv = ctx.createGain();
      bassEnv.gain.setValueAtTime(0.0001, now);
      bassEnv.gain.linearRampToValueAtTime(gainScale * 0.55, now + 0.02);
      bassEnv.gain.exponentialRampToValueAtTime(0.0001, now + decaySec * 1.25);
      bassOsc.connect(bassEnv);
      bassEnv.connect(filter);
      bassOsc.start(now);
      bassOsc.stop(now + decaySec * 1.3);
    }

    if (targetBus) {
      env.connect(targetBus);
    } else {
      const directBus = ctx.createGain();
      directBus.gain.value = 0.82;
      if (typeof ctx.createStereoPanner === 'function' && typeof opts.pan === 'number') {
        const panner = ctx.createStereoPanner();
        panner.pan.value = Math.max(-0.75, Math.min(0.75, opts.pan));
        env.connect(panner);
        panner.connect(directBus);
      } else {
        env.connect(directBus);
      }
      directBus.connect(analyser);
      directBus.connect(caveConvolver);
      if (!isPlaying) {
        directBus.connect(ctx.destination);
      }
    }

    osc.start(now);
    overtone.start(now);
    thirdHarm.start(now);
    osc.stop(now + decaySec + 0.1);
    overtone.stop(now + decaySec + 0.1);
    thirdHarm.stop(now + decaySec + 0.1);
  }

  function triggerChime() {
    triggerPluck(293.66, null, 0.28);
    setTimeout(() => triggerPluck(440.0, null, 0.2), 260);
    setTimeout(() => triggerPluck(587.33, null, 0.16), 540);
  }

  function triggerPulseTick() {
    if (!ctx || !isPlaying || levels.pulse <= 0) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(680, now);
    osc.frequency.exponentialRampToValueAtTime(160, now + 0.032);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.18, now + 0.003);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.045);
    osc.connect(env);
    env.connect(chGains.pulse);
    osc.start(now);
    osc.stop(now + 0.055);
  }

  function startSchedulers() {
    if (pipaInterval) clearInterval(pipaInterval);
    if (pulseInterval) clearInterval(pulseInterval);

    pipaInterval = setInterval(() => {
      if (!isPlaying || levels.pipa <= 2) return;
      if (Math.random() < 0.58) {
        const note = PENTATONIC_HZ[Math.floor(Math.random() * 6)];
        triggerPluck(note, chGains.pipa, 0.22);
      }
    }, 2600);

    pulseInterval = setInterval(() => {
      triggerPulseTick();
    }, 1000);
  }

  function setAudioPlaying(play) {
    ensureAudioEngine();
    if (ctx.state === 'suspended') ctx.resume();
    isPlaying = play;
    const now = ctx.currentTime;
    masterGain.gain.setTargetAtTime(isPlaying ? 0.85 : 0.0001, now, 0.22);

    powerBtn.classList.toggle('is-playing', isPlaying);
    powerBtn.setAttribute('aria-pressed', isPlaying ? 'true' : 'false');
    if (powerText) powerText.textContent = isPlaying ? '声场运行' : '点亮声场';
    if (audioStateLabel) {
      audioStateLabel.textContent = isPlaying
        ? `当前预设：${PRESETS[activePresetKey].name} · 在纸槽内上下拖拽调节光柱与音量`
        : '在纸槽内上下拖拽调节光柱与音量 · 点击预设即刻点亮声场';
    }

    const hdrAnchor = document.getElementById('hdr-sound-anchor');
    if (hdrAnchor) hdrAnchor.classList.toggle('is-sound-active', isPlaying);
    if (isPlaying && window.__SUKU_GL__) {
      window.__SUKU_GL__.triggerRipple(0.5, 0.76);
    }
    if (isPlaying && studioGL && dialog.open) {
      studioGL.triggerRipple(0.5, 0.5);
    }
  }

  // Expose live Web Audio amplitude & control bridge to both WebGL2 stages
  const glAmpBuf = new Uint8Array(64);
  function getAudioAmplitude() {
    if (!analyser || !isPlaying) return 0;
    analyser.getByteFrequencyData(glAmpBuf);
    let sum = 0;
    for (let i = 0; i < 24; i++) sum += glAmpBuf[i];
    return Math.min(1, sum / (24 * 165));
  }

  window.__SUKU_AUDIO__ = {
    isPlaying: () => isPlaying,
    toggleMaster: () => setAudioPlaying(!isPlaying),
    getAmplitude: getAudioAmplitude,
  };

  powerBtn.addEventListener('click', () => setAudioPlaying(!isPlaying));

  // =========================================================================
  // Full-Screen Chamber Dialog Navigation & WebGL2 Loop
  // =========================================================================
  function switchTab(tabName) {
    activeTab = tabName;
    ctabs.forEach((btn) => {
      const active = btn.dataset.tab === tabName;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    cpanels.forEach((p) => p.classList.toggle('is-active', p.dataset.panel === tabName));
    if (studioGL && dialog.open) {
      studioGL.resize();
      renderStudioFrame(performance.now());
    }
  }

  function startStudioLoop() {
    if (studioRafId) return;
    syncStudioTextures();
    if (studioGL) studioGL.resize();
    const loop = (now) => {
      if (!dialog.open) {
        studioRafId = 0;
        return;
      }
      renderStudioFrame(now);
      studioRafId = requestAnimationFrame(loop);
    };
    studioRafId = requestAnimationFrame(loop);
  }

  function stopStudioLoop() {
    if (studioRafId) {
      cancelAnimationFrame(studioRafId);
      studioRafId = 0;
    }
  }

  function openChamber(tabName = 'mixer') {
    switchTab(tabName);
    if (!dialog.open) {
      dialog.showModal();
      if (document.activeElement && typeof document.activeElement.blur === 'function') {
        document.activeElement.blur();
      }
    }
    startStudioLoop();
  }

  openTriggers.forEach((btn) => {
    btn.addEventListener('click', () => {
      openChamber(btn.dataset.openAcoustic || 'mixer');
    });
  });

  closeBtn.addEventListener('click', () => dialog.close());
  ctabs.forEach((btn) => btn.addEventListener('click', () => switchTab(btn.dataset.tab)));

  // =========================================================================
  // CHAMBER 0: 5 Physical Carved White-Paper Acoustic Alcoves (Direct Drag)
  // =========================================================================
  const alcoveSlots = Array.from(document.querySelectorAll('.alcove-slot'));

  function setChannelLevel(ch, rawVal, triggerWave = false) {
    const val = Math.max(0, Math.min(100, Math.round(rawVal)));
    levels[ch] = val;
    const slotEl = alcoveSlots.find((el) => el.dataset.channel === ch);
    if (slotEl) slotEl.setAttribute('aria-valuenow', String(val));
    const valEl = document.querySelector(`[data-val-for="${ch}"]`);
    if (valEl) valEl.textContent = String(val);
    applyAllChannelGains();
    if (triggerWave && studioGL) {
      const idx = CHANNEL_ORDER.indexOf(ch);
      if (idx >= 0) studioGL.triggerRipple(ALCOVE_X[idx], 0.73 - (val / 100) * 0.462);
    }
  }

  alcoveSlots.forEach((slotEl) => {
    const slotIdx = Number(slotEl.dataset.slot);
    const ch = slotEl.dataset.channel;
    let dragging = false;

    const updateFromPointer = (clientY, isStart = false) => {
      const rect = slotEl.getBoundingClientRect();
      const norm = 1 - (clientY - rect.top) / Math.max(rect.height, 1);
      setChannelLevel(ch, norm * 100, isStart);
    };

    slotEl.addEventListener('pointerenter', () => {
      hoverSlot = slotIdx;
    });
    slotEl.addEventListener('pointerleave', () => {
      if (!dragging && hoverSlot === slotIdx) hoverSlot = -1;
    });

    slotEl.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      dragging = true;
      hoverSlot = slotIdx;
      slotEl.classList.add('is-dragging');
      slotEl.setPointerCapture(e.pointerId);
      updateFromPointer(e.clientY, true);
    });

    slotEl.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      updateFromPointer(e.clientY, false);
    });

    const endDrag = () => {
      if (!dragging) return;
      dragging = false;
      slotEl.classList.remove('is-dragging');
    };
    slotEl.addEventListener('pointerup', endDrag);
    slotEl.addEventListener('pointercancel', endDrag);

    slotEl.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
        e.preventDefault();
        setChannelLevel(ch, levels[ch] + 5, true);
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
        e.preventDefault();
        setChannelLevel(ch, levels[ch] - 5, true);
      }
    });
  });

  document.getElementById('preset-row').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-preset]');
    if (!btn) return;
    activePresetKey = btn.dataset.preset;
    const preset = PRESETS[activePresetKey];
    targetAccent = [...preset.accent];

    document.querySelectorAll('#preset-row .f-preset').forEach((b) => {
      b.classList.toggle('is-active', b === btn);
    });

    for (const [ch, val] of Object.entries(preset.levels)) {
      setChannelLevel(ch, val, false);
    }

    if (!isPlaying) {
      setAudioPlaying(true);
    } else if (audioStateLabel) {
      audioStateLabel.textContent = `当前预设：${preset.name} · 在纸槽内上下拖拽调节光柱与音量`;
    }
    if (studioGL) studioGL.triggerRipple(0.5, 0.5);
  });

  // =========================================================================
  // CHAMBER 1: Tadao Ando Physical White-Paper Sundial Timer + Ticket Export
  // =========================================================================
  const timerDisplay = document.getElementById('timer-display');
  const timerStartBtn = document.getElementById('timer-start-btn');
  const timerStartText = timerStartBtn.querySelector('span:last-child');
  const timerResetBtn = document.getElementById('timer-reset-btn');
  const statSessionsEl = document.getElementById('stat-sessions');
  const statMinutesEl = document.getElementById('stat-minutes');
  const studyNoteInput = document.getElementById('study-note-input');

  const STATS_KEY = 'suku_study_stats_v1';
  let stats = { sessions: 0, minutes: 0 };
  try {
    const saved = JSON.parse(localStorage.getItem(STATS_KEY) || 'null');
    if (saved && typeof saved.sessions === 'number') stats = saved;
  } catch {
    // ignore storage errors
  }

  let totalSeconds = 25 * 60;
  let remainingSeconds = totalSeconds;
  let timerRunning = false;
  let timerInterval = null;

  function syncStatsUI() {
    statSessionsEl.textContent = String(stats.sessions);
    statMinutesEl.textContent = String(stats.minutes);
  }

  function formatClock(sec) {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  function stopTimer() {
    timerRunning = false;
    if (timerInterval) clearInterval(timerInterval);
    timerInterval = null;
    if (timerStartText) timerStartText.textContent = '开始专注';
    timerStartBtn.classList.remove('is-active');
  }

  document.getElementById('duration-row').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-mins]');
    if (!btn) return;
    document.querySelectorAll('#duration-row .f-preset').forEach((b) => b.classList.remove('is-active'));
    btn.classList.add('is-active');
    stopTimer();
    totalSeconds = Number(btn.dataset.mins) * 60;
    remainingSeconds = totalSeconds;
    timerDisplay.textContent = formatClock(remainingSeconds);
  });

  timerStartBtn.addEventListener('click', () => {
    if (timerRunning) {
      stopTimer();
      return;
    }
    if (!isPlaying) setAudioPlaying(true);
    timerRunning = true;
    if (timerStartText) timerStartText.textContent = '暂停专注';
    timerStartBtn.classList.add('is-active');
    if (studioGL) studioGL.triggerRipple(0.525, 0.54);

    timerInterval = setInterval(() => {
      remainingSeconds -= 1;
      if (remainingSeconds <= 0) {
        remainingSeconds = 0;
        timerDisplay.textContent = '00:00';
        stopTimer();
        triggerChime();
        stats.sessions += 1;
        stats.minutes += Math.round(totalSeconds / 60);
        try {
          localStorage.setItem(STATS_KEY, JSON.stringify(stats));
        } catch {
          // ignore
        }
        syncStatsUI();
      } else {
        timerDisplay.textContent = formatClock(remainingSeconds);
      }
    }, 1000);
  });

  timerResetBtn.addEventListener('click', () => {
    stopTimer();
    remainingSeconds = totalSeconds;
    timerDisplay.textContent = formatClock(remainingSeconds);
  });

  // Export MoMA / Swiss Architectural Exhibition-Ticket PNG Study Card
  document.getElementById('export-card-btn').addEventListener('click', () => {
    const c = document.createElement('canvas');
    c.width = 1080;
    c.height = 1520;
    const g = c.getContext('2d');

    g.fillStyle = '#f2f0eb';
    g.fillRect(0, 0, c.width, c.height);

    g.save();
    g.beginPath();
    g.moveTo(140, 0);
    g.lineTo(440, 0);
    g.lineTo(860, 760);
    g.lineTo(520, 760);
    g.closePath();
    const lg = g.createLinearGradient(200, 0, 720, 760);
    lg.addColorStop(0, 'rgba(28, 74, 140, 0.88)');
    lg.addColorStop(1, 'rgba(28, 74, 140, 0.04)');
    g.fillStyle = lg;
    g.fill();
    g.restore();

    g.strokeStyle = '#1a2028';
    g.lineWidth = 1.5;
    g.strokeRect(58, 58, c.width - 116, c.height - 116);

    g.strokeStyle = 'rgba(26, 32, 40, 0.22)';
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(58, 780);
    g.lineTo(c.width - 58, 780);
    g.moveTo(58, 1140);
    g.lineTo(c.width - 58, 1140);
    g.stroke();

    g.fillStyle = '#151a20';
    g.font = '200 132px "Noto Serif CJK SC", serif';
    g.fillText('素 窟', 104, 240);

    g.font = '300 26px "Noto Sans CJK SC", sans-serif';
    g.fillStyle = '#2d3540';
    g.fillText('敦煌建筑纸模 · 校园声景自习记录', 108, 306);

    CHANNEL_ORDER.forEach((k, idx) => {
      const yBase = 885 + idx * 44;
      const amp = 6 + (levels[k] / 100) * 18;
      g.beginPath();
      for (let x = 108; x <= c.width - 108; x += 6) {
        const t = (x - 108) / (c.width - 216);
        const yy = yBase + Math.sin(t * (10 + idx * 3) + idx) * amp * Math.sin(t * Math.PI);
        if (x === 108) g.moveTo(x, yy);
        else g.lineTo(x, yy);
      }
      g.strokeStyle = idx === 1 ? '#1c4a8c' : '#252c35';
      g.lineWidth = idx === 1 ? 2.2 : 1.2;
      g.stroke();
    });

    const today = new Date();
    const dateStr = `${today.getFullYear()}.${String(today.getMonth() + 1).padStart(2, '0')}.${String(today.getDate()).padStart(2, '0')}`;
    const note = studyNoteInput.value.trim() || '在素白光影与鸣沙低频里，完成一次无扰沉浸';
    const presetName = PRESETS[activePresetKey].name;

    g.fillStyle = '#151a20';
    g.font = '400 32px "Noto Sans CJK SC", sans-serif';
    g.fillText(note, 108, 1225);

    g.fillStyle = '#4e5865';
    g.font = '300 24px "Noto Sans CJK SC", sans-serif';
    g.fillText(`声景预设：${presetName}    ·    专注设定：${Math.round(totalSeconds / 60)} 分钟`, 108, 1290);
    g.fillText(`记录日期：${dateStr}    ·    累计沉浸：${stats.minutes} 分钟`, 108, 1340);

    g.fillStyle = '#1c4a8c';
    g.fillRect(c.width - 160, c.height - 160, 56, 56);

    const link = document.createElement('a');
    link.download = `素窟_声景专注展签_${dateStr}.png`;
    link.href = c.toDataURL('image/png');
    link.click();
  });

  syncStatsUI();

  // =========================================================================
  // CHAMBER 2: 8 Physical Knife-Cut Paper Harp Crevices + Polyphonic Dunhuang Repertoire
  // Scale indices: 0=宫(D4) 1=商(E4) 2=角(F#4) 3=徵(A4) 4=羽(B4) 5=清宫(D5) 6=清商(E5) 7=清角(F#5)
  // Event shape: { n: [noteIndices], b: beats, s?: strumMs (+up/-down), v?: velocity, bass?: bool }
  // =========================================================================
  const REPERTOIRE = {
    qingbei: {
      title: '倾杯乐 · 晨窟',
      desc: '取意敦煌《琵琶谱·倾杯乐》 · 缓板五声扫弦与清亮泛音和弦交织',
      bpm: 74,
      events: [
        // 散序起声：宏阔扫弦引入
        { n: [0, 3, 5], b: 2.0, s: 52, v: 0.92, bass: true },
        { n: [6], b: 0.5, v: 0.72 },
        { n: [7], b: 0.5, v: 0.85 },
        { n: [2, 5], b: 1.5, s: 28, v: 0.82 },
        { n: [3], b: 0.5, v: 0.68 },
        { n: [1, 4], b: 1.5, s: 32, v: 0.78 },
        { n: [2], b: 0.5, v: 0.66 },
        { n: [0, 3], b: 2.0, s: 38, v: 0.86, bass: true },

        // 第一段：主题抒情与双音呼应
        { n: [0, 2, 5], b: 1.0, s: 36, v: 0.86, bass: true },
        { n: [3], b: 0.5, v: 0.7 },
        { n: [5], b: 0.5, v: 0.84 },
        { n: [1, 4, 6], b: 1.0, s: 34, v: 0.84 },
        { n: [5], b: 0.5, v: 0.72 },
        { n: [3], b: 0.5, v: 0.7 },
        { n: [2, 5, 7], b: 1.5, s: 42, v: 0.92, bass: true },
        { n: [6], b: 0.5, v: 0.76 },
        { n: [3, 5], b: 1.0, s: 26, v: 0.82 },
        { n: [1, 4], b: 1.0, s: 28, v: 0.76 },

        // 琶音过门：下行清泉流音
        { n: [7], b: 0.35, v: 0.82 },
        { n: [6], b: 0.35, v: 0.76 },
        { n: [5], b: 0.35, v: 0.78 },
        { n: [3], b: 0.45, v: 0.72 },
        { n: [0, 2, 3, 5], b: 1.5, s: 44, v: 0.9, bass: true },
        { n: [4, 6], b: 1.0, s: 28, v: 0.78 },

        // 高潮展开：宽音域四音立柱和弦
        { n: [0, 3, 5, 7], b: 1.5, s: 40, v: 0.98, bass: true },
        { n: [6], b: 0.5, v: 0.8 },
        { n: [1, 4, 7], b: 1.0, s: 34, v: 0.88 },
        { n: [5], b: 0.5, v: 0.78 },
        { n: [6], b: 0.5, v: 0.82 },
        { n: [2, 4, 6], b: 1.0, s: 32, v: 0.85 },
        { n: [3, 5], b: 1.0, s: 28, v: 0.82 },
        { n: [0, 2, 4], b: 1.0, s: 36, v: 0.78, bass: true },

        // 尾声收束：下行拂弦归于宫音
        { n: [7, 5, 3, 0], b: 2.0, s: -46, v: 0.86, bass: true },
        { n: [1, 3], b: 1.0, s: 32, v: 0.7 },
        { n: [0, 3, 5], b: 2.5, s: 58, v: 0.9, bass: true },
      ],
    },

    yangguan: {
      title: '阳关叠 · 鸣沙',
      desc: '苍茫三叠意境 · 空灵纯五度和声、慢速逆向拂弦与大漠留白',
      bpm: 64,
      events: [
        // 远望：纯五度低鸣与长音留白
        { n: [0, 3], b: 2.2, s: 55, v: 0.88, bass: true },
        { n: [4], b: 0.6, v: 0.7 },
        { n: [5], b: 1.2, v: 0.84 },
        { n: [3, 6], b: 1.8, s: 44, v: 0.82 },
        { n: [5], b: 0.6, v: 0.74 },
        { n: [4], b: 0.6, v: 0.72 },
        { n: [1, 3], b: 2.0, s: 48, v: 0.78, bass: true },

        // 一叠：高音叹息与下拂和弦
        { n: [2, 5, 7], b: 1.6, s: 48, v: 0.9, bass: true },
        { n: [6], b: 0.6, v: 0.78 },
        { n: [5], b: 0.8, v: 0.82 },
        { n: [6, 4, 1], b: 1.8, s: -52, v: 0.8 },
        { n: [3], b: 0.6, v: 0.68 },
        { n: [2], b: 0.6, v: 0.7 },
        { n: [0, 2, 5], b: 2.0, s: 50, v: 0.86, bass: true },

        // 二叠：大漠风回、双音跌宕
        { n: [3, 5], b: 1.0, s: 28, v: 0.84 },
        { n: [4, 6], b: 1.0, s: 28, v: 0.88 },
        { n: [5, 7], b: 1.5, s: 32, v: 0.94 },
        { n: [6], b: 0.5, v: 0.78 },
        { n: [3, 5], b: 1.0, s: 30, v: 0.82 },
        { n: [1, 4], b: 1.0, s: 34, v: 0.78 },
        { n: [0, 3, 6], b: 2.2, s: 56, v: 0.88, bass: true },

        // 三叠：余韵渐远
        { n: [5, 3, 2, 0], b: 1.8, s: -54, v: 0.78 },
        { n: [1], b: 0.7, v: 0.65 },
        { n: [2], b: 0.7, v: 0.68 },
        { n: [0, 3], b: 1.6, s: 45, v: 0.8, bass: true },
        { n: [5], b: 1.0, v: 0.72 },
        { n: [0, 3, 5], b: 2.8, s: 68, v: 0.84, bass: true },
      ],
    },

    yuequan: {
      title: '月泉照 · 疏影',
      desc: '敦煌箜篌流水琶音 · 低音双和声托举高音连绵织体，适配静心阅读',
      bpm: 86,
      events: [
        // 织体 A：D 宫流动琶音
        { n: [0, 3], b: 0.75, s: 22, v: 0.78, bass: true },
        { n: [5], b: 0.5, v: 0.74 },
        { n: [7], b: 0.5, v: 0.82 },
        { n: [6], b: 0.5, v: 0.72 },
        { n: [2, 5], b: 0.75, s: 22, v: 0.8 },
        { n: [3], b: 0.5, v: 0.66 },
        { n: [5], b: 0.5, v: 0.74 },

        // 织体 B：羽调温柔转折
        { n: [1, 4], b: 0.75, s: 24, v: 0.78, bass: true },
        { n: [6], b: 0.5, v: 0.76 },
        { n: [5], b: 0.5, v: 0.72 },
        { n: [4], b: 0.5, v: 0.7 },
        { n: [2, 4, 7], b: 1.0, s: 32, v: 0.86 },
        { n: [6], b: 0.5, v: 0.74 },
        { n: [5], b: 0.5, v: 0.76 },

        // 织体 C：交错和弦波浪
        { n: [0, 2, 5], b: 0.75, s: 26, v: 0.84, bass: true },
        { n: [3], b: 0.45, v: 0.68 },
        { n: [5], b: 0.45, v: 0.74 },
        { n: [6], b: 0.45, v: 0.78 },
        { n: [1, 3, 6], b: 0.9, s: 28, v: 0.84 },
        { n: [7], b: 0.5, v: 0.86 },
        { n: [5], b: 0.5, v: 0.76 },

        // 织体 D：月影摇曳双音下行
        { n: [4, 7], b: 0.75, s: 24, v: 0.86 },
        { n: [3, 6], b: 0.75, s: 24, v: 0.82 },
        { n: [2, 5], b: 0.75, s: 24, v: 0.8 },
        { n: [1, 4], b: 0.75, s: 24, v: 0.76 },
        { n: [0, 3, 5, 7], b: 1.5, s: 38, v: 0.92, bass: true },
        { n: [6], b: 0.5, v: 0.72 },
        { n: [5], b: 0.5, v: 0.74 },
        { n: [3], b: 0.5, v: 0.68 },

        // 归于澄明
        { n: [0, 2, 3, 5], b: 2.0, s: 46, v: 0.84, bass: true },
      ],
    },

    jihu: {
      title: '急胡相问 · 破阵',
      desc: '取意敦煌《琵琶谱·急胡相问》 · 铿锵扫弦和弦、八度跳进与轮指快板',
      bpm: 112,
      events: [
        // 铿锵起势：切分重音扫弦
        { n: [0, 3, 5], b: 0.75, s: 18, v: 0.96, bass: true },
        { n: [5], b: 0.25, v: 0.76 },
        { n: [0, 3, 5], b: 0.5, s: 16, v: 0.92, bass: true },
        { n: [6], b: 0.5, v: 0.84 },
        { n: [1, 4, 7], b: 0.75, s: 20, v: 0.94 },
        { n: [6], b: 0.25, v: 0.78 },
        { n: [3, 5], b: 1.0, s: 18, v: 0.9 },

        // 急板跑句与八度呼应
        { n: [0, 5], b: 0.5, s: 12, v: 0.9, bass: true },
        { n: [2], b: 0.25, v: 0.76 },
        { n: [3], b: 0.25, v: 0.8 },
        { n: [1, 6], b: 0.5, s: 12, v: 0.9 },
        { n: [4], b: 0.25, v: 0.78 },
        { n: [5], b: 0.25, v: 0.82 },
        { n: [2, 7], b: 0.5, s: 14, v: 0.95 },
        { n: [6], b: 0.25, v: 0.82 },
        { n: [5], b: 0.25, v: 0.84 },
        { n: [3, 5, 7], b: 1.0, s: 22, v: 0.96 },

        // 丝路问答：低高交替对答
        { n: [0, 2, 3], b: 0.5, s: 16, v: 0.88, bass: true },
        { n: [5, 7], b: 0.5, s: 14, v: 0.9 },
        { n: [1, 3, 4], b: 0.5, s: 16, v: 0.86 },
        { n: [4, 6], b: 0.5, s: 14, v: 0.88 },
        { n: [0, 3, 5, 7], b: 0.75, s: 22, v: 1.0, bass: true },
        { n: [6], b: 0.25, v: 0.8 },
        { n: [5], b: 0.5, v: 0.84 },
        { n: [3], b: 0.5, v: 0.82 },

        // 轮指急扫冲顶
        { n: [2], b: 0.25, v: 0.78 },
        { n: [3], b: 0.25, v: 0.82 },
        { n: [4], b: 0.25, v: 0.85 },
        { n: [5], b: 0.25, v: 0.88 },
        { n: [6], b: 0.25, v: 0.9 },
        { n: [7], b: 0.25, v: 0.94 },
        { n: [7, 5, 3, 0], b: 1.0, s: -22, v: 0.98, bass: true },
        { n: [1, 4, 6], b: 0.5, s: 18, v: 0.9 },
        { n: [0, 3, 5, 7], b: 2.0, s: 28, v: 1.0, bass: true },
      ],
    },
  };

  const creviceBtns = Array.from(document.querySelectorAll('.harp-crevice'));
  const autoSlitsBtn = document.getElementById('slits-auto-btn');
  const autoSlitsText = document.getElementById('slits-auto-text');
  const repertoireRow = document.getElementById('repertoire-row');
  const slitsStatusLabel = document.getElementById('slits-status-label');

  let activePieceKey = 'qingbei';
  let autoPlaying = false;
  let autoStepIdx = 0;
  let autoNextTimer = null;
  let activeStrumTimeouts = [];
  let isStrumming = false;
  let lastStrumIdx = -1;

  function strikeSlit(noteIdx, silent = false, opts = {}) {
    const keyEl = creviceBtns[noteIdx];
    if (!keyEl) return;
    const vel = opts.vel ?? 1.0;
    if (!silent) {
      const pan = (noteIdx / 7 - 0.5) * 1.15;
      triggerPluck(PENTATONIC_HZ[noteIdx], null, 0.26 * vel, {
        bass: Boolean(opts.bass),
        decay: opts.decay ?? 2.6,
        bright: 0.85 + vel * 0.25,
        pan,
      });
    }
    slitEnergies[noteIdx] = Math.max(slitEnergies[noteIdx], Math.min(1.0, 0.65 + vel * 0.35));

    if (!opts.skipRipple && studioGL && dialog.open && activeTab === 'slits') {
      studioGL.triggerRipple(CREVICE_X[noteIdx], 0.52);
    }
    if (!opts.skipRipple && window.__SUKU_GL__) {
      window.__SUKU_GL__.triggerRipple(0.15 + (noteIdx / 7) * 0.7, 0.55);
    }

    keyEl.classList.add('is-lit');
    clearTimeout(keyEl._litTimeout);
    keyEl._litTimeout = setTimeout(() => keyEl.classList.remove('is-lit'), 480);
  }

  function playScoreEvent(ev, silent = false) {
    const notes = ev.n || [];
    const strum = ev.s || 0;
    const vel = ev.v ?? 0.85;
    const chordAtten = notes.length > 2 ? 0.78 : notes.length === 2 ? 0.88 : 1.0;
    const ordered = strum < 0 ? [...notes] : [...notes];
    const stepMs = Math.abs(strum);

    ordered.forEach((noteIdx, k) => {
      const delay = k * stepMs;
      const fire = () => {
        const isRoot = k === 0 && Boolean(ev.bass);
        const isMainRipple = k === Math.floor(ordered.length / 2);
        strikeSlit(noteIdx, silent, {
          vel: vel * chordAtten * (k === ordered.length - 1 ? 1.04 : 0.94),
          bass: isRoot,
          decay: ev.b >= 1.5 ? 3.2 : 2.3,
          skipRipple: !isMainRipple,
        });
      };
      if (delay <= 1) {
        fire();
      } else {
        const tid = setTimeout(fire, delay);
        activeStrumTimeouts.push(tid);
      }
    });
  }

  function clearAutoTimers() {
    if (autoNextTimer) {
      clearTimeout(autoNextTimer);
      autoNextTimer = null;
    }
    activeStrumTimeouts.forEach((tid) => clearTimeout(tid));
    activeStrumTimeouts = [];
  }

  function stopAutoPlay() {
    autoPlaying = false;
    clearAutoTimers();
    if (autoSlitsText) autoSlitsText.textContent = '自动漫游演奏';
    autoSlitsBtn.classList.remove('is-active');
    if (slitsStatusLabel) {
      slitsStatusLabel.textContent = '点击、划过纸缝或按键盘 A - K 拨响五音 · 择一古谱开启和弦漫游演奏';
    }
  }

  function scheduleNextScoreEvent() {
    if (!autoPlaying) return;
    const piece = REPERTOIRE[activePieceKey] || REPERTOIRE.qingbei;
    const ev = piece.events[autoStepIdx % piece.events.length];
    autoStepIdx = (autoStepIdx + 1) % piece.events.length;

    playScoreEvent(ev, false);

    const beatMs = 60000 / piece.bpm;
    const rubato = (Math.random() - 0.5) * 18;
    const waitMs = Math.max(120, Math.round(ev.b * beatMs + rubato));
    autoNextTimer = setTimeout(scheduleNextScoreEvent, waitMs);
  }

  function startAutoPlay(pieceKey = activePieceKey) {
    activePieceKey = pieceKey;
    clearAutoTimers();
    autoPlaying = true;
    autoStepIdx = 0;

    const piece = REPERTOIRE[activePieceKey] || REPERTOIRE.qingbei;
    if (autoSlitsText) autoSlitsText.textContent = '暂停演奏';
    autoSlitsBtn.classList.add('is-active');
    if (slitsStatusLabel) {
      slitsStatusLabel.textContent = `正在演奏《${piece.title}》 · ${piece.desc}`;
    }
    if (repertoireRow) {
      repertoireRow.querySelectorAll('.f-preset').forEach((b) => {
        b.classList.toggle('is-active', b.dataset.piece === activePieceKey);
      });
    }
    scheduleNextScoreEvent();
  }

  creviceBtns.forEach((btn) => {
    const idx = Number(btn.dataset.note);
    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      isStrumming = true;
      lastStrumIdx = idx;
      strikeSlit(idx);
    });
    btn.addEventListener('pointerenter', (e) => {
      if ((isStrumming || e.buttons === 1) && lastStrumIdx !== idx) {
        lastStrumIdx = idx;
        strikeSlit(idx);
      }
    });
  });

  window.addEventListener('pointerup', () => {
    isStrumming = false;
    lastStrumIdx = -1;
  });

  window.addEventListener('keydown', (e) => {
    if (!dialog.open) return;
    if (document.activeElement && document.activeElement.tagName === 'INPUT') return;
    if (activeTab !== 'slits') return;
    const k = e.key.toLowerCase();
    const target = creviceBtns.find((b) => b.dataset.key === k);
    if (target) strikeSlit(Number(target.dataset.note));
  });

  if (repertoireRow) {
    repertoireRow.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-piece]');
      if (!btn) return;
      const key = btn.dataset.piece;
      if (!REPERTOIRE[key]) return;
      startAutoPlay(key);
    });
  }

  autoSlitsBtn.addEventListener('click', () => {
    if (autoPlaying) {
      stopAutoPlay();
    } else {
      startAutoPlay(activePieceKey);
    }
  });

  dialog.addEventListener('close', () => {
    stopStudioLoop();
    stopAutoPlay();
  });

  // =========================================================================
  // Master WebGL2 Render Tick for Active Studio Chamber
  // =========================================================================
  function renderStudioFrame(nowMs) {
    if (!studioGL || !studioGL.ready) return;

    // Smooth pointer, alcove light levels, and accent hue interpolation
    pointerSmooth.x += (pointerTarget.x - pointerSmooth.x) * 0.08;
    pointerSmooth.y += (pointerTarget.y - pointerSmooth.y) * 0.08;

    for (let i = 0; i < 5; i++) {
      const target = levels[CHANNEL_ORDER[i]] / 100;
      displayLevels[i] += (target - displayLevels[i]) * 0.14;
    }
    for (let c = 0; c < 3; c++) {
      currentAccent[c] += (targetAccent[c] - currentAccent[c]) * 0.14;
    }
    for (let i = 0; i < 8; i++) {
      slitEnergies[i] *= 0.945;
      if (slitEnergies[i] < 0.002) slitEnergies[i] = 0;
    }

    const modeMap = { mixer: 0, timer: 1, slits: 2, about: 3 };
    const mode = modeMap[activeTab] ?? 0;

    // Sundial beam starts visibly angled at 0.18 when idle, sweeps 0.18 -> 0.96 as session progresses
    const rawTimerProg = 1 - remainingSeconds / Math.max(1, totalSeconds);
    const visualTimerProg = timerRunning || rawTimerProg > 0 ? 0.12 + rawTimerProg * 0.84 : 0.22;

    studioGL.render({
      texKey: activeTab,
      mode,
      time: nowMs * 0.001,
      px: pointerSmooth.x,
      py: pointerSmooth.y,
      audio: getAudioAmplitude(),
      accent: currentAccent,
      levels: displayLevels,
      hoverSlot,
      timerProg: visualTimerProg,
      timerActive: timerRunning ? 1.0 : 0.0,
      slits: slitEnergies,
    });
  }

  window.__SUKU_STUDIO__ = {
    openChamber,
    strikeSlit,
    setLevelsImmediate: () => {
      for (let i = 0; i < 5; i++) displayLevels[i] = levels[CHANNEL_ORDER[i]] / 100;
      renderStudioFrame(performance.now());
    },
  };
})();
