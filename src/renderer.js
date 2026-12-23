import * as S from './shaders.js';
import { WORLD, STAR, DUST, GAS, DT, JET_N, jetLength } from './physics.js';

const WAVE_DX = 10, WAVE_N = Math.round(2 * WORLD / WAVE_DX), WAVE_C = 270, RC_LEVELS = 5, RC_PX = 3, SPARKS = 8192, BLOOM = 7;
const EAR_W = 8, EAR_H = 5;       // punti in cui si ascoltano le onde

export class Renderer {
  constructor(canvas, maxGrains) {
    const gl = this.gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('webgl2');
    this.canvas = canvas;
    if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) throw new Error('hdr');
    this.floatWave = !!(gl.getExtension('EXT_color_buffer_float') && gl.getExtension('OES_texture_float_linear'));
    const P = (v, f) => this.program(v, f);
    this.p = {
      scene: P(S.SCENE_VS, S.SCENE_FS), grain: P(S.GRAIN_VS_MAIN, S.GRAIN_FS), rc: P(S.FULL_VS, S.RC_FS), gather: P(S.FULL_VS, S.GATHER_FS),
      wave: P(S.FULL_VS, S.WAVE_FS), src: P(S.QUAD_VS, S.SRC_FS), fx: P(S.QUAD_VS, S.FX_FS), spark: P(S.SPARK_VS, S.SPARK_FS), jet: P(S.JET_VS, S.JET_FS),
      nebula: P(S.FULL_VS, S.NEBULA_FS), bg: P(S.FULL_VS, S.BG_FS), down: P(S.FULL_VS, S.DOWN_FS), up: P(S.FULL_VS, S.UP_FS), mass: P(S.MASS_VS, S.MASS_FS), ear: P(S.FULL_VS, S.EAR_FS), zero: P(S.FULL_VS, S.ZERO_FS), final: P(S.FULL_VS, S.FINAL_FS),
    };
    this.empty = gl.createVertexArray();
    this.grains = this.instances(maxGrains); this.quads = this.instances(512); this.sparks = this.instances(SPARKS);
    this.settle = 90;
    this.sparks.data.fill(-1e6); this.sparkHead = 0; this.sparkDirty = true;
    const wf = this.floatWave ? gl.RG32F : gl.RG16F;   // due canali bastano: spostamento e velocità
    this.wave = [this.target(WAVE_N, WAVE_N, { fmt: wf }), this.target(WAVE_N, WAVE_N, { fmt: wf })];
    this.src = this.target(WAVE_N, WAVE_N, { fmt: gl.RG16F });
    this.flashes = []; this.rings = []; this.impulses = [];
    // le onde vivono sulla GPU: per farle sentire si rileggono pochi punti, senza mai fermarsi ad aspettarli
    this.ear = this.target(EAR_W, EAR_H, {}); this.earBuf = gl.createBuffer(); this.earSync = null;
    this.heard = new Float32Array(EAR_W * EAR_H * 4);     // per punto: oscillazione, increspatura, 0, 1; righe dal basso
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.earBuf); gl.bufferData(gl.PIXEL_PACK_BUFFER, this.heard.byteLength, gl.STREAM_COPY); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);   // con STREAM_READ Chrome riempie la console di avvisi, a parità di tempo
    this.scale = 1; this.exposure = 1.2; this.seed = 3.7;
    this.rcKey = this.key = '';
  }

  // ------------------------------------------------------------- utilità WebGL
  program(vs, fs) {
    const gl = this.gl, p = gl.createProgram();
    for (const [t, s] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const sh = gl.createShader(t); gl.shaderSource(sh, s); gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error('Shader: ' + gl.getShaderInfoLog(sh));
      gl.attachShader(p, sh);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('Link: ' + gl.getProgramInfoLog(p));
    const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(p, i), k = a.name.replace('[0]', ''); u[k] = { l: gl.getUniformLocation(p, a.name), t: a.type }; }
    return { p, u };
  }
  use(prog, vals) {
    const gl = this.gl; gl.useProgram(prog.p); let unit = 0;
    for (const k in vals) {
      const u = prog.u[k], v = vals[k]; if (!u) continue;
      switch (u.t) {
        case gl.SAMPLER_2D: gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, v); gl.uniform1i(u.l, unit++); break;
        case gl.INT: gl.uniform1i(u.l, v); break;
        case gl.FLOAT: gl.uniform1f(u.l, v); break;
        case gl.FLOAT_VEC2: gl.uniform2fv(u.l, v); break;
        case gl.FLOAT_VEC3: gl.uniform3fv(u.l, v); break;
        case gl.FLOAT_VEC4: gl.uniform4fv(u.l, v); break;
      }
    }
  }
  target(w, h, { fmt, mips = false, count = 1 } = {}) {
    const gl = this.gl, fbo = gl.createFramebuffer(), tex = []; fmt = fmt || gl.RGBA16F;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    for (let i = 0; i < count; i++) {
      const t = gl.createTexture(); tex.push(t); gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texStorage2D(gl.TEXTURE_2D, mips ? Math.floor(Math.log2(Math.max(w, h))) + 1 : 1, fmt, w, h);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0);
    }
    gl.drawBuffers(tex.map((_, i) => gl.COLOR_ATTACHMENT0 + i));
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    return { fbo, tex: tex[0], tex2: tex[1], all: tex, w, h };
  }
  free(t) { if (!t) return; this.gl.deleteFramebuffer(t.fbo); for (const x of t.all) this.gl.deleteTexture(x); }
  instances(n) {
    const gl = this.gl, vao = gl.createVertexArray(), buf = gl.createBuffer(), data = new Float32Array(n * 8);
    gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, data.byteLength, gl.DYNAMIC_DRAW);
    for (let i = 0; i < 2; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 32, i * 16); gl.vertexAttribDivisor(i, 1); }
    gl.bindVertexArray(null);
    return { vao, buf, data, n: 0 };
  }
  upload(b, n) { const gl = this.gl; b.n = n; gl.bindBuffer(gl.ARRAY_BUFFER, b.buf); if (n) gl.bufferSubData(gl.ARRAY_BUFFER, 0, b.data, 0, n * 8); }
  drawQuads(b) { const gl = this.gl; if (!b.n) return; gl.bindVertexArray(b.vao); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, b.n); }
  to(t, w, h) { const gl = this.gl; gl.bindFramebuffer(gl.FRAMEBUFFER, t ? t.fbo : null); gl.viewport(0, 0, w ?? t.w, h ?? t.h); }
  full() { const gl = this.gl; gl.bindVertexArray(this.empty); gl.drawArrays(gl.TRIANGLES, 0, 3); }

  resize(cssW, cssH, dpr) {
    dpr = Math.min(dpr, Math.sqrt(3.4e6 / (cssW * cssH)));      // tetto ai pixel interni: su schermi 4K/5K non serve di più
    const W = Math.max(2, Math.round(cssW * dpr * this.scale)), H = Math.max(2, Math.round(cssH * dpr * this.scale)), key = W + 'x' + H + '@' + cssW;
    if (key === this.key) return;
    this.key = key; this.W = W; this.H = H; this.canvas.width = W; this.canvas.height = H;
    for (const t of [this.hdr, this.neb, this.scene, this.light, ...(this.casc || []), ...(this.bloom || [])]) this.free(t);
    this.hdr = this.target(W, H, {});
    this.neb = this.target(Math.ceil(cssW / 3), Math.ceil(cssH / 3), {});
    // l'area illuminata eccede lo schermo del 30%: luci e ombre non spariscono sul bordo
    const px = Math.max(RC_PX, Math.sqrt(cssW * cssH / 260000)), m = 2 ** RC_LEVELS, up = v => Math.ceil(v * 1.3 / px / m) * m;
    this.rcPx = px; this.RW = up(cssW); this.RH = up(cssH);
    this.scene = this.target(this.RW, this.RH, { mips: true });
    this.casc = [0, 1].map(() => this.target(this.RW, this.RH, {}));
    this.light = this.target(this.RW, this.RH, { count: 2 });
    this.bloom = []; let w = W, h = H;
    for (let i = 0; i < BLOOM; i++) { w = Math.max(2, w >> 1); h = Math.max(2, h >> 1); this.bloom.push(this.target(w, h, {})); }
  }

  reset(seed) {
    const gl = this.gl;
    this.settle = 90;
    for (const t of [...this.wave, this.src]) { this.to(t); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); }
    this.flashes.length = this.rings.length = this.impulses.length = 0;
    this.sparks.data.fill(-1e6); this.sparkDirty = true; this.seed = seed;
  }

  // -------------------------------------------------------- effetti dagli eventi
  spark(t, x, y, vx, vy, life, size, heat) {
    const d = this.sparks.data, o = this.sparkHead * 8;
    d[o] = x; d[o + 1] = y; d[o + 2] = vx; d[o + 3] = vy; d[o + 4] = t; d[o + 5] = life; d[o + 6] = size; d[o + 7] = heat;
    this.sparkHead = (this.sparkHead + 1) % SPARKS; this.sparkDirty = true;
  }
  event(e, t) {
    const R = Math.random, burst = (n, x, y, vx, vy, v, life, size, heat) => {
      for (let i = 0; i < n; i++) { const a = R() * 6.2832, s = v * (0.15 + R() * R() * 1.4); this.spark(t, x, y, vx + Math.cos(a) * s, vy + Math.sin(a) * s, life * (.4 + R()), size * (.5 + R()), heat * (.6 + .6 * R())); }
    };
    if (e.type === 'spark') burst(3, e.x, e.y, e.vx, e.vy, e.s * 1.2, 0.7, 0.9, 1.3);
    else if (e.type === 'explosion') {
      const k = Math.sqrt(e.power);
      burst(Math.min(1400, 260 + e.R * 6 * k), e.x, e.y, e.vx, e.vy, e.v * 1.9 + 120, 2.2, 1.3, 1.5);
      this.flashes.push({ x: e.x, y: e.y, vx: e.vx, vy: e.vy, t, life: 1.5, r: e.R * 1.5 + 40 * k, c: [1, .52, .24], i: 13 * k });
      this.rings.push({ x: e.x, y: e.y, vx: e.vx, vy: e.vy, t, life: 1.25, v: 640, max: e.R * 2 + 380 * k, c: [1, .66, .42], i: 2.6 * k });
      this.impulses.push({ x: e.x, y: e.y, r: e.R * 1.1 + 45, a: 7 * k });
    } else if (e.type === 'merge') {
      burst(500, e.x, e.y, 0, 0, 900, 1.8, 1.5, 1.7);
      this.flashes.push({ x: e.x, y: e.y, vx: 0, vy: 0, t, life: 2, r: e.R * 6, c: [.7, .85, 1], i: 40 });
      this.rings.push({ x: e.x, y: e.y, vx: 0, vy: 0, t, life: 2.4, v: 620, max: 1500, c: [.65, .85, 1], i: 6 });
      this.impulses.push({ x: e.x, y: e.y, r: e.R * 3 + 60, a: 26 });
    } else if (e.type === 'jet') {
      // l'accensione: un lampo e due spruzzi lungo l'asse
      for (let i = 0; i < 260; i++) this.jetSpark(t, e, e.axis + (i & 1 ? Math.PI : 0), jetLength(e.R) * (.3 + 1.1 * R()), .9, 1.5);
      this.flashes.push({ x: e.x, y: e.y, vx: e.vx, vy: e.vy, t, life: .8, r: e.R * 3.4, c: [.45, .68, 1], i: 2 + 3 * e.power });
      this.impulses.push({ x: e.x, y: e.y, r: e.R * 2 + 40, a: 5 * e.power });
    } else if (e.type === 'slice') {
      const n = 220;
      for (let i = 0; i < n; i++) { const u = R(), a = Math.atan2(e.y1 - e.y0, e.x1 - e.x0) + (R() < .5 ? 0 : Math.PI) + (R() - .5) * .9, s = 60 + 420 * R() * R(); this.spark(t, e.x0 + (e.x1 - e.x0) * u, e.y0 + (e.y1 - e.y0) * u, e.vx + Math.cos(a) * s, e.vy + Math.sin(a) * s, .9 * (.4 + R()), 1.1, 1.6); }
      for (let i = 0; i <= 8; i++) this.flashes.push({ x: e.x0 + (e.x1 - e.x0) * i / 8, y: e.y0 + (e.y1 - e.y0) * i / 8, vx: e.vx, vy: e.vy, t, life: .5, r: e.R * .35 + 12, c: [1, .85, .7], i: 7 });
      this.impulses.push({ x: (e.x0 + e.x1) / 2, y: (e.y0 + e.y1) / 2, r: e.R + 40, a: 2.2 });
    }
  }

  jetSpark(t, h, a, v, life, heat) {
    const R = Math.random; a += (R() - .5) * .16;
    const c = Math.cos(a), s = Math.sin(a), r = h.R * (1.2 + R());
    this.spark(t, h.x + c * r, h.y + s * r, h.vx + c * v, h.vy + s * v, life * (.4 + .8 * R()), .7 + .6 * R(), heat * (.7 + .5 * R()));
  }
  // getti: `to` è la destinazione già scelta; veil > 0 quando si disegna la mappa che fa da ingresso alla luce
  jets(list, C, scale, time, veil) {
    const gl = this.gl;
    for (const { h, x, y, back } of list) {
      const j = h.jet, L = jetLength(h.R), path = new Float32Array(32);
      for (let i = 0; i < 16; i++) {
        // la storia è a passi interi: fra due passi si interpola, così il plasma scorre liscio
        const age = Math.min(JET_N - 2, i / 15 * JET_N + back), k = Math.floor(age), f = age - k, a = (j.k - k + JET_N) % JET_N, b = (a - 1 + JET_N) % JET_N;
        path[i * 2] = j.A[a] + (j.A[b] - j.A[a]) * f; path[i * 2 + 1] = j.P[a] + (j.P[b] - j.P[a]) * f;
      }
      this.use(this.p.jet, { uCam: C, uScale: scale, uHole: [x, y, h.R, L], uPath: path, uWall: j.wall, uTime: time, uSpeed: L / (JET_N * DT), uWorld: WORLD, uVeil: veil });
      gl.bindVertexArray(this.empty); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
  }

  // ------------------------------------------------------------------ fotogramma
  render({ sim, alpha, cam, steps, time, real, key, grid, waves }) {
    const gl = this.gl, { W, H, RW, RH, p } = this, cssW = cam.w, cssH = cam.h;
    const view = [cssW / cam.zoom, cssH / cam.zoom], C = [cam.x, cam.y], scale = [2 / view[0], 2 / view[1]];
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);

    // istanze dei granelli, interpolate fra due passi fisici
    const d = this.grains.data, n = sim.n; let o = 0;
    for (let i = 0; i < n; i++) {
      d[o++] = sim.px[i] + (sim.x[i] - sim.px[i]) * alpha; d[o++] = sim.py[i] + (sim.y[i] - sim.py[i]) * alpha;
      if (sim.mat[i] === GAS) { d[o++] = -sim.r[i]; d[o++] = sim.base[i]; }   // raggio negativo: vapore, con la vita al posto del calore
      else { d[o++] = sim.r[i]; d[o++] = sim.heat[i]; }
      d[o++] = sim.cr[i]; d[o++] = sim.cg[i]; d[o++] = sim.cb[i]; d[o++] = sim.mat[i] === STAR || (sim.mat[i] === DUST && sim.base[i] > 0) ? sim.m[i] : -sim.m[i];   // segno: brilla di luce propria, modulo: massa
    }
    this.upload(this.grains, n);
    if (this.sparkDirty) { this.upload(this.sparks, SPARKS); this.sparkDirty = false; }
    const holes = sim.holes.map(h => [h.px + (h.x - h.px) * alpha, h.py + (h.y - h.py) * alpha, h.R, h]);

    const jets = holes.filter(h => h[3].jet).map(h => ({ h: h[3], x: h[0], y: h[1], back: 1 - alpha }));
    for (const { h } of jets) for (let i = 0; i < Math.min(steps, 3); i++) if (h.jet.now > .1 && Math.random() < h.jet.now) this.jetSpark(time, h, h.jet.A[h.jet.k] + (Math.random() < .5 ? Math.PI : 0), jetLength(h.R) * (.5 + .7 * Math.random()), .5, 1.2);

    this.waves(sim, steps); this.listen(C, view);

    // 1. emissione e densità
    const texel = this.rcPx / cam.zoom, ext = [RW * texel, RH * texel], rcScale = [view[0] / ext[0], view[1] / ext[1]];
    this.to(this.scene); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    const sc = [2 / ext[0], 2 / ext[1]];
    this.use(p.scene, { uCam: C, uScale: sc, uGrow: 1.5, uMinR: texel * 1.1 }); this.drawQuads(this.grains);
    // lampi e fronti d'urto illuminano davvero la scena
    const q = this.quads.data; let k = 0;
    const quad = (x, y, r, kind, c, a) => { if (k < 512) { q.set([x, y, r, kind, c[0], c[1], c[2], a], k * 8); k++; } };
    this.flashes = this.flashes.filter(f => time - f.t < f.life); this.rings = this.rings.filter(f => time - f.t < f.life);
    for (const f of this.flashes) { const a = Math.max(0, time - f.t), u = 1 - a / f.life; quad(f.x + f.vx * a, f.y + f.vy * a, f.r * (.55 + .45 * Math.sqrt(1 - u)), 0, f.c, f.i * u * u * u); }
    const nf = k;
    for (const f of this.rings) { const a = Math.max(0, time - f.t), u = 1 - a / f.life; quad(f.x + f.vx * a, f.y + f.vy * a, Math.max(4, Math.min(f.max, f.v * a) * 1.1), 1, f.c, f.i * u * u); }
    this.upload(this.quads, nf); this.use(p.fx, { uCam: C, uScale: sc, uTime: real }); this.drawQuads(this.quads);
    this.jets(jets, C, sc, time, .6);
    gl.disable(gl.BLEND);
    gl.bindTexture(gl.TEXTURE_2D, this.scene.tex); gl.generateMipmap(gl.TEXTURE_2D);

    // 2. radiance cascades, dal livello più lontano al più vicino
    const org = [C[0] - ext[0] / 2, C[1] - ext[1] / 2], suns = new Float32Array(16), sunCol = new Float32Array(16); let ns = 0;
    for (const b of sim.bodies) {
      if (b.star < b.count * 0.4 || b.count < 60 || ns > 3) continue;
      const ex = Math.max(Math.abs(b.x - C[0]) - ext[0] / 2, Math.abs(b.y - C[1]) - ext[1] / 2) + b.R;
      if (ex <= 0) continue;                    // le stelle fuori campo continuano a illuminare
      const i = sim.body.indexOf(sim.bodies.indexOf(b)), a = Math.min(1, ex / (2 * b.R));
      suns.set([b.x, b.y, b.R, 0], ns * 4); sunCol.set([sim.cr[i] * 3.4, sim.cg[i] * 3.4, sim.cb[i] * 3.4, a], ns * 4); ns++;
    }
    let up = this.casc[1], dn = this.casc[0];
    for (let L = RC_LEVELS - 1; L >= 0; L--) {
      this.to(dn);
      this.use(p.rc, {
        uScene: this.scene.tex, uUpper: up.tex, uSize: [RW, RH], uLevel: L, uLast: RC_LEVELS - 1, uSigma: 0.030 * texel, uL0: 2.6, uTexel: texel, uOrigin: org,
        uKey: [-0.707, 0.707, 14, 0], uKeyCol: [2.6 * key, 2.35 * key, 2.05 * key], uAmb: [.018, .024, .030], uSun: suns, uSunCol: sunCol, uSuns: ns,
      });
      this.full(); [up, dn] = [dn, up];
    }
    this.to(this.light); this.use(p.gather, { uC0: up.tex, uSize: [RW, RH] }); this.full();

    // 3. scena HDR
    this.to(this.neb); this.use(p.nebula, { uCam: C, uView: [cssW, cssH], uTime: real, uSeed: this.seed }); this.full();
    this.to(this.hdr);
    this.use(p.bg, { uNebula: this.neb.tex, uLight: this.light.tex, uScene: this.scene.tex, uWave: this.wave[0].tex, uCam: C, uView: view, uRcScale: rcScale, uTime: real, uZoom: cam.zoom, uWorld: WORLD, uGrid: grid, uPxRatio: W / cssW });
    this.full();
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const pxw = view[0] / W;
    for (const fill of [1, 0]) {               // prima il legante scuro, poi i granelli in rilievo
      this.use(p.grain, { uCam: C, uScale: scale, uGrow: fill ? 1.5 : 1.0, uMinR: pxw * (fill ? 1.2 : .8), uLight: this.light.tex, uDir: this.light.tex2, uRcScale: rcScale, uFill: fill, uTime: real });
      this.drawQuads(this.grains);
    }
    gl.blendFunc(gl.ONE, gl.ONE);
    this.jets(jets, C, scale, time, 0);
    this.use(p.spark, { uCam: C, uScale: scale, uTime: time, uPxWorld: pxw }); this.drawQuads(this.sparks);
    this.upload(this.quads, k); this.use(p.fx, { uCam: C, uScale: scale, uTime: real }); this.drawQuads(this.quads);
    gl.disable(gl.BLEND);

    // 4. bloom
    let src = this.hdr;
    this.bloom.forEach((b, i) => { this.to(b); this.use(p.down, { uTex: src.tex, uFirst: i ? 0 : 1 }); this.full(); src = b; });
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    for (let i = BLOOM - 1; i > 0; i--) { this.to(this.bloom[i - 1]); this.use(p.up, { uTex: this.bloom[i].tex, uGain: .8 }); this.full(); }
    gl.disable(gl.BLEND);

    // 5. composizione
    const hu = new Float32Array(16); holes.slice(0, 4).forEach((h, i) => hu.set([h[0], h[1], h[2], 0], i * 4));
    this.to(null, W, H);
    this.use(p.final, { uHdr: this.hdr.tex, uBloom: this.bloom[0].tex, uWave: this.wave[0].tex, uCam: C, uView: view, uWorld: WORLD, uTime: real, uExposure: this.exposure, uHole: hu, uHoles: Math.min(4, holes.length), uWaves: waves });
    this.full();
  }

  // Lettura asincrona: si ritira il risultato precedente quando è pronto (uno o due fotogrammi dopo) e se ne chiede un altro.
  listen(C, view) {
    const gl = this.gl;
    if (this.earSync) {
      if (gl.getSyncParameter(this.earSync, gl.SYNC_STATUS) !== gl.SIGNALED) return;
      gl.deleteSync(this.earSync); this.earSync = null;
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.earBuf); gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, this.heard); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    }
    this.to(this.ear); this.use(this.p.ear, { uWave: this.wave[0].tex, uCam: C, uView: view, uWorld: WORLD }); this.full();
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.earBuf); gl.readPixels(0, 0, EAR_W, EAR_H, gl.RGBA, gl.FLOAT, 0); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    this.earSync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush();
  }

  // ciò che serve al suono: oscillazione a sinistra e a destra dello schermo, increspatura media
  hear() {
    const h = this.heard, at = x => h[((EAR_H >> 1) * EAR_W + x) * 4]; let a = 0, b = 0;
    for (let i = 0; i < h.length; i += 4) { a += h[i] ** 2; b += h[i + 1] ** 2; }
    return { left: at(1), right: at(EAR_W - 2), stir: Math.sqrt(b / (EAR_W * EAR_H)) + .12 * Math.sqrt(a / (EAR_W * EAR_H)) };
  }

  waves(sim, steps) {
    if (!steps) return;
    const gl = this.gl, { p } = this, q = this.quads.data; let k = 0;
    const src = (x, y, r, kind, s, imp) => { if (k < 512) { q.set([x, y, r, kind, s, imp, 0, 0], k * 8); k++; } };
    for (const b of sim.holes) src(b.x, b.y, Math.max(b.R * 2.2, 90), 0, -Math.min(46, 5.5 * Math.pow(b.m / 1e6, .55)), 0);
    for (const i of this.impulses) src(i.x, i.y, i.r * 2, 1, 0, i.a);
    this.impulses.length = 0;
    this.upload(this.quads, k);
    // media temporale delle sorgenti: fusioni e distacchi non devono generare onde a gradino
    this.to(this.src); gl.enable(gl.BLEND);
    gl.blendColor(0, 0, 0, .86); gl.blendFunc(gl.ZERO, gl.CONSTANT_ALPHA); this.use(p.zero, {}); this.full();
    gl.blendColor(0, 0, 0, .14); gl.blendFunc(gl.CONSTANT_ALPHA, gl.ONE);
    const world = { uCam: [0, 0], uScale: [1 / WORLD, 1 / WORLD] };
    this.use(p.src, world); this.drawQuads(this.quads);
    this.use(p.mass, world); this.drawQuads(this.grains);   // ogni granello curva lo spazio: le binarie irradiano spirali da sole
    gl.disable(gl.BLEND);
    const c2 = (WAVE_C / WAVE_DX) ** 2;
    // a inizio scena il campo si assesta in silenzio, con forte smorzamento
    let n = Math.min(steps, 8); const settle = this.settle > 0; if (settle) { n = 14; this.settle -= n; }
    for (let i = 0; i < n; i++) {
      this.to(this.wave[1]);
      this.use(p.wave, { uState: this.wave[0].tex, uSrc: this.src.tex, uC2: c2, uDt: DT, uImp: i ? 0 : 1, uDamp: settle ? 5 : .35 }); this.full();
      this.wave.reverse();
    }
  }
}
