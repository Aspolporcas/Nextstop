// Efeitos: telão de LED animado, feixes volumétricos instanciados, reflexo planar do piso e pós-processamento
// (bloom em meia resolução com cadeia de mips, tone mapping fílmico, vinheta, grão).
import * as THREE from 'three';

// ---------------------------------------------------------------- telão de LED
const LOGO_W = 0.5; // fração da largura do telão ocupada pela caixa do logo
// altura do centro do logo (fração da altura do telão): um pouco acima do meio. A cabine do DJ, no tablado à frente,
// tapa o pé do telão visto da pista (~15–20% da altura na tomada Palco; até ~40% das mesas coladas no palco); o logo fica
// no meio da parte que aparece
const LOGO_V = 0.62;
export function makeScreen(a, logoTex, U) {
  const w = a.z1 - a.z0, h = a.y1 - a.y0;
  const geo = new THREE.PlaneGeometry(w, h).rotateY(Math.PI / 2); // olhando para +x
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: U.time, uLogo: { value: logoTex }, uAspect: { value: w / h }, uGain: { value: 1.0 }, uPal: U.palette,
      // caixa do logo em fração do telão: 50% da largura, altura pela proporção da textura (sem distorcer)
      uLogoBox: { value: new THREE.Vector2(LOGO_W, (LOGO_W * (w / h)) / (logoTex.image.width / logoTex.image.height)) } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `
      varying vec2 vUv; uniform float uTime; uniform sampler2D uLogo; uniform float uAspect; uniform float uGain; uniform vec3 uPal[3]; uniform vec2 uLogoBox;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
      void main(){
        vec2 uv = vUv; vec2 p = (uv - 0.5) * vec2(uAspect, 1.0);
        float t = uTime * 0.12;
        // fitas de luz ondulando + arcos concêntricos (eco do anel)
        float n = noise(p * 1.6 + vec2(t, -t * 0.6)) + 0.5 * noise(p * 3.7 - vec2(t * 1.3, t));
        float bands = sin(p.y * 6.0 + n * 3.2 + t * 2.0) * 0.5 + 0.5;
        float r = length(p * vec2(1.0, 1.25));
        float rings = smoothstep(0.82, 1.0, sin(r * 15.0 - t * 5.0 + n * 1.2) * 0.5 + 0.5);
        vec3 col = mix(uPal[0], uPal[1], smoothstep(0.2, 0.9, bands + (p.x * 0.3)));
        col = mix(col, uPal[2], smoothstep(0.55, 1.0, n * 0.75) * 0.7);
        float glow = exp(-r * r * 2.6);
        col = col * (0.22 + 0.8 * bands * bands) + uPal[1] * rings * 0.55 * (1.0 - glow * 0.6) + uPal[0] * glow * 0.5;
        // colunas verticais lentas
        float colsN = noise(vec2(floor(uv.x * 46.0), floor(t * 3.0)));
        col *= 0.72 + 0.5 * smoothstep(0.55, 1.0, colsN) * (0.5 + 0.5 * sin(uv.y * 9.0 - t * 9.0 + colsN * 6.0));
        // logo oficial (traçado vetorial em textura): o conteúdo animado fica mais escuro e calmo atrás dele
        vec2 luv = vec2((uv.x - 0.5) / uLogoBox.x + 0.5, (uv.y - ${LOGO_V.toFixed(3)}) / uLogoBox.y + 0.5);
        float inL = step(0.0, luv.x) * step(luv.x, 1.0) * step(0.0, luv.y) * step(luv.y, 1.0);
        float logo = texture2D(uLogo, clamp(luv, 0.0, 1.0)).r * inL;
        vec2 lq = (uv - vec2(0.5, ${LOGO_V.toFixed(3)})) / (uLogoBox * vec2(0.78, 1.5));
        col *= 0.5 + 0.5 * smoothstep(0.35, 1.25, length(lq));
        col = mix(col * 0.55, vec3(1.0, 0.98, 0.95) * 1.2, logo);
        // grade de pixels do painel (some ao longe para não dar moiré)
        vec2 g = vec2(uAspect * 150.0, 150.0); vec2 cell = fract(uv * g) - 0.5;
        float fw = max(fwidth(uv.x * g.x), fwidth(uv.y * g.y));
        float dotm = mix(smoothstep(0.5, 0.2, length(cell)) * 1.5, 1.0, clamp(fw * 1.6, 0.0, 1.0));
        vec2 pan = abs(fract(uv * vec2(uAspect * 3.0, 3.0)) - 0.5); float seam = smoothstep(0.497, 0.5, max(pan.x, pan.y));
        col *= dotm * (1.0 - seam * 0.5);
        gl_FragColor = vec4(col * 2.3 * uGain, 1.0);
      }`,
  });
  const m = new THREE.Mesh(geo, mat); m.position.set(a.x, (a.y0 + a.y1) / 2, (a.z0 + a.z1) / 2); m.layers.enable(1); m.frustumCulled = false;
  return m;
}

// ---------------------------------------------------------------- feixes (cones aditivos instanciados)
// Cor de cena (U.sceneA/B): cada feixe pega o tom A ou B da cena de luz atual (alternando), com o brilho k da definição.
// A cor fixa da definição (d.color) não é mais usada: nos vídeos todos os feixes trocam juntos de cor.
export function makeBeams(defs, U) {
  // cone unitário: ápice (raio 0,03) na origem, boca (raio 1) em y = 1
  const g = new THREE.CylinderGeometry(1, 0.03, 1, 24, 1, true).translate(0, 0.5, 0);
  const n = defs.length;
  const mat = new THREE.ShaderMaterial({
    uniforms: { uK: U.beamK, uTime: U.time, uSA: U.sceneA, uSB: U.sceneB },
    vertexShader: `attribute vec2 aTK; uniform vec3 uSA; uniform vec3 uSB; varying vec3 vC; varying float vT; varying vec3 vN; varying vec3 vV;
      void main(){ vT = position.y; vC = mix(uSA, uSB, aTK.x) * aTK.y;
        vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        mat3 nm = mat3(modelViewMatrix) * mat3(instanceMatrix);
        // normal aproximada do cone (radial): suficiente para o esmaecimento de borda
        vN = nm * vec3(position.x, 0.0, position.z) / max(vec3(dot(instanceMatrix[0].xyz, instanceMatrix[0].xyz), 1.0, dot(instanceMatrix[2].xyz, instanceMatrix[2].xyz)), vec3(1e-6));
        vV = -mv.xyz; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `varying vec3 vC; varying float vT; varying vec3 vN; varying vec3 vV; uniform float uK; uniform float uTime;
      void main(){ // (sem normalize() de vetor nulo nem pow() de base 0: NaN em GPUs da Apple)
        float rim = abs(dot(vN * inversesqrt(max(dot(vN, vN), 1e-8)), vV * inversesqrt(max(dot(vV, vV), 1e-8))));
        float edge = pow(clamp(rim, 1e-4, 1.0), 2.2);
        float along = pow(clamp(1.0 - vT, 1e-4, 1.0), 1.7) * smoothstep(0.0, 0.03, vT);
        gl_FragColor = vec4(clamp(vC * edge * along * uK, 0.0, 16.0), 1.0); }`,
    blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, side: THREE.DoubleSide,
  });
  const mesh = new THREE.InstancedMesh(g, mat, n);
  const tk = new Float32Array(n * 2);
  defs.forEach((d, i) => { tk[i * 2] = d.tone !== undefined ? d.tone : i % 2; tk[i * 2 + 1] = d.k; });
  g.setAttribute('aTK', new THREE.InstancedBufferAttribute(tk, 2));
  mesh.frustumCulled = false; mesh.renderOrder = 8; mesh.layers.enable(1);
  const up = new THREE.Vector3(0, 1, 0), dir = new THREE.Vector3(), q = new THREE.Quaternion(), m = new THREE.Matrix4(), p = new THREE.Vector3(), s = new THREE.Vector3();
  mesh.userData.update = (t) => {
    for (let i = 0; i < n; i++) {
      const d = defs[i], w = d.sway, a = t * w.sp * Math.PI * 2 + w.ph;
      dir.set(d.dir[0] + Math.sin(a) * w.ax, d.dir[1] + Math.sin(a * 0.7 + 1.3) * w.ay, d.dir[2] + Math.cos(a * 0.83) * w.az).normalize();
      q.setFromUnitVectors(up, dir);
      m.compose(p.set(d.origin[0], d.origin[1], d.origin[2]), q, s.set(d.radius, d.len, d.radius));
      mesh.setMatrixAt(i, m);
    }
    mesh.instanceMatrix.needsUpdate = true;
  };
  mesh.userData.update(0);
  return mesh;
}

// ---------------------------------------------------------------- reflexo planar do piso (y = 0), só a camada 1
export class FloorReflection {
  constructor(U) {
    this.U = U; this.cam = new THREE.PerspectiveCamera(); this.cam.layers.set(1); this.cam.matrixAutoUpdate = true;
    this.rt = null; this._t = new THREE.Vector3(); this._u = new THREE.Vector3(); this._f = new THREE.Vector3();
  }
  setSize(w, h, type, colorSpace = THREE.LinearSRGBColorSpace) {
    const rw = Math.max(64, Math.min(960, Math.round(w / 2))), rh = Math.max(64, Math.min(600, Math.round(h / 2)));
    if (this.rt && this.rt.width === rw && this.rt.height === rh) return;
    this.rt?.dispose();
    this.rt = new THREE.WebGLRenderTarget(rw, rh, { type, colorSpace, depthBuffer: true, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
  }
  render(renderer, scene, camera) {
    const c = this.cam;
    // espelha posição, alvo e "up" em torno do plano y=0 (câmera virtual comum, como o Reflector do three)
    camera.getWorldDirection(this._f);
    c.position.set(camera.position.x, -camera.position.y, camera.position.z);
    this._t.set(camera.position.x + this._f.x, -(camera.position.y + this._f.y), camera.position.z + this._f.z);
    this._u.set(0, 1, 0).applyQuaternion(camera.quaternion); this._u.y *= -1;
    c.up.copy(this._u); c.lookAt(this._t);
    c.fov = camera.fov; c.aspect = camera.aspect; c.near = camera.near; c.far = camera.far; c.updateProjectionMatrix(); c.updateMatrixWorld(true);
    this.U.reflVP.value.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse);
    this.U.refl.value = this.rt.texture;
    renderer.setRenderTarget(this.rt); renderer.clear();
    renderer.render(scene, c);
  }
  dispose() { this.rt?.dispose(); }
}

// ---------------------------------------------------------------- pós-processamento
const FS_VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
// cor da cena saneada: NaN/Inf viram preto e o valor tem teto (um único pixel inválido num alvo HalfFloat se espalha pela cadeia de mips do bloom)
const SANE = 'vec3 sane(vec3 c){ if (any(isnan(c)) || any(isinf(c))) return vec3(0.0); return clamp(c, vec3(0.0), vec3(16.0)); }\n';
function fsMat(frag, uniforms, extra = {}) { return new THREE.ShaderMaterial({ vertexShader: FS_VERT, fragmentShader: 'precision highp float;\n' + SANE + frag, precision: 'highp', uniforms, depthTest: false, depthWrite: false, toneMapped: false, ...extra }); }

export class Post {
  // hdr=false força alvos de 8 bits (guardados em sRGB para não dar faixas no escuro): não há como guardar NaN/Inf
  // nem valores acima de 1, ao custo de um bloom mais contido. É o caminho usado no iOS e sem a extensão de float.
  constructor(renderer, U, { hdr = true } = {}) {
    this.r = renderer; this.U = U;
    const gl = renderer.getContext();
    this.hdr = hdr && !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
    this.type = this.hdr ? THREE.HalfFloatType : THREE.UnsignedByteType;
    this.colorSpace = this.hdr ? THREE.LinearSRGBColorSpace : THREE.SRGBColorSpace;
    this.tri = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)).setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2)));
    this.tri.frustumCulled = false;
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.mPre = fsMat(`varying vec2 vUv; uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uThr;
      vec3 pf(vec2 o){ vec3 c = sane(texture2D(tSrc, vUv + o * uTexel).rgb); float l = max(c.r, max(c.g, c.b)); float k = max(l - uThr, 0.0); k = k * k / (k + 0.6); return c * (k / max(l, 1e-4)); }
      void main(){ gl_FragColor = vec4((pf(vec2(-1, -1)) + pf(vec2(1, -1)) + pf(vec2(-1, 1)) + pf(vec2(1, 1))) * 0.25, 1.0); }`, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uThr: U.bloomThr });
    this.mDown = fsMat(`varying vec2 vUv; uniform sampler2D tSrc; uniform vec2 uTexel;
      void main(){ vec3 c = texture2D(tSrc, vUv).rgb * 4.0;
        c += texture2D(tSrc, vUv + vec2(-1, -1) * uTexel).rgb + texture2D(tSrc, vUv + vec2(1, -1) * uTexel).rgb + texture2D(tSrc, vUv + vec2(-1, 1) * uTexel).rgb + texture2D(tSrc, vUv + vec2(1, 1) * uTexel).rgb;
        gl_FragColor = vec4(sane(c / 8.0), 1.0); }`, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() } });
    this.mUp = fsMat(`varying vec2 vUv; uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uW;
      void main(){ vec3 c = texture2D(tSrc, vUv + vec2(-1, -1) * uTexel).rgb + texture2D(tSrc, vUv + vec2(1, -1) * uTexel).rgb + texture2D(tSrc, vUv + vec2(-1, 1) * uTexel).rgb + texture2D(tSrc, vUv + vec2(1, 1) * uTexel).rgb;
        gl_FragColor = vec4(sane(c * 0.25 * uW), 1.0); }`, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uW: { value: 1 } }, { blending: THREE.AdditiveBlending, transparent: true });
    this.mFinal = fsMat(`varying vec2 vUv; uniform sampler2D tScene; uniform sampler2D tBloom; uniform float uBloom; uniform float uExposure; uniform float uVig; uniform float uTime; uniform vec2 uRes; uniform float uGrain; uniform vec3 uTint; uniform float uCorner;
      vec3 RRTAndODTFit(vec3 v){ vec3 a = v * (v + 0.0245786) - 0.000090537; vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081; return a / b; }
      vec3 aces(vec3 color){
        const mat3 inM = mat3(vec3(0.59719, 0.07600, 0.02840), vec3(0.35458, 0.90834, 0.13383), vec3(0.04823, 0.01566, 0.83777));
        const mat3 outM = mat3(vec3(1.60475, -0.10208, -0.00327), vec3(-0.53108, 1.10813, -0.07276), vec3(-0.07367, -0.00605, 1.07602));
        color = inM * color; color = RRTAndODTFit(color); color = outM * color; return clamp(color, 0.0, 1.0); }
      float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      void main(){
        vec3 c = sane(texture2D(tScene, vUv).rgb); vec3 b = sane(texture2D(tBloom, vUv).rgb);
        c += b * uBloom;
        vec2 q = vUv - 0.5; float asp = uRes.x / uRes.y; q.x *= mix(1.0, asp, 0.5);
        float v = smoothstep(0.95, 0.25, length(q)); c *= mix(1.0, v, uVig);
        // canto inferior esquerdo mais calmo (título da abertura)
        c *= 1.0 - uCorner * smoothstep(0.75, 0.05, length((vUv - vec2(0.0, 0.0)) * vec2(1.25, 1.6)));
        c *= uExposure / 0.6;
        c = aces(c);
        // gradação: sombras azul-petróleo, altas luzes quentes
        float l = dot(c, vec3(0.299, 0.587, 0.114));
        c = mix(c, c * uTint, (1.0 - l) * 0.55);
        c = pow(max(c, vec3(1e-5)), vec3(1.0 / 2.2));
        c += (hash(vUv * uRes + fract(uTime) * 91.0) - 0.5) * uGrain;
        gl_FragColor = vec4(c, 1.0); }`,
      { tScene: { value: null }, tBloom: { value: null }, uBloom: U.bloom, uExposure: U.exposure, uVig: U.vignette, uTime: U.time, uRes: { value: new THREE.Vector2(1, 1) }, uGrain: { value: 0.022 }, uCorner: U.corner, uTint: U.tint });
    this.sets = new Map();
    this.bloomOn = true; this.msaa = 4;
  }
  // conjunto de alvos por tamanho (principal e miniaturas)
  targets(key, w, h) {
    let s = this.sets.get(key);
    const samples = key === 'main' ? this.msaa : 0;
    if (s && s.w === w && s.h === h && s.samples === samples) return s;
    if (s) this.free(s);
    s = { w, h, samples, scene: new THREE.WebGLRenderTarget(w, h, { type: this.type, colorSpace: this.colorSpace, depthBuffer: true, samples }), mips: [] };
    let mw = Math.max(2, w >> 1), mh = Math.max(2, h >> 1);
    for (let i = 0; i < 5 && mw >= 2 && mh >= 2; i++) { s.mips.push(new THREE.WebGLRenderTarget(mw, mh, { type: this.type, colorSpace: this.colorSpace, depthBuffer: false })); mw = Math.max(1, mw >> 1); mh = Math.max(1, mh >> 1); }
    this.sets.set(key, s); return s;
  }
  free(s) { s.scene.dispose(); s.mips.forEach((m) => m.dispose()); s.out?.dispose(); }
  pass(mat, target) { this.tri.material = mat; this.r.setRenderTarget(target); this.r.render(this.tri, this.cam); }
  // Cena já renderizada em set.scene → bloom → saída (tela se out=null)
  finish(set, out) {
    const r = this.r, mips = set.mips, useBloom = this.bloomOn && mips.length > 1;
    const ac = r.autoClear; r.autoClear = false;
    if (useBloom) {
      this.mPre.uniforms.tSrc.value = set.scene.texture; this.mPre.uniforms.uTexel.value.set(0.5 / mips[0].width, 0.5 / mips[0].height);
      r.setRenderTarget(mips[0]); r.clear(); this.pass(this.mPre, mips[0]);
      for (let i = 1; i < mips.length; i++) { this.mDown.uniforms.tSrc.value = mips[i - 1].texture; this.mDown.uniforms.uTexel.value.set(1 / mips[i - 1].width, 1 / mips[i - 1].height); this.pass(this.mDown, mips[i]); }
      for (let i = mips.length - 1; i > 0; i--) { this.mUp.uniforms.tSrc.value = mips[i].texture; this.mUp.uniforms.uTexel.value.set(0.5 / mips[i].width, 0.5 / mips[i].height); this.mUp.uniforms.uW.value = 1.0; this.pass(this.mUp, mips[i - 1]); }
    }
    const f = this.mFinal.uniforms; f.tScene.value = set.scene.texture; f.tBloom.value = mips[0].texture; f.uRes.value.set(set.w, set.h);
    const keep = this.U.bloom.value; if (!useBloom) this.U.bloom.value = 0;
    this.pass(this.mFinal, out);
    this.U.bloom.value = keep; r.autoClear = ac;
  }
  dispose() { for (const s of this.sets.values()) this.free(s); this.sets.clear(); for (const m of [this.mPre, this.mDown, this.mUp, this.mFinal]) m.dispose(); this.tri.geometry.dispose(); }
}
