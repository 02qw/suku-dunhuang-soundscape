(() => {
  'use strict';

  /**
   * 素窟 Full-Screen Studio WebGL2 / GLSL Chamber Renderer
   * Powers 4 physical paper-architecture museum chambers (100% rigid-plane optics, zero UV distortion):
   * - Mode 0 (mixer): 5 carved matte-white paper alcoves filled with rising volumetric light columns
   * - Mode 1 (timer): Tadao Ando sundial wall with real-time traversing volumetric sunbeam & dust
   * - Mode 2 (slits): 8 knife-cut paper harp crevices erupting with lapis volumetric bevel light & ripples
   * - Mode 3 (about): Serene matte archival plaster curatorial gallery wall with skylight & dust motes
   */

  const VERT_SRC = `
    attribute vec2 aPos;
    varying vec2 vUv;
    void main() {
      vUv = aPos * 0.5 + 0.5;
      vUv.y = 1.0 - vUv.y;
      gl_Position = vec4(aPos, 0.0, 1.0);
    }
  `;

  const FRAG_SRC = `
    precision highp float;
    varying vec2 vUv;

    uniform sampler2D uTex;
    uniform vec2 uTexel;
    uniform vec2 uViewport;
    uniform int uMode;          // 0 = mixer, 1 = timer, 2 = slits, 3 = about
    uniform float uTime;
    uniform vec2 uPointer;      // [-1..1]
    uniform float uAudio;       // [0..1]
    uniform vec3 uAccent;       // primary light color (lapis or warm amber)

    // Mode 0: 5 carved alcove levels [0..1]
    uniform float uLevels[5];
    uniform float uHoverSlot;   // -1 or 0..4

    // Mode 1: sundial focus progress [0..1]
    uniform float uTimerProg;
    uniform float uTimerActive;

    // Mode 2: 8 harp crevice energies [0..1]
    uniform float uSlits[8];

    // Optical-only acoustic light ring
    uniform vec2 uRippleOrigin;
    uniform float uRippleAge;

    vec2 coverUv(vec2 uv) {
      float viewAspect = uViewport.x / max(uViewport.y, 1.0);
      float imgAspect = 16.0 / 9.0;
      vec2 s = uv - 0.5;
      if (viewAspect > imgAspect) {
        s.y *= imgAspect / viewAspect;
      } else {
        s.x *= viewAspect / imgAspect;
      }
      return s + 0.5;
    }

    float luma(vec3 c) {
      return dot(c, vec3(0.299, 0.587, 0.114));
    }

    float hash(vec2 p) {
      p = fract(p * vec2(123.34, 456.21));
      p += dot(p, p + 45.32);
      return fract(p.x * p.y);
    }

    float vnoise(vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      float a = hash(i);
      float b = hash(i + vec2(1.0, 0.0));
      float c = hash(i + vec2(0.0, 1.0));
      float d = hash(i + vec2(1.0, 1.0));
      return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
    }

    void main() {
      vec2 stageUv = coverUv(vUv);

      // =====================================================================
      // MODE 3: SERENE TADAO ANDO CURATORIAL GALLERY WALL ("关于 · 策展理念")
      // =====================================================================
      if (uMode == 3) {
        float diag = clamp(0.75 - (stageUv.x * 0.32 + stageUv.y * 0.28), 0.0, 1.0);
        vec3 col = mix(vec3(0.895, 0.888, 0.872), vec3(0.952, 0.946, 0.932), diag);

        float g1 = vnoise(stageUv * vec2(44.0, 26.0));
        float g2 = vnoise(stageUv * vec2(150.0, 86.0));
        col *= 0.986 + 0.018 * g1 + 0.010 * g2;

        float leftReveal = smoothstep(0.055, 0.0, stageUv.x);
        float rightReveal = smoothstep(0.945, 1.0, stageUv.x);
        col *= 1.0 - (leftReveal * 0.08 + rightReveal * 0.10);

        float beamAxis = (stageUv.x * 0.72 + stageUv.y * 0.58) + uPointer.x * 0.02;
        float shaft = exp(-pow((beamAxis - 0.86) * 3.8, 2.0)) * (0.85 + 0.15 * sin(uTime * 0.55));
        float upperMask = smoothstep(0.95, 0.15, stageUv.y);
        vec3 skylightCol = vec3(0.18, 0.44, 0.86);
        vec3 litWall = col * mix(vec3(1.0), skylightCol * 1.25, 0.36) + skylightCol * 0.10;
        col = mix(col, litWall, clamp(shaft * upperMask * 0.34, 0.0, 0.34));

        float dust = 0.0;
        for (int i = 0; i < 14; i++) {
          float fi = float(i);
          vec2 seed = vec2(fi * 17.7, fi * 9.3);
          vec2 pos = vec2(
            fract(hash(seed) + uTime * 0.0032),
            fract(hash(seed + 4.0) - uTime * 0.0024)
          );
          float r = length((stageUv - pos) * vec2(1.77, 1.0));
          dust += smoothstep(0.0042, 0.0008, r);
        }
        col += vec3(0.86, 0.92, 1.0) * (dust * clamp(shaft * 2.2, 0.0, 1.0) * 0.18);

        float grain = (hash(vUv * uViewport * 0.5 + fract(uTime * 0.31)) - 0.5) * 0.011;
        col += vec3(grain);
        gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
        return;
      }

      // Optical-only acoustic pressure ring (zero UV warping so carved paper edges stay razor-crisp)
      float rippleGlow = 0.0;
      if (uRippleAge < 2.6) {
        float aspect = uViewport.x / max(uViewport.y, 1.0);
        vec2 diff = (stageUv - uRippleOrigin) * vec2(aspect, 1.0);
        float dist = length(diff);
        float rad = uRippleAge * 0.58;
        float ring = exp(-pow((dist - rad) * 20.0, 2.0));
        float decay = max(0.0, 1.0 - uRippleAge / 2.6);
        rippleGlow = ring * decay;
      }

      // 100% rigid-plane sampling (zero luminance pixel-warping, zero bevel tearing)
      vec2 uv = clamp(stageUv, 0.0, 1.0);
      vec3 col = texture2D(uTex, uv).rgb;

      // Clamped archival paper micro-normal (gentle gallery raking light without edge haloing)
      vec2 eps = uTexel * 1.5;
      float lL = luma(texture2D(uTex, clamp(uv - vec2(eps.x, 0.0), 0.0, 1.0)).rgb);
      float lR = luma(texture2D(uTex, clamp(uv + vec2(eps.x, 0.0), 0.0, 1.0)).rgb);
      float lU = luma(texture2D(uTex, clamp(uv - vec2(0.0, eps.y), 0.0, 1.0)).rgb);
      float lD = luma(texture2D(uTex, clamp(uv + vec2(0.0, eps.y), 0.0, 1.0)).rgb);
      float gx = clamp((lL - lR) * 1.6, -0.22, 0.22);
      float gy = clamp((lU - lD) * 1.6, -0.22, 0.22);
      vec3 normal = normalize(vec3(gx, gy, 1.0));

      vec2 lPos = vec2(0.5 + uPointer.x * 0.28, 0.42 + uPointer.y * 0.22);
      vec3 lDir = normalize(vec3(lPos - stageUv, 0.58));
      float ndl = max(dot(normal, lDir), 0.0);
      col *= 0.975 + 0.04 * ndl;

      // =====================================================================
      // MODE 0: 5 PHYSICAL CARVED PAPER ALCOVES (Volumetric Rising Light Columns)
      // =====================================================================
      if (uMode == 0) {
        float yTop = 0.268;
        float yBot = 0.730;
        float slotHalfW = 0.036;

        for (int i = 0; i < 5; i++) {
          float fi = float(i);
          float cx = 0.228 + fi * 0.137;
          float lv = uLevels[i];
          float fillY = mix(yBot, yTop, lv);

          float wave = sin(stageUv.x * 95.0 + uTime * (2.2 + fi * 0.35) + fi) * (0.0028 + uAudio * 0.0075);
          float surfaceY = fillY + wave;

          float dx = abs(stageUv.x - cx);
          float inX = smoothstep(slotHalfW + 0.009, slotHalfW - 0.008, dx);
          float inYRange = smoothstep(yTop - 0.006, yTop + 0.012, stageUv.y) * smoothstep(yBot + 0.008, yBot - 0.008, stageUv.y);
          float belowFill = smoothstep(surfaceY - 0.014, surfaceY + 0.014, stageUv.y);

          float coreFill = inX * inYRange * belowFill * (0.36 + lv * 0.54 + uAudio * 0.16);
          float verticalGrad = clamp((stageUv.y - surfaceY) / max(0.05, yBot - surfaceY), 0.0, 1.0);
          vec3 colTint = mix(uAccent * 1.12, uAccent * 0.68, verticalGrad * 0.62);

          float meniscus = inX * inYRange * exp(-pow((stageUv.y - surfaceY) * 165.0, 2.0)) * step(0.015, lv);
          vec3 meniscusCol = mix(uAccent * 1.25, vec3(0.95, 0.97, 1.0), 0.42);

          float spillX = exp(-pow(dx * 17.0, 2.0));
          float spillY = smoothstep(yTop - 0.06, yTop + 0.04, stageUv.y) * smoothstep(yBot + 0.06, yBot - 0.04, stageUv.y) * smoothstep(surfaceY - 0.07, surfaceY + 0.05, stageUv.y);
          float hoverBoost = (abs(uHoverSlot - fi) < 0.3) ? 1.32 : 1.0;
          float bevelSpill = spillX * spillY * lv * (0.18 + ndl * 0.12) * hoverBoost;

          vec3 projected = col * mix(vec3(1.0), colTint * 1.18, 0.82) + colTint * 0.22;
          col = mix(col, projected, clamp(coreFill, 0.0, 0.88));
          vec3 spillCol = col * mix(vec3(1.0), uAccent * 1.15, 0.55) + uAccent * 0.14;
          col = mix(col, spillCol, clamp(bevelSpill * 0.68, 0.0, 0.45));
          col = mix(col, meniscusCol, clamp(meniscus * (0.72 + uAudio * 0.25), 0.0, 0.9));
        }
      }

      // =====================================================================
      // MODE 1: TADAO ANDO SUNDIAL WALL (Real-Time Traversing Volumetric Beam)
      // =====================================================================
      if (uMode == 1) {
        vec3 dawnCol = vec3(0.14, 0.40, 0.84);
        vec3 duskCol = vec3(0.82, 0.48, 0.18);
        vec3 sunCol = mix(dawnCol, duskCol, smoothstep(0.32, 0.96, uTimerProg));

        float beamX = mix(0.24, 0.78, uTimerProg) + uPointer.x * 0.022;
        float slant = stageUv.x - (stageUv.y - 0.22) * 0.32;
        float dBeam = abs(slant - beamX);
        float beamCore = smoothstep(0.085, 0.028, dBeam);
        float beamPenumbra = exp(-pow(dBeam * 7.2, 2.0)) * 0.48;
        float wallMask = smoothstep(0.02, 0.10, stageUv.y) * smoothstep(0.86, 0.70, stageUv.y);
        float breath = 0.90 + 0.10 * sin(uTime * 0.75) + uAudio * 0.20;
        float shaft = (beamCore * 0.78 + beamPenumbra) * wallMask * breath * (0.78 + uTimerActive * 0.22);

        vec3 sunDir = normalize(vec3(beamX - stageUv.x - 0.14, -0.35, 0.42));
        float sunNdl = max(dot(normal, sunDir), 0.0);

        float archDist = length((stageUv - vec2(0.54, 0.54)) * vec2(1.5, 1.0));
        float archGlow = exp(-archDist * 6.0) * (0.28 + uAudio * 0.28 + uTimerActive * 0.18);

        float dust = 0.0;
        for (int i = 0; i < 16; i++) {
          float fi = float(i);
          vec2 seed = vec2(fi * 19.1, fi * 7.3);
          vec2 pos = vec2(
            fract(hash(seed) + uTime * 0.004),
            fract(hash(seed + 3.0) - uTime * 0.003)
          );
          float r = length((stageUv - pos) * vec2(1.77, 1.0));
          dust += smoothstep(0.0045, 0.0008, r);
        }
        dust *= clamp(beamCore * 1.5, 0.0, 1.0) * 0.26;

        vec3 litWall = col * mix(vec3(1.0), sunCol * 1.25, 0.64) + sunCol * (0.16 + sunNdl * 0.10);
        col = mix(col, litWall, clamp(shaft * 0.68, 0.0, 0.68));
        col = mix(col, col * 0.82 + sunCol * 0.42, clamp(archGlow * 0.55, 0.0, 0.52));
        col += mix(sunCol, vec3(0.96), 0.45) * dust;
      }

      // =====================================================================
      // MODE 2: 8 KNIFE-CUT PAPER HARP CREVICES (Original Minimalist Light Slits)
      // =====================================================================
      if (uMode == 2) {
        float y0 = 0.264;
        float y1 = 0.784;
        float inY = smoothstep(y0 - 0.018, y0 + 0.016, stageUv.y) * smoothstep(y1 + 0.018, y1 - 0.016, stageUv.y);
        float verticalProfile = sin(clamp((stageUv.y - y0) / (y1 - y0), 0.0, 1.0) * 3.14159);
        vec3 harpLapis = vec3(0.15, 0.44, 0.90);

        float cxArr[8];
        cxArr[0] = 0.2088;
        cxArr[1] = 0.2902;
        cxArr[2] = 0.3732;
        cxArr[3] = 0.4559;
        cxArr[4] = 0.5373;
        cxArr[5] = 0.6189;
        cxArr[6] = 0.7025;
        cxArr[7] = 0.7850;

        for (int i = 0; i < 8; i++) {
          float e = uSlits[i];
          float dx = abs(stageUv.x - cxArr[i]);
          float pilot = exp(-pow(dx * 240.0, 2.0)) * inY * verticalProfile * (0.34 + 0.12 * sin(uTime * 1.4 + float(i) * 0.7));
          float core = exp(-pow(dx * 165.0, 2.0)) * inY * (0.35 + 0.65 * verticalProfile) * e;
          float bevelTint = exp(-pow(dx * 46.0, 2.0)) * inY * (0.45 + 0.55 * verticalProfile) * e;
          float softHalo = exp(-pow(dx * 22.0, 2.0)) * inY * verticalProfile * e * 0.42;

          vec3 tintedBevel = col * mix(vec3(1.0), harpLapis * 1.25, 0.85) + harpLapis * 0.24;
          col = mix(col, tintedBevel, clamp(bevelTint * 0.86 + softHalo * 0.48, 0.0, 0.88));
          col = mix(col, mix(harpLapis, vec3(0.84, 0.93, 1.0), 0.55), clamp(core * 0.95 + pilot * 0.65, 0.0, 0.95));
        }
      }

      // Delicate chromatic shockwave pressure ring + subtle archival paper grain
      vec3 rippleTint = (uMode == 2) ? vec3(0.15, 0.44, 0.90) : uAccent;
      vec3 ringCol = col * mix(vec3(1.0), rippleTint * 1.2, 0.48) + rippleTint * 0.12;
      col = mix(col, ringCol, clamp(rippleGlow * 0.34, 0.0, 0.34));
      float grain = (hash(vUv * uViewport * 0.5 + fract(uTime * 0.31)) - 0.5) * 0.015;
      col += vec3(grain);

      gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }
  `;

  function compile(gl, type, src) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      console.error('Studio shader compile error:', gl.getShaderInfoLog(sh));
      return null;
    }
    return sh;
  }

  class SukuStudioGL {
    constructor(canvas) {
      this.canvas = canvas;
      const glOpts = {
        alpha: false,
        antialias: true,
        preserveDrawingBuffer: true,
        failIfMajorPerformanceCaveat: false,
        powerPreference: 'high-performance',
      };
      this.gl =
        canvas.getContext('webgl2', glOpts) ||
        canvas.getContext('webgl', glOpts) ||
        canvas.getContext('experimental-webgl', glOpts);
      this.ready = false;
      this.textures = new Map();
      this.rippleOrigin = [0.5, 0.5];
      this.rippleStart = -10;

      if (!this.gl) return;
      const gl = this.gl;
      const vs = compile(gl, gl.VERTEX_SHADER, VERT_SRC);
      const fs = compile(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
      if (!vs || !fs) return;

      this.prog = gl.createProgram();
      gl.attachShader(this.prog, vs);
      gl.attachShader(this.prog, fs);
      gl.linkProgram(this.prog);
      if (!gl.getProgramParameter(this.prog, gl.LINK_STATUS)) {
        console.error('Studio program link error:', gl.getProgramInfoLog(this.prog));
        return;
      }

      this.quad = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);

      const loc = (n) => gl.getUniformLocation(this.prog, n);
      this.L = {
        aPos: gl.getAttribLocation(this.prog, 'aPos'),
        uTex: loc('uTex'),
        uTexel: loc('uTexel'),
        uViewport: loc('uViewport'),
        uMode: loc('uMode'),
        uTime: loc('uTime'),
        uPointer: loc('uPointer'),
        uAudio: loc('uAudio'),
        uAccent: loc('uAccent'),
        uLevels: loc('uLevels'),
        uHoverSlot: loc('uHoverSlot'),
        uTimerProg: loc('uTimerProg'),
        uTimerActive: loc('uTimerActive'),
        uSlits: loc('uSlits'),
        uRippleOrigin: loc('uRippleOrigin'),
        uRippleAge: loc('uRippleAge'),
      };
      this.ready = true;
      this.resize();
    }

    resize() {
      if (!this.ready) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(1, Math.round(window.innerWidth * dpr));
      const h = Math.max(1, Math.round(window.innerHeight * dpr));
      if (this.canvas.width !== w || this.canvas.height !== h) {
        this.canvas.width = w;
        this.canvas.height = h;
      }
      this.gl.viewport(0, 0, w, h);
    }

    uploadImage(key, img) {
      if (!this.ready || !img || !img.complete || img.naturalWidth === 0) return;
      if (this.textures.has(key)) return;
      const gl = this.gl;
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      this.textures.set(key, { tex, w: img.naturalWidth, h: img.naturalHeight });
    }

    triggerRipple(nx, ny) {
      this.rippleOrigin = [nx, ny];
      this.rippleStart = performance.now() * 0.001;
    }

    render(state) {
      if (!this.ready) return;
      const entry = this.textures.get(state.texKey) || this.textures.get('mixer');
      if (!entry) return;
      const gl = this.gl;
      const L = this.L;

      gl.useProgram(this.prog);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
      gl.enableVertexAttribArray(L.aPos);
      gl.vertexAttribPointer(L.aPos, 2, gl.FLOAT, false, 0, 0);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, entry.tex);
      gl.uniform1i(L.uTex, 0);
      gl.uniform2f(L.uTexel, 1.0 / entry.w, 1.0 / entry.h);
      gl.uniform2f(L.uViewport, this.canvas.width, this.canvas.height);
      gl.uniform1i(L.uMode, state.mode);
      gl.uniform1f(L.uTime, state.time);
      gl.uniform2f(L.uPointer, state.px, state.py);
      gl.uniform1f(L.uAudio, state.audio);
      gl.uniform3f(L.uAccent, state.accent[0], state.accent[1], state.accent[2]);
      gl.uniform1fv(L.uLevels, state.levels);
      gl.uniform1f(L.uHoverSlot, state.hoverSlot);
      gl.uniform1f(L.uTimerProg, state.timerProg);
      gl.uniform1f(L.uTimerActive, state.timerActive);
      gl.uniform1fv(L.uSlits, state.slits);
      gl.uniform2f(L.uRippleOrigin, this.rippleOrigin[0], this.rippleOrigin[1]);
      const age = state.time - this.rippleStart;
      gl.uniform1f(L.uRippleAge, age >= 0 ? age : 99.0);

      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }
  }

  window.SukuStudioGL = SukuStudioGL;
})();
