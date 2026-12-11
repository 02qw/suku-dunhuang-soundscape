(() => {
  'use strict';

  /**
   * 素窟 WebGL2 / WebGL1 Architectural Paper-Diorama Shader Stage
   * Designed specifically to harmonize with seedream-parallax multi-plane 2.5D cutouts:
   * - 100% rigid-plane UV integrity (zero luminance pixel-warping, zero edge tearing)
   * - Real-time inter-plane soft directional cast shadows using native RGBA silhouettes
   * - True volumetric light & dust sandwich between mid and near paper planes
   * - Optical-only archival paper lighting & luminous acoustic ripples (never bends paper geometry)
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

  // Rigid-plane architectural paper shader (zero UV distortion, gentle gallery spotlight + optical ripple)
  const LAYER_FRAG_SRC = `
    precision highp float;
    varying vec2 vUv;

    uniform sampler2D uTex;
    uniform vec2 uTexel;
    uniform vec2 uViewport;
    uniform vec2 uTranslate;   // rigid plane normalized offset
    uniform float uScale;      // rigid plane uniform scale
    uniform vec4 uClipInset;   // top, right, bottom, left in [0..1]
    uniform float uOpacity;
    uniform vec2 uPointer;     // [-1..1] gallery light angle
    uniform vec3 uLightColor;  // monochromatic gallery beam RGB
    uniform float uLightBoost; // subtle directional light response
    uniform float uBlur;       // plane-level optical depth-of-field [0..1]
    uniform float uTime;
    uniform float uAudio;      // [0..1] live Web Audio amplitude
    uniform vec2 uRippleOrigin;// [0..1]
    uniform float uRippleAge;  // seconds since ripple trigger (>4.0 = inactive)

    vec2 coverUv(vec2 uv) {
      float viewAspect = uViewport.x / max(uViewport.y, 1.0);
      float imgAspect = 16.0 / 9.0;
      vec2 scaled = uv - 0.5;
      if (viewAspect > imgAspect) {
        scaled.y *= imgAspect / viewAspect;
      } else {
        scaled.x *= viewAspect / imgAspect;
      }
      return scaled + 0.5;
    }

    vec4 sampleLayer(vec2 uv) {
      if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
        return vec4(0.0);
      }
      if (uBlur <= 0.01) {
        return texture2D(uTex, uv);
      }
      vec2 off = uTexel * (uBlur * 4.5);
      vec4 c = texture2D(uTex, uv) * 0.36;
      c += texture2D(uTex, clamp(uv + vec2(off.x, 0.0), 0.0, 1.0)) * 0.16;
      c += texture2D(uTex, clamp(uv - vec2(off.x, 0.0), 0.0, 1.0)) * 0.16;
      c += texture2D(uTex, clamp(uv + vec2(0.0, off.y), 0.0, 1.0)) * 0.16;
      c += texture2D(uTex, clamp(uv - vec2(0.0, off.y), 0.0, 1.0)) * 0.16;
      return c;
    }

    float luma(vec3 c) {
      return dot(c, vec3(0.299, 0.587, 0.114));
    }

    void main() {
      // Strict clip-path inset in stage space
      vec2 stageUv = coverUv(vUv);
      if (
        stageUv.y < uClipInset.x ||
        stageUv.x > (1.0 - uClipInset.y) ||
        stageUv.y > (1.0 - uClipInset.z) ||
        stageUv.x < uClipInset.w
      ) {
        discard;
      }

      // 100% rigid-plane transform (never tears or bends crisp paper edges)
      vec2 uv = (stageUv - 0.5 - uTranslate) / max(uScale, 0.001) + 0.5;
      vec4 col = sampleLayer(uv);
      if (col.a < 0.004) discard;

      // Clamped micro-grain relief response (clamped so hard geometric creases never halo or jag)
      vec2 eps = uTexel * 1.5;
      float lL = luma(texture2D(uTex, clamp(uv - vec2(eps.x, 0.0), 0.0, 1.0)).rgb);
      float lR = luma(texture2D(uTex, clamp(uv + vec2(eps.x, 0.0), 0.0, 1.0)).rgb);
      float lU = luma(texture2D(uTex, clamp(uv - vec2(0.0, eps.y), 0.0, 1.0)).rgb);
      float lD = luma(texture2D(uTex, clamp(uv + vec2(0.0, eps.y), 0.0, 1.0)).rgb);
      float gx = clamp((lL - lR) * 1.4, -0.18, 0.18);
      float gy = clamp((lU - lD) * 1.4, -0.18, 0.18);
      vec3 normal = normalize(vec3(gx, gy, 1.0));

      // Gentle overhead gallery track-light shifting subtly with pointer + calm breathing
      vec2 lightPos = vec2(0.5 + uPointer.x * 0.28 + sin(uTime * 0.26) * 0.035, 0.36 + uPointer.y * 0.18);
      vec3 lightDir = normalize(vec3(lightPos - vUv, 0.65));
      float ndl = max(dot(normal, lightDir), 0.0);
      float distSpot = length((vUv - lightPos) * vec2(uViewport.x / max(uViewport.y, 1.0), 1.0));
      float spotMask = exp(-distSpot * distSpot * 1.85);

      // Subtle directional light wash across matte cardstock (preserves crisp shadows and highlights)
      vec3 rgb = col.rgb;
      float wash = spotMask * uLightBoost * (0.072 + uAudio * 0.08);
      vec3 tinted = rgb * mix(vec3(1.0), uLightColor * 1.18, 0.42) + uLightColor * 0.16;
      rgb = mix(rgb, tinted, clamp(wash * (0.72 + 0.28 * ndl), 0.0, 0.22));
      rgb *= 0.990 + 0.022 * ndl;

      // Optical-only acoustic light ring (pure light projection on paper, zero geometric warping)
      if (uRippleAge < 3.2) {
        float aspect = uViewport.x / max(uViewport.y, 1.0);
        vec2 diff = (vUv - uRippleOrigin) * vec2(aspect, 1.0);
        float dist = length(diff);
        float radius = uRippleAge * 0.56;
        float band = exp(-pow((dist - radius) * 18.0, 2.0));
        float decay = max(0.0, 1.0 - uRippleAge / 3.2);
        float rippleLight = band * decay;
        vec3 rippleCol = rgb * mix(vec3(1.0), uLightColor * 1.25, 0.55) + uLightColor * 0.16;
        rgb = mix(rgb, rippleCol, clamp(rippleLight * 0.42, 0.0, 0.42));
      }

      gl_FragColor = vec4(clamp(rgb, 0.0, 1.0), col.a * uOpacity);
    }
  `;

  // Inter-plane soft directional cast shadow shader (uses native RGBA cutout silhouette)
  const SHADOW_FRAG_SRC = `
    precision highp float;
    varying vec2 vUv;

    uniform sampler2D uTex;
    uniform vec2 uTexel;
    uniform vec2 uViewport;
    uniform vec2 uTranslate;
    uniform float uScale;
    uniform vec4 uClipInset;
    uniform vec2 uShadowOffset; // directional shadow shift in UV space
    uniform float uShadowAlpha; // subtle gallery shadow opacity

    vec2 coverUv(vec2 uv) {
      float viewAspect = uViewport.x / max(uViewport.y, 1.0);
      float imgAspect = 16.0 / 9.0;
      vec2 scaled = uv - 0.5;
      if (viewAspect > imgAspect) {
        scaled.y *= imgAspect / viewAspect;
      } else {
        scaled.x *= viewAspect / imgAspect;
      }
      return scaled + 0.5;
    }

    float sampleAlpha(vec2 uv) {
      if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return 0.0;
      return texture2D(uTex, uv).a;
    }

    void main() {
      vec2 stageUv = coverUv(vUv);
      if (
        stageUv.y < uClipInset.x ||
        stageUv.x > (1.0 - uClipInset.y) ||
        stageUv.y > (1.0 - uClipInset.z) ||
        stageUv.x < uClipInset.w
      ) {
        discard;
      }

      vec2 uv = (stageUv - 0.5 - uTranslate) / max(uScale, 0.001) + 0.5 - uShadowOffset;
      vec2 b = uTexel * 9.0;
      float a = sampleAlpha(uv) * 0.28;
      a += sampleAlpha(uv + vec2(b.x, 0.0)) * 0.12;
      a += sampleAlpha(uv - vec2(b.x, 0.0)) * 0.12;
      a += sampleAlpha(uv + vec2(0.0, b.y)) * 0.12;
      a += sampleAlpha(uv - vec2(0.0, b.y)) * 0.12;
      a += sampleAlpha(uv + vec2(b.x, b.y) * 0.8) * 0.06;
      a += sampleAlpha(uv + vec2(-b.x, b.y) * 0.8) * 0.06;
      a += sampleAlpha(uv + vec2(b.x, -b.y) * 0.8) * 0.06;
      a += sampleAlpha(uv + vec2(-b.x, -b.y) * 0.8) * 0.06;

      if (a < 0.005) discard;
      // Cool slate architectural cast shadow matching matte white-paper gallery lighting
      gl_FragColor = vec4(0.075, 0.105, 0.145, a * uShadowAlpha);
    }
  `;

  // Mid-air volumetric Tyndall gallery shaft + slow dust motes + Scene 5 prism inner glow
  const ATMO_FRAG_SRC = `
    precision highp float;
    varying vec2 vUv;

    uniform vec2 uViewport;
    uniform float uTime;
    uniform vec2 uPointer;
    uniform vec3 uBeamColor;
    uniform float uBeamStrength;
    uniform float uAudio;
    uniform float uPrismGlow;
    uniform vec2 uPrismPos;

    float hash(vec2 p) {
      p = fract(p * vec2(123.34, 456.21));
      p += dot(p, p + 45.32);
      return fract(p.x * p.y);
    }

    void main() {
      float aspect = uViewport.x / max(uViewport.y, 1.0);
      vec2 uv = vUv;

      // 1. Diagonal breathing volumetric Tyndall gallery shaft (sits physically between paper planes)
      float diag = (uv.x * 0.85 - uv.y * 0.62) + uPointer.x * 0.032;
      float beam1 = exp(-pow((diag - 0.14) * 5.4, 2.0));
      float beam2 = exp(-pow((diag - 0.28) * 9.5, 2.0)) * 0.52;
      float breath = 0.84 + 0.16 * sin(uTime * 0.52) + uAudio * 0.28;
      float shaft = (beam1 + beam2) * (1.0 - uv.y * 0.42) * breath * uBeamStrength;

      // 2. Restrained slow-drifting gallery dust motes caught inside light beam
      float dust = 0.0;
      for (int i = 0; i < 16; i++) {
        float fi = float(i);
        vec2 seed = vec2(fi * 17.31, fi * 9.73);
        vec2 pos = vec2(
          fract(hash(seed) + uTime * (0.0038 + hash(seed + 1.0) * 0.0045)),
          fract(hash(seed + 2.0) - uTime * (0.0028 + hash(seed + 3.0) * 0.0038))
        );
        vec2 d = (uv - pos) * vec2(aspect, 1.0);
        float r = length(d);
        float mote = smoothstep(0.0052, 0.0008, r);
        dust += mote * (0.35 + 0.65 * sin(uTime * 1.1 + fi * 2.3));
      }
      dust *= clamp(shaft * 5.2 + 0.1, 0.0, 1.0) * 0.22;

      // 3. Diegetic inner glow inside Scene 5 physical paper prism
      float prismBloom = 0.0;
      if (uPrismGlow > 0.005) {
        vec2 dp = (uv - uPrismPos) * vec2(aspect, 1.0);
        float distP = length(dp);
        prismBloom = exp(-distP * 8.2) * uPrismGlow * (0.58 + uAudio * 0.6);
      }

      // 4. Subtle archival paper grain
      float grain = (hash(uv * uViewport * 0.5 + fract(uTime * 0.37)) - 0.5) * 0.014;

      vec3 col = uBeamColor * (shaft * 0.22 + dust * 1.35 + prismBloom * 0.48) + vec3(grain);
      float alpha = clamp(shaft * 0.27 + dust * 0.72 + prismBloom * 0.52 + abs(grain), 0.0, 0.54);

      gl_FragColor = vec4(col, alpha);
    }
  `;

  function compileShader(gl, type, src) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      console.error('Shader compile error:', gl.getShaderInfoLog(sh));
      return null;
    }
    return sh;
  }

  function createProgram(gl, vsSrc, fsSrc) {
    const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
    if (!vs || !fs) return null;
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      console.error('Program link error:', gl.getProgramInfoLog(prog));
      return null;
    }
    return prog;
  }

  class SukuWebGLStage {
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
      this.ctx2d = null;
      this.images2d = new Map();
      this.ready = false;
      this.textures = new Map();
      this.rippleOrigin = [0.5, 0.72];
      this.rippleStartTime = -10;

      if (!this.gl) {
        // Graceful 2D Canvas fallback if hardware/WebGL acceleration is disabled in browser settings
        this.ctx2d = canvas.getContext('2d');
        this.resize();
        return;
      }
      const gl = this.gl;

      this.layerProg = createProgram(gl, VERT_SRC, LAYER_FRAG_SRC);
      this.shadowProg = createProgram(gl, VERT_SRC, SHADOW_FRAG_SRC);
      this.atmoProg = createProgram(gl, VERT_SRC, ATMO_FRAG_SRC);
      if (!this.layerProg || !this.shadowProg || !this.atmoProg) return;

      this.quadBuf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuf);
      gl.bufferData(
        gl.ARRAY_BUFFER,
        new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
        gl.STATIC_DRAW
      );

      this.layerLocs = {
        aPos: gl.getAttribLocation(this.layerProg, 'aPos'),
        uTex: gl.getUniformLocation(this.layerProg, 'uTex'),
        uTexel: gl.getUniformLocation(this.layerProg, 'uTexel'),
        uViewport: gl.getUniformLocation(this.layerProg, 'uViewport'),
        uTranslate: gl.getUniformLocation(this.layerProg, 'uTranslate'),
        uScale: gl.getUniformLocation(this.layerProg, 'uScale'),
        uClipInset: gl.getUniformLocation(this.layerProg, 'uClipInset'),
        uOpacity: gl.getUniformLocation(this.layerProg, 'uOpacity'),
        uPointer: gl.getUniformLocation(this.layerProg, 'uPointer'),
        uLightColor: gl.getUniformLocation(this.layerProg, 'uLightColor'),
        uLightBoost: gl.getUniformLocation(this.layerProg, 'uLightBoost'),
        uBlur: gl.getUniformLocation(this.layerProg, 'uBlur'),
        uTime: gl.getUniformLocation(this.layerProg, 'uTime'),
        uAudio: gl.getUniformLocation(this.layerProg, 'uAudio'),
        uRippleOrigin: gl.getUniformLocation(this.layerProg, 'uRippleOrigin'),
        uRippleAge: gl.getUniformLocation(this.layerProg, 'uRippleAge'),
      };

      this.shadowLocs = {
        aPos: gl.getAttribLocation(this.shadowProg, 'aPos'),
        uTex: gl.getUniformLocation(this.shadowProg, 'uTex'),
        uTexel: gl.getUniformLocation(this.shadowProg, 'uTexel'),
        uViewport: gl.getUniformLocation(this.shadowProg, 'uViewport'),
        uTranslate: gl.getUniformLocation(this.shadowProg, 'uTranslate'),
        uScale: gl.getUniformLocation(this.shadowProg, 'uScale'),
        uClipInset: gl.getUniformLocation(this.shadowProg, 'uClipInset'),
        uShadowOffset: gl.getUniformLocation(this.shadowProg, 'uShadowOffset'),
        uShadowAlpha: gl.getUniformLocation(this.shadowProg, 'uShadowAlpha'),
      };

      this.atmoLocs = {
        aPos: gl.getAttribLocation(this.atmoProg, 'aPos'),
        uViewport: gl.getUniformLocation(this.atmoProg, 'uViewport'),
        uTime: gl.getUniformLocation(this.atmoProg, 'uTime'),
        uPointer: gl.getUniformLocation(this.atmoProg, 'uPointer'),
        uBeamColor: gl.getUniformLocation(this.atmoProg, 'uBeamColor'),
        uBeamStrength: gl.getUniformLocation(this.atmoProg, 'uBeamStrength'),
        uAudio: gl.getUniformLocation(this.atmoProg, 'uAudio'),
        uPrismGlow: gl.getUniformLocation(this.atmoProg, 'uPrismGlow'),
        uPrismPos: gl.getUniformLocation(this.atmoProg, 'uPrismPos'),
      };

      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      this.ready = true;
      this.resize();
    }

    resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(1, Math.round(window.innerWidth * dpr));
      const h = Math.max(1, Math.round(window.innerHeight * dpr));
      if (this.canvas.width !== w || this.canvas.height !== h) {
        this.canvas.width = w;
        this.canvas.height = h;
      }
      if (this.ready && this.gl) {
        this.gl.viewport(0, 0, w, h);
      }
    }

    uploadImage(key, img) {
      if (!img || !img.complete || img.naturalWidth === 0) return;
      if (!this.images2d.has(key)) this.images2d.set(key, img);
      if (!this.ready || !this.gl) return;
      if (this.textures.has(key)) return;
      const gl = this.gl;
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      this.textures.set(key, { tex, w: img.naturalWidth, h: img.naturalHeight });
    }

    triggerRipple(nx = 0.5, ny = 0.72) {
      this.rippleOrigin = [nx, ny];
      this.rippleStartTime = performance.now() * 0.001;
    }

    beginFrame() {
      if (this.ready && this.gl) {
        const gl = this.gl;
        gl.clearColor(0.07, 0.086, 0.106, 1.0);
        gl.clear(gl.COLOR_BUFFER_BIT);
      } else if (this.ctx2d) {
        this.ctx2d.fillStyle = '#12161b';
        this.ctx2d.fillRect(0, 0, this.canvas.width, this.canvas.height);
      }
    }

    drawLayerShadow(opts) {
      if (!this.ready || !opts.castShadow) return;
      const entry = this.textures.get(opts.key);
      if (!entry) return;
      const gl = this.gl;
      const S = this.shadowLocs;

      gl.useProgram(this.shadowProg);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuf);
      gl.enableVertexAttribArray(S.aPos);
      gl.vertexAttribPointer(S.aPos, 2, gl.FLOAT, false, 0, 0);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, entry.tex);
      gl.uniform1i(S.uTex, 0);
      gl.uniform2f(S.uTexel, 1.0 / entry.w, 1.0 / entry.h);
      gl.uniform2f(S.uViewport, this.canvas.width, this.canvas.height);
      gl.uniform2f(S.uTranslate, (opts.tx || 0) / 100.0, (opts.ty || 0) / 100.0);
      gl.uniform1f(S.uScale, opts.scale || 1.0);

      const clip = opts.clip || [0, 0, 0, 0];
      gl.uniform4f(S.uClipInset, clip[0], clip[1], clip[2], clip[3]);

      // Directional paper-plane cast shadow shifts smoothly opposite overhead gallery light
      const depth = opts.shadowDepth ?? 0.012;
      const offX = depth * 0.75 - (opts.px || 0) * depth * 0.85;
      const offY = depth * 0.85 - (opts.py || 0) * depth * 0.45;
      gl.uniform2f(S.uShadowOffset, offX, offY);
      gl.uniform1f(S.uShadowAlpha, (opts.shadowAlpha ?? 0.22) * (opts.opacity ?? 1.0));

      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }

    drawLayer(opts) {
      if (!this.ready) {
        if (!this.ctx2d) return;
        const img = this.images2d.get(opts.key);
        if (!img) return;
        const g = this.ctx2d;
        const cw = this.canvas.width;
        const ch = this.canvas.height;
        const imgAspect = 16 / 9;
        const viewAspect = cw / Math.max(ch, 1);
        const drawW = viewAspect > imgAspect ? cw : ch * imgAspect;
        const drawH = viewAspect > imgAspect ? cw / imgAspect : ch;
        const sc = opts.scale || 1;
        const tx = ((opts.tx || 0) / 100) * drawW;
        const ty = ((opts.ty || 0) / 100) * drawH;
        const clip = opts.clip || [0, 0, 0, 0];
        g.save();
        g.globalAlpha = opts.opacity ?? 1;
        const sx = (cw - drawW) / 2;
        const sy = (ch - drawH) / 2;
        g.beginPath();
        g.rect(
          sx + clip[3] * drawW,
          sy + clip[0] * drawH,
          drawW * (1 - clip[1] - clip[3]),
          drawH * (1 - clip[0] - clip[2])
        );
        g.clip();
        g.translate(cw / 2 + tx, ch / 2 + ty);
        g.scale(sc, sc);
        g.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
        g.restore();
        return;
      }
      const entry = this.textures.get(opts.key);
      if (!entry) return;

      // Cast subtle physical shadow onto deeper paper planes first (when enabled for RGBA cutouts)
      if (opts.castShadow) {
        this.drawLayerShadow(opts);
      }

      const gl = this.gl;
      const L = this.layerLocs;

      gl.useProgram(this.layerProg);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuf);
      gl.enableVertexAttribArray(L.aPos);
      gl.vertexAttribPointer(L.aPos, 2, gl.FLOAT, false, 0, 0);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, entry.tex);
      gl.uniform1i(L.uTex, 0);
      gl.uniform2f(L.uTexel, 1.0 / entry.w, 1.0 / entry.h);
      gl.uniform2f(L.uViewport, this.canvas.width, this.canvas.height);
      gl.uniform2f(L.uTranslate, (opts.tx || 0) / 100.0, (opts.ty || 0) / 100.0);
      gl.uniform1f(L.uScale, opts.scale || 1.0);

      const clip = opts.clip || [0, 0, 0, 0];
      gl.uniform4f(L.uClipInset, clip[0], clip[1], clip[2], clip[3]);
      gl.uniform1f(L.uOpacity, opts.opacity ?? 1.0);
      gl.uniform2f(L.uPointer, opts.px || 0, opts.py || 0);

      const lc = opts.lightColor || [0.22, 0.48, 0.88];
      gl.uniform3f(L.uLightColor, lc[0], lc[1], lc[2]);
      gl.uniform1f(L.uLightBoost, opts.lightBoost ?? 0.8);
      gl.uniform1f(L.uBlur, opts.blur || 0.0);
      gl.uniform1f(L.uTime, opts.time || 0.0);
      gl.uniform1f(L.uAudio, opts.audio || 0.0);

      const age = (opts.time || 0.0) - this.rippleStartTime;
      gl.uniform2f(L.uRippleOrigin, this.rippleOrigin[0], this.rippleOrigin[1]);
      gl.uniform1f(L.uRippleAge, age >= 0 ? age : 99.0);

      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }

    drawAtmosphere(opts) {
      if (!this.ready) return;
      const gl = this.gl;
      const A = this.atmoLocs;

      gl.useProgram(this.atmoProg);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuf);
      gl.enableVertexAttribArray(A.aPos);
      gl.vertexAttribPointer(A.aPos, 2, gl.FLOAT, false, 0, 0);

      gl.uniform2f(A.uViewport, this.canvas.width, this.canvas.height);
      gl.uniform1f(A.uTime, opts.time || 0.0);
      gl.uniform2f(A.uPointer, opts.px || 0, opts.py || 0);
      const bc = opts.beamColor || [0.22, 0.48, 0.88];
      gl.uniform3f(A.uBeamColor, bc[0], bc[1], bc[2]);
      gl.uniform1f(A.uBeamStrength, opts.beamStrength ?? 0.6);
      gl.uniform1f(A.uAudio, opts.audio || 0.0);
      gl.uniform1f(A.uPrismGlow, opts.prismGlow ?? 0.0);
      gl.uniform2f(A.uPrismPos, opts.prismPos ? opts.prismPos[0] : 0.5, opts.prismPos ? opts.prismPos[1] : 0.77);

      gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    }
  }

  window.SukuWebGLStage = SukuWebGLStage;
})();
