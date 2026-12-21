// Câmera: definição dos shots, voo cinematográfico (Bézier na posição + mira interpolada), navegação do mapa e olhar do assento.
import * as THREE from 'three';
import { clamp, lerp, smoothstep, easeInOut, damp, bounds } from './util.js';
import { frameFachada, FACHADA, LAYOUT } from './fachada.js';
import { CEIL, CUT } from './arch.js';
import { ROOF } from './roof.js';
import { TELAO } from './palco.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const DEG = Math.PI / 180;
const _tg = new THREE.Vector3(), _up = new THREE.Vector3();
const MAP_FOV = 26, MAP_TILT = 17 * DEG; // inclinação em relação à vertical
const FLY_TOP = CEIL - ROOF.COLLAR_DROP - 0.35; // teto dos voos entre tomadas do salão (5,0 m com o forro a 6,4 m)
// Abertura (hero): da rua, olhando a fachada como no render da maquete: câmera nivelada (verticais retas) e o centro
// óptico deslocado na vertical, o que põe a fachada na faixa livre da interface sem inclinar a câmera. Posição em
// coordenadas medidas: x = x da planta (como em LAYOUT), h = altura (0 = patamar), d = distância da parede para a rua,
// yaw em graus (+ = para a direita; ponto de partida). O fov, o centro óptico e o ajuste fino do yaw saem do enquadramento
// (heroFit): a fachada inteira (da ponta esquerda à quina, com cúpula, portas, bloco do logo, escadas e canteiros) cabe no
// retângulo livre rect(W, H) — entre a barra de cima e o bloco do título/agenda, medidos nas telas de 360 a 1440 px —,
// centrada nele e o maior possível.
// desk: computador e tablet deitado; short: celular deitado; port: celular em pé.
// Os três partem do quadro f_01 da maquete (x −11,07, d 18,93, 1,2 m, yaw 17,4°: a fachada de viés, como no vídeo) e recuam
// pela mesma linha de visada só o necessário para o conjunto caber no retângulo livre sem passar do campo horizontal da
// maquete (back, 90°: f = 424 px em 848 px).
const F01 = { x: -11.07, d: 18.93, yaw: 17.4, back: 90 };
export const HERO = {
  // computador baixo (notebook de ~650 px, prévia 1200×630): não sobra faixa acima do título; a fachada vai para a
  // direita da coluna do título, acima dos cartões da agenda
  desk: { ...F01, h: 1.2, drift: 0.12, rect: (W, H) => (H - 474 - 182 >= 120 ? [0.035 * W, 182, 0.965 * W, H - 474] : [Math.max(0.42 * W, 540), 130, 0.965 * W, H - 280]) },
  short: { ...F01, h: 1.2, drift: 0.08, rect: (W, H) => [0.24 * W, 126, 0.975 * W, H - 210] },
  port: { ...F01, h: 1.6, drift: 0.08, rect: (W, H) => [0.04 * W, 182, 0.96 * W, H - (H < 780 ? 366 : 446)] },
  // luz quente na borda do canteiro, à frente do tronco (LAYOUT.arvore + dx/dw), mirando a copa; só de noite (index.js)
  light: { dx: 0, y: 0.75, dw: 1.95, k: 12 },
};
// peças que precisam aparecer inteiras na abertura (x da planta, y, d) e a esfera da cúpula
const HERO_PTS = (() => {
  const P = [], E = LAYOUT.escadas, ds = FACHADA.PATAMAR + 4 * FACHADA.PISO, c = LAYOUT.canto[1], T = FACHADA.TOPO, A = FACHADA.ABA;
  for (let i = 0; i <= 12; i++) { const x = -25 + (c + 25) * i / 12; P.push([x, T, A], [x, T - FACHADA.FAIXA, A]); }
  for (const [a, b] of E) for (const x of [a, (a + b) / 2, b]) P.push([x, FACHADA.CALCADA_Y, ds], [x, 0, FACHADA.PATAMAR]);
  for (const x of LAYOUT.totem) P.push([x, 0, FACHADA.TOTEM.W], [x, FACHADA.TOTEM.Y, FACHADA.TOTEM.W]);
  for (const x of [LAYOUT.portas[0][0], LAYOUT.portas[4][1]]) P.push([x, 0, 0], [x, FACHADA.PORTA, 0]);
  P.push([c, 0, A], [c, T, A], [LAYOUT.canteiros[1][0], FACHADA.CALCADA_Y, FACHADA.CANTEIRO.W], [LAYOUT.canteiros[2][1], FACHADA.CALCADA_Y, FACHADA.CANTEIRO.W]);
  return P;
})();

export class Rig {
  constructor(venue, arch, places) {
    this.venue = venue; this.arch = arch; this.places = places;
    this.cam = new THREE.PerspectiveCamera(45, 1.6, 0.25, 600);
    this.w = 1280; this.h = 800;
    this.shot = 'hero'; this.pose = null;          // pose de destino (pos, quat, fov)
    this.fly = null;                               // voo em andamento
    this.mapMix = 0;                               // 0 = cinematográfico, 1 = vista de cima (iluminação)
    this.cut = 0;                                  // 0 = prédio inteiro, 1 = corte tipo maquete (paredes baixas, sem teto)
    this.corner = 0;                               // escurecimento do canto do título (abertura)
    this.out = 0;                                  // 1 = câmera na rua (abertura), 0 = no salão ou no mapa
    this.shift = 0.5;                              // altura do centro óptico (fração da tela; 0,5 = meio)
    this.F = frameFachada(venue);                  // referencial da fachada (lado da rua)
    this.look = { yaw: 0, pitch: 0, cy: 0, cp: 0 }; // olhar do assento (alvo e atual, graus)
    this.map = null;                               // estado de navegação do mapa
    this.t = 0; this.arrivedAt = 0;
    const ob = bounds(venue.outline);
    // caixa do prédio incluindo os nichos externos (bar do fundo, saída oeste)
    for (const r of [...venue.bars, ...venue.exits]) { ob.x0 = Math.min(ob.x0, r.x - r.w / 2); ob.x1 = Math.max(ob.x1, r.x + r.w / 2); ob.z0 = Math.min(ob.z0, r.z - r.d / 2); ob.z1 = Math.max(ob.z1, r.z + r.d / 2); }
    this.bbox = ob;
    this.pose = this.resolve('hero'); this.apply(this.pose);
  }
  get aspect() { return this.w / this.h; }
  get portrait() { return this.aspect < 0.9; }

  // ---------- shots
  lookPose(pos, target, fov, extra = {}) {
    const m = new THREE.Matrix4().lookAt(pos, target, V(0, 1, 0));
    return { pos: pos.clone(), quat: new THREE.Quaternion().setFromRotationMatrix(m), fov, target: target.clone(), ...extra };
  }
  // fov vertical que garante um fov horizontal mínimo (retrato) sem passar de um teto
  vfov(base, minH, cap = 80) { const need = 2 * Math.atan(Math.tan((minH * DEG) / 2) / this.aspect) / DEG; return clamp(Math.max(base, need), base, cap); }

  resolve(shot, aspectOverride, plain = false) {
    const keepW = this.w, keepH = this.h;
    if (aspectOverride) { this.w = aspectOverride * 1000; this.h = 1000; }
    try { return this._resolve(shot, plain); } finally { this.w = keepW; this.h = keepH; }
  }
  _resolve(shot, plain) {
    const P = this.portrait, st = this.venue.stage, fz = st.focus[1], A = this.arch.anchors;
    if (shot === 'hero') {
      // palco/telão embaixo e o círculo do teto retrátil no alto do quadro (dá para ver o céu quando abre). A metade que abre
      // é a da pista, mais perto da câmera. No celular em pé a câmera fica entre os dois pilares, longe o bastante do da direita
      // para ele não cobrir o telão quando a câmera balança e perto o bastante do círculo para ver, por cima da metade fixa
      // (palco), o céu que aparece da esquerda para a direita.
      // Celular deitado (tela baixa): a mira sobe para o céu da metade aberta não ficar atrás das abas.
      const short = !P && this.h < 520, h = P ? HERO.port : short ? HERO.short : HERO.desk, F = this.F, L = HERO.light;
      const fit = this.heroFit(h), yw = fit.yaw * DEG;
      // nivelada; a mira fica 8 m para dentro da parede (no salão): no voo de volta, a câmera sai olhando para a fachada
      const D = (fit.d + 8) / Math.cos(yw), pos = F.X(fit.x, h.h, fit.d), tgt = F.X(fit.x + Math.sin(yw) * D, h.h, fit.d - Math.cos(yw) * D);
      const lp = F.X(LAYOUT.arvore[0] + L.dx, L.y, LAYOUT.arvore[1] + L.dw);
      return this.lookPose(pos, tgt, fit.fov, { drift: h.drift, mapMix: 0, corner: 0.7, out: 1, light: { pos: lp, k: L.k }, shift: fit.shift });
    }
    if (shot === 'stage') {
      // telão (1,8–5,2 m) logo abaixo do tambor vermelho (5,35–6,74 m) e a cúpula por cima: a câmera fica um pouco acima das
      // cabeças do público e mira o meio do telão (com o forro a 9,2 m ela ficava a 1,75 m e mirava 4,6–5,4 m)
      return P ? this.lookPose(V(-4.5, 2.4, fz + 2.2), V(-28, 3.9, fz), this.vfov(52, 40, 74), { drift: 0.35, mapMix: 0 })
        : this.lookPose(V(-7.2, 2.4, fz + 2.4), V(-28, 3.6, fz - 0.2), 46, { drift: 0.35, mapMix: 0 });
    }
    if (shot === 'bars') {
      // plano de conjunto visto do leste, baixo (~21°), enquadrando os três bares na área livre da tela
      const pts = [];
      for (const b of this.venue.bars) {
        const i = A[b.id + ':info']; if (!i) continue;
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) pts.push(V(i.x + sx * i.w / 2, i.h, i.z + sz * i.d / 2), V(i.x + sx * i.w / 2, i.h + 3.2, i.z + sz * i.d / 2));
        if (A[b.id] && A[b.id].isVector3) pts.push(A[b.id].clone());
      }
      if (!pts.length) return null;
      const el = (P ? 30 : 21) * DEG, dir = V(Math.cos(el), Math.sin(el), 0.10).normalize(), fov = P ? 46 : 44, w = this.w, h = this.h;
      const rect = plain ? { x0: w * 0.06, x1: w * 0.94, y0: h * 0.1, y1: h * 0.9 } : { x0: w * 0.08, x1: w * 0.92, y0: Math.min(110, h * 0.2), y1: h * (P ? 0.66 : 0.72) };
      const r = this.fitPts(pts, dir, fov, rect);
      return this.lookPose(r.T.clone().addScaledVector(dir, r.d), r.T, fov, { drift: 0.3, mapMix: 0.3, cut: 0, high: true });
    }
    if (shot.startsWith('bar:')) {
      const info = A[shot.slice(4) + ':info']; if (!info) return null;
      if (info.island) {
        const p = V(info.x - info.w / 2 - (P ? 9.5 : 6.2), info.h + 2.35, info.z + info.d / 2 + (P ? 5.5 : 3.6));
        return this.lookPose(p, V(info.x - 0.4, info.h + 2.6, info.z + 0.6), this.vfov(44, 40, 70), { drift: 0.25, mapMix: 0 });
      }
      const [fx, fzz] = info.f, [tx, tz] = info.t, d = P ? 6.4 : 4.3, side = info.len * (P ? 0.36 : 0.4);
      if (info.sign) { // bar ao lado do palco: mais recuado e olhando mais alto, para o letreiro do teto caber no quadro (como na foto do cliente)
        // no celular em pé, a 11,5 m a câmera caía atrás do murinho do lounge ao lado do palco (só se via a parede): fica
        // a 9,7 m e um pouco mais alta, por cima das mesas, ainda bem abaixo do pé do tambor
        const dd = P ? 9.7 : 7.6, ps = V(info.x + fx * dd + tx * info.len * 0.46, info.h + (P ? 2.6 : 1.5), info.z + fzz * dd + tz * info.len * 0.46);
        return this.lookPose(ps, V(info.x - tx * info.len * 0.05, info.h + 2.25, info.z - tz * info.len * 0.05), this.vfov(50, 44, 74), { drift: 0.25, mapMix: 0,
          light: { pos: V(info.x + fx * 2.6, info.h + 2.7, info.z + fzz * 2.6), k: 40 } });
      }
      const p = V(info.x + fx * d + tx * side, info.h + 1.95, info.z + fzz * d + tz * side);
      return this.lookPose(p, V(info.x - tx * info.len * 0.12, info.h + 1.5, info.z - tz * info.len * 0.12), this.vfov(44, 40, 70), { drift: 0.25, mapMix: 0,
        light: { pos: V(info.x + fx * 2.6 + tx * info.len * 0.1, info.h + 2.7, info.z + fzz * 2.6 + tz * info.len * 0.1), k: 95 } });
    }
    if (shot.startsWith('seat:')) {
      const r = this.places.byId.get(shot.slice(5)); if (!r) return null;
      const tgt = V(st.focus[0], st.h + 1.0, fz);
      // quem senta colado no palco olharia quase para o teto: limita a subida do olhar a ~22° (o telão continua inteiro no fov)
      { const d = Math.hypot(tgt.x - r.eye.x, tgt.z - r.eye.z); tgt.y = Math.min(tgt.y, r.eye.y + d * Math.tan(22 * DEG)); }
      const fov = P ? 76 : clamp(2 * Math.atan(Math.tan(43 * DEG) / this.aspect) / DEG, 46, 72);
      return this.lookPose(r.eye, tgt, fov, { seat: r, mapMix: 0 });
    }
    if (shot === 'map' || shot.startsWith('level:')) {
      const level = shot === 'map' ? null : shot.slice(6);
      if (level && !(level in this.arch.LH)) return null;
      const home = this.mapHome(level, plain);
      return { ...this.mapPose(home.cx, home.cz, home.zoom, plain), map: true, level, home, mapMix: 1, cut: 1 };
    }
    if (shot.startsWith('look:')) { // pose livre, para conferir o modelo: look:x,y,z:tx,ty,tz[:fov[:cy]]
      // cy (opcional): altura do centro óptico em fração da tela (0,5 = meio). Com a câmera nivelada e cy ≠ 0,5 a imagem
      // desliza na vertical sem inclinar as verticais (perspectiva de 2 pontos, como o render da maquete)
      const parts = shot.slice(5).split(':').map((s) => s.split(','));
      if (parts.length < 2 || parts.length > 4 || parts.some((q) => q.some((s) => s.trim() === ''))) return null;
      const [p, t, f, c] = parts.map((q) => q.map(Number));
      if (p.length !== 3 || t.length !== 3 || [...p, ...t].some((n) => !isFinite(n))) return null;
      const fov = f ? f[0] : 60, pos = V(p[0], p[1], p[2]), tgt = V(t[0], t[1], t[2]);
      if (!(fov >= 5 && fov <= 150) || pos.distanceToSquared(tgt) < 1e-6 || (c && !(c[0] > 0 && c[0] < 1))) return null;
      // câmera na rua (na frente da fachada e abaixo da cornija, de onde não se vê por cima dela): visual de fora, como na
      // abertura; mais alto, vale o de dentro (o salão inteiro à vista)
      const l = this.F.local(pos), out = l.w > 0.5 && pos.y < FACHADA.TOPO - 0.5 ? 1 : 0;
      return this.lookPose(pos, tgt, fov, { drift: 0, mapMix: 0, out, shift: c ? c[0] : null });
    }
    return null;
  }

  // enquadramento da abertura: com a câmera nivelada em (x, h, d) olhando em yaw, acha a distância focal e a altura do
  // centro óptico que põem HERO_PTS e o contorno da cúpula dentro de h.rect(W, H), o maior possível (fórmula fechada)
  heroFit(h) {
    const W = this.w, H = this.h, [x0, y0, x1, y1] = h.rect(W, H);
    const fit = (yawDeg, hx, hd) => {
      const yw = yawDeg * DEG, cs = Math.cos(yw), sn = Math.sin(yw);
      let qx0 = Infinity, qx1 = -Infinity, qy0 = Infinity, qy1 = -Infinity;
      const add = (x, y, d) => { const rx = x - hx, ry = y - h.h, rz = d - hd, z = rx * sn - rz * cs; if (z < 0.5) return;
        const qx = (rx * cs + rz * sn) / z, qy = ry / z; qx0 = Math.min(qx0, qx); qx1 = Math.max(qx1, qx); qy0 = Math.min(qy0, qy); qy1 = Math.max(qy1, qy); };
      for (const p of HERO_PTS) add(p[0], p[1], p[2]);
      // ponta esquerda real da marquise (a fachada vai até a ponta do prédio, F.u0): inteira na tela, nunca cortada na borda
      { const xL = this.F.u0 - this.F.ux(0) - 0.3, T = FACHADA.TOPO, A = FACHADA.ABA;
        for (let i = 0; i <= 4; i++) { const x = xL + (-25 - xL) * i / 4; add(x, T, A); add(x, T - FACHADA.FAIXA, A); add(x, FACHADA.CALCADA_Y, FACHADA.PATAMAR + 2); } }
      // contorno da cúpula (esfera da maquete) acima da faixa: círculo de tangência visto da câmera
      { const C = FACHADA.CUPULA, c = V(LAYOUT.ANCORA - hx, C.Y - h.h, C.W - hd), L = c.length(), v = c.clone().divideScalar(L);
        const rs = C.R * Math.sqrt(L * L - C.R * C.R) / L, cc = v.clone().multiplyScalar(L - C.R * C.R / L);
        const a = v.clone().cross(V(0, 1, 0)).normalize(), b = a.clone().cross(v);
        for (let i = 0; i < 48; i++) { const t = (i / 48) * Math.PI * 2, p = cc.clone().addScaledVector(a, rs * Math.cos(t)).addScaledVector(b, rs * Math.sin(t));
          if (p.y + h.h > FACHADA.TOPO) add(p.x + hx, p.y + h.h, p.z + hd); } }
      const fx = Math.min((W / 2 - x0) / Math.max(-qx0, 1e-4), (x1 - W / 2) / Math.max(qx1, 1e-4)), fy = (y1 - y0) / Math.max(qy1 - qy0, 1e-4);
      const f = Math.max(1, Math.min(fx, fy)), cy = y0 + f * qy1 + 0.5 * ((y1 - y0) - f * (qy1 - qy0));
      return { f, cy, qx0, qx1 };
    };
    // a câmera fica na linha de visada medida e nivelada; o yaw se ajusta para o conjunto ficar no meio do retângulo livre
    // (com a ponta esquerda real da fachada, o meio do conjunto não é o do yaw medido), o que deixa a fachada maior
    const solve = (hx, hd) => {
      let yaw = h.yaw, r = fit(yaw, hx, hd);
      for (let k = 0; k < 6; k++) {
        const want = ((x0 + x1) / 2 - W / 2) / r.f, mid = (r.qx0 + r.qx1) / 2;
        if (Math.abs(mid - want) < 1e-4) break;
        yaw = clamp(yaw + (Math.atan(mid) - Math.atan(want)) / DEG, h.yaw - 25, h.yaw + 25); r = fit(yaw, hx, hd);
      }
      return { r, yaw, x: hx, d: hd };
    };
    // recuo pela linha de visada do quadro da maquete (h.yaw), de 0,5 em 0,5 m, até o campo horizontal caber em h.back
    const yb = h.yaw * DEG; let o = solve(h.x, h.d);
    for (let s = 0.5; s <= 90 && 2 * Math.atan(W / 2 / o.r.f) > h.back * DEG; s += 0.5) o = solve(h.x - Math.sin(yb) * s, h.d + Math.cos(yb) * s);
    return { fov: clamp(2 * Math.atan(H / 2 / o.r.f) / DEG, 10, 130), shift: clamp(o.r.cy / H, 0.05, 0.95), yaw: o.yaw, x: o.x, d: o.d };
  }

  // ---------- mapa: câmera de cima levemente inclinada, mesma orientação do impresso (palco à esquerda, norte em cima)
  safeRect(plain) {
    const w = this.w, h = this.h;
    if (plain) return { x0: w * 0.04, x1: w * 0.96, y0: h * 0.05, y1: h * 0.95 };
    // desktop: o quadro desce até 29 px, sem encolher (encolher faria os números virarem pontinhos em 1024×768), para as
    // bolhas do alto do mezanino (42, 43, 12) saírem de trás da barra de abas (LUGARES / PALCO / BARES, até ~130 px
    // desde que o seletor de mapa entrou sob o logo; no celular as abas vão até ~120 px).
    // Em telas mais baixas o painel de baixo não deixa folga e o quadro desce menos (com 720 px os números já são pontos).
    const side = this.portrait ? 10 : Math.max(24, w * 0.03), drop = this.portrait ? 0 : clamp((h - 700) * 0.4, 0, 29);
    return { x0: side, x1: w - side, y0: (this.portrait ? 110 : 104) + drop, y1: h * 0.7 - 8 + drop };
  }
  mapDir() { return V(0, Math.cos(MAP_TILT), Math.sin(MAP_TILT)); } // do alvo para a câmera
  mapPose(cx, cz, zoom, plain) {
    const base = this.mapBase(plain), dist = base.dist / zoom, dir = this.mapDir();
    const target = V(cx, 0, cz), pos = target.clone().addScaledVector(dir, dist);
    const m = new THREE.Matrix4().lookAt(pos, target, V(0, 0, -1));
    return { pos, quat: new THREE.Quaternion().setFromRotationMatrix(m), fov: MAP_FOV, target, zoom, cx, cz };
  }
  // enquadra uma caixa (em planta) dentro do retângulo livre da tela; devolve centro e distância
  fit(b, plain, yTop = 1.2) {
    const rect = this.safeRect(plain), w = this.w, h = this.h, dir = this.mapDir();
    const cam = new THREE.PerspectiveCamera(MAP_FOV, w / h, 0.5, 2000);
    let cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2, dist = 120;
    const pts = []; for (const x of [b.x0, b.x1]) for (const z of [b.z0, b.z1]) for (const y of [0, yTop]) pts.push(V(x, y, z));
    const v = new THREE.Vector3();
    for (let it = 0; it < 12; it++) {
      cam.position.set(cx, 0, cz).addScaledVector(dir, dist); cam.up.set(0, 0, -1); cam.lookAt(cx, 0, cz); cam.updateMatrixWorld(true);
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (const p of pts) { v.copy(p).project(cam); const sx = (v.x * 0.5 + 0.5) * w, sy = (-v.y * 0.5 + 0.5) * h; x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy); }
      const s = Math.max((x1 - x0) / (rect.x1 - rect.x0), (y1 - y0) / (rect.y1 - rect.y0));
      dist *= lerp(1, s, 0.9);
      // recentra: px → metros no plano do piso
      const wpp = (2 * dist * Math.tan((MAP_FOV * DEG) / 2)) / h;
      cx += (((x0 + x1) / 2) - (rect.x0 + rect.x1) / 2) * wpp * 0.9 / Math.max(s, 0.2);
      cz += (((y0 + y1) / 2) - (rect.y0 + rect.y1) / 2) * wpp * 0.9 / Math.max(s, 0.2) / Math.cos(MAP_TILT);
    }
    return { cx, cz, dist };
  }
  // enquadra uma nuvem de pontos olhando ao longo de -dir, dentro de um retângulo da tela (px)
  fitPts(pts, dir, fov, rect) {
    const w = this.w, h = this.h, cam = new THREE.PerspectiveCamera(fov, w / h, 0.5, 2000), v = new THREE.Vector3(), rt = new THREE.Vector3(), upv = new THREE.Vector3();
    const T = new THREE.Vector3(); for (const p of pts) T.add(p); T.multiplyScalar(1 / pts.length);
    let d = 60;
    for (let it = 0; it < 16; it++) {
      cam.position.copy(T).addScaledVector(dir, d); cam.up.set(0, 1, 0); cam.lookAt(T); cam.updateMatrixWorld(true);
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (const p of pts) { v.copy(p).project(cam); const sx = (v.x * 0.5 + 0.5) * w, sy = (-v.y * 0.5 + 0.5) * h; x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy); }
      const s = Math.max((x1 - x0) / (rect.x1 - rect.x0), (y1 - y0) / (rect.y1 - rect.y0));
      d *= lerp(1, s, 0.9);
      const wpp = (2 * d * Math.tan((fov * DEG) / 2)) / h, k = 0.8 / Math.max(s, 0.2);
      rt.setFromMatrixColumn(cam.matrixWorld, 0); upv.setFromMatrixColumn(cam.matrixWorld, 1);
      T.addScaledVector(rt, (((x0 + x1) / 2) - (rect.x0 + rect.x1) / 2) * wpp * k).addScaledVector(upv, -(((y0 + y1) / 2) - (rect.y0 + rect.y1) / 2) * wpp * k);
    }
    return { T, d };
  }
  mapBase(plain) {
    const key = `${this.w}x${this.h}:${plain ? 1 : 0}`;
    if (this._baseKey !== key || !this._base) { this._base = this.fit(this.bbox, plain, 2.4); this._baseKey = key; }
    return this._base;
  }
  mapHome(level, plain) {
    const base = this.mapBase(plain);
    if (!level || level === 'pista') return { cx: base.cx, cz: base.cz, zoom: 1 };
    const b = { x0: Infinity, z0: Infinity, x1: -Infinity, z1: -Infinity };
    for (const p of this.arch.plats) if (p.level === level) for (const [x, z] of p.poly) { b.x0 = Math.min(b.x0, x); b.x1 = Math.max(b.x1, x); b.z0 = Math.min(b.z0, z); b.z1 = Math.max(b.z1, z); }
    if (!isFinite(b.x0)) return { cx: base.cx, cz: base.cz, zoom: 1 };
    b.x0 -= 1.5; b.x1 += 1.5; b.z0 -= 1.5; b.z1 += 1.5;
    const f = this.fit(b, plain, this.arch.LH[level] + 1.2);
    return { cx: f.cx, cz: f.cz, zoom: clamp(base.dist / f.dist, 1, 2.6) };
  }
  clampMap(m) {
    const base = this.mapBase(false), b = this.bbox;
    m.zoom = clamp(m.zoom, 1, 4);
    const k = 1 - 1 / m.zoom, hx = ((b.x1 - b.x0) / 2) * k + 0.5 * k, hz = ((b.z1 - b.z0) / 2) * k * 1.25 + 0.5 * k;
    m.cx = clamp(m.cx, base.cx - hx, base.cx + hx); m.cz = clamp(m.cz, base.cz - hz, base.cz + hz);
    // o prédio é em L: os cantos da caixa podem ser vazios. Puxa o centro até o lugar mais próximo ficar bem dentro
    // do quadro (o prédio nunca sai da tela, nem com zoom máximo e arrasto extremo)
    const dist = base.dist / m.zoom, wpp = (2 * dist * Math.tan((MAP_FOV * DEG) / 2)) / this.h;
    const vx = (this.w / 2) * wpp * 0.3, vz = ((this.h / 2) * wpp * 0.3) / Math.cos(MAP_TILT);
    // centro do retângulo livre (acima do painel) no piso, relativo ao alvo da câmera
    const r = this.safeRect(false), ox = ((r.x0 + r.x1) / 2 - this.w / 2) * wpp, oz = (((r.y0 + r.y1) / 2 - this.h / 2) * wpp) / Math.cos(MAP_TILT);
    let best = null, bd = Infinity;
    for (const p of this.places.places) { const dx = (p.cx - (m.cx + ox)) / vx, dz = (p.cz - (m.cz + oz)) / vz, dd = Math.max(Math.abs(dx), Math.abs(dz)); if (dd < bd) { bd = dd; best = p; } }
    if (best && bd > 1) {
      const dx = best.cx - (m.cx + ox), dz = best.cz - (m.cz + oz);
      if (Math.abs(dx) > vx) m.cx += dx - Math.sign(dx) * vx;
      if (Math.abs(dz) > vz) m.cz += dz - Math.sign(dz) * vz;
    }
  }
  groundAt(px, py, pose) {
    // ponto do piso sob um pixel, para uma pose de mapa
    const c = this._tmpCam || (this._tmpCam = new THREE.PerspectiveCamera());
    c.fov = pose.fov; c.aspect = this.aspect; c.near = 0.5; c.far = 2000; c.updateProjectionMatrix();
    c.position.copy(pose.pos); c.quaternion.copy(pose.quat); c.updateMatrixWorld(true);
    const o = c.position, d = V((px / this.w) * 2 - 1, -(py / this.h) * 2 + 1, 0.5).unproject(c).sub(o).normalize();
    const t = -o.y / d.y; return V(o.x + d.x * t, 0, o.z + d.z * t);
  }
  inMap() { return !!(this.pose && this.pose.map); }
  mapPan(dx, dy) {
    if (!this.inMap() || !this.map) return;
    const g = this.map.goal, base = this.mapBase(false), dist = base.dist / g.zoom, wpp = (2 * dist * Math.tan((MAP_FOV * DEG) / 2)) / this.h;
    g.cx -= dx * wpp; g.cz -= (dy * wpp) / Math.cos(MAP_TILT); this.clampMap(g);
  }
  mapZoom(factor, px, py) {
    if (!this.inMap() || !this.map || !(factor > 0)) return;
    const g = this.map.goal, before = this.groundAt(px ?? this.w / 2, py ?? this.h / 2, this.mapPose(g.cx, g.cz, g.zoom));
    const z = clamp(g.zoom * factor, 1, 4);
    const after = this.groundAt(px ?? this.w / 2, py ?? this.h / 2, this.mapPose(g.cx, g.cz, z));
    g.zoom = z; g.cx += before.x - after.x; g.cz += before.z - after.z; this.clampMap(g);
  }
  mapReset() { if (this.inMap() && this.map) Object.assign(this.map.goal, this.pose.home); }

  // ---------- voo
  flyTo(shot, { duration = 1.6, immediate = false } = {}) {
    const pose = this.resolve(shot);
    if (!pose) { console.warn(`[world] shot desconhecido: ${shot}`); return null; }
    if (this.fly) { const f = this.fly; this.fly = null; f.resolve(); }
    this.shot = shot; this.pose = pose; this.look.yaw = this.look.pitch = 0;
    if (pose.map) this.map = { cur: { cx: pose.cx, cz: pose.cz, zoom: pose.zoom }, goal: { cx: pose.cx, cz: pose.cz, zoom: pose.zoom } }; else this.map = null;
    if (immediate || duration <= 0) {
      this.look.cy = this.look.cp = 0; this.mapMix = pose.mapMix; this.cut = pose.cut || 0; this.corner = pose.corner || 0; this.out = pose.out || 0; this.shift = pose.shift || 0.5; this.apply(pose); this.arrivedAt = this.t;
      return { immediate: true };
    }
    // o voo interpola posição, ponto de mira e "para cima" (não os quatérnios): a mira anda sempre por dentro do prédio,
    // então ele nunca sai do quadro no meio do caminho, mesmo entre a vista de cima e um assento
    const cq = this.cam.quaternion, fwd = V(0, 0, -1).applyQuaternion(cq);
    const from = { pos: this.cam.position.clone(), target: this.cam.position.clone().addScaledVector(fwd, this.focusDist || 20), up: V(0, 1, 0).applyQuaternion(cq),
      fov: this.cam.fov, mapMix: this.mapMix, cut: this.cut, corner: this.corner, out: this.out, shift: this.shift };
    // ponto de controle: sobe para cortar por cima quando o trajeto é longo e baixo. Entre duas tomadas dentro do salão o
    // arco não passa de FLY_TOP (abaixo do pé do tambor do teto retrátil e dos degraus do forro rebaixado). Na Bézier
    // quadrática y0 → m → y1 o ponto mais alto é (y0·y1 − m²) / (y0 + y1 − 2m); ele fica ≤ T com m ≤ T + √((T − y0)(T − y1))
    // (com y0 = y1 dá o meio da curva; com alturas diferentes o pico sai do meio e fica mais alto que nele)
    const mid = from.pos.clone().lerp(pose.pos, 0.5), d = from.pos.distanceTo(pose.pos), y0 = from.pos.y, y1 = pose.pos.y;
    const lowBoth = Math.max(y0, y1) < CEIL - 0.3;
    if (lowBoth && d > 6) {
      const cap = Math.max(y0, y1) <= FLY_TOP ? FLY_TOP + Math.sqrt((FLY_TOP - y0) * (FLY_TOP - y1)) : Math.max(y0, y1);
      mid.y = Math.max(mid.y, Math.min(Math.max(y0, y1) + d * 0.22 + 1.2, cap));
    } else if (!lowBoth) {
      // saindo do salão por cima (ou entrando): se, abaixo do forro, a curva passar rente ao tambor do teto retrátil, o
      // ponto de controle sobe e, se não bastar, vai para cima da ponta baixa (a câmera desce quase na vertical sobre ela)
      mid.y = Math.max(mid.y, lerp(y0, y1, 0.5) + Math.min(10, d * 0.08));
      const base = mid.clone(), lowEnd = y0 < y1 ? from.pos : pose.pos;
      search: for (const s of [0, 0.35, 0.7, 1]) {
        mid.set(lerp(base.x, lowEnd.x, s), base.y, lerp(base.z, lowEnd.z, s));
        for (let k = 0; k < 12; k++, mid.y += 1) if (!this.nearDrum(from, mid, pose)) break search;
      }
    }
    // da rua para dentro do salão (ou o contrário) por baixo: a curva passa por cima do prédio, sobre a entrada mais perto do
    // meio do caminho (longe da copa da árvore). Ponto W um pouco à frente da fachada e acima do forro: a câmera passa
    // olhando por cima da cornija (não para ela) e entra no salão por cima (o corte de fora sobe com ela: index.js). Com o
    // controle em 2W − (P0+P2)/2 a curva passa por W em t = 0,5.
    let cross = false;
    { const F = this.F, la = F.local(from.pos), lb = F.local(pose.pos);
      if ((la.w > 0) !== (lb.w > 0)) {
        const k = la.w / (la.w - lb.w), yc = lerp(from.pos.y, pose.pos.y, k);
        if (yc < FACHADA.TOPO + 4) {
          // W sobre a porta mais perto do meio do caminho cujo trajeto não passa pela copa da árvore (os tufos de folhas, com
          // folga); se todas passarem, W sobe acima da copa. Tudo pelas medidas (LAYOUT, CEIL): nada amarrado a um pé-direito.
          const um = lerp(la.u, lb.u, 0.5), cp = LAYOUT.copa, yW = Math.max(FACHADA.TOPO, CEIL) + 3.0, WW = 5.0;
          const ctl = (W) => W.clone().multiplyScalar(2).addScaledVector(from.pos, -0.5).addScaledVector(pose.pos, -0.5), q = V(0, 0, 0);
          // simula o voo (mesmas curvas de update): a câmera não pode entrar na copa, nem a copa ficar a menos de 6 m à frente
          // dela na direção em que olha (de perto, a copa enche a tela mesmo com a câmera do lado de fora)
          const tg = V(0, 0, 0), dir = V(0, 0, 0), s = V(0, 0, 0);
          // dentro da copa = perto de um tufo de folhas (LAYOUT.tufos: centro e raio; os cartões passam ~1 m do raio)
          const T = LAYOUT.tufos.map(([x, y, w, r]) => [F.ux(x), y, w, r]);
          const inC = (p, m = 1.6) => { const l = F.local(p); return T.some(([u, y, w, r]) => (l.u - u) ** 2 + (p.y - y) ** 2 + (l.w - w) ** 2 < (r + m) ** 2); };
          const hits = (W) => { const m = ctl(W);
            for (let i = 1; i < 150; i++) { const t = i / 150, e = easeInOut(t), a = 1 - e; q.set(0, 0, 0).addScaledVector(from.pos, a * a).addScaledVector(m, 2 * a * e).addScaledVector(pose.pos, e * e);
              if (inC(q)) return true;
              tg.copy(from.target).lerp(pose.target || pose.pos, Math.pow(easeInOut(clamp(t * 1.12, 0, 1)), 0.6)); dir.subVectors(tg, q);
              const L = dir.length(); if (L < 1e-3) continue; dir.multiplyScalar(1 / L);
              for (let k = 1.5; k <= Math.min(6, L); k += 1.5) if (inC(s.copy(q).addScaledVector(dir, k), 1.0)) return true;
              // descendo para o salão: longe do telão de 4 faces (pendurado logo abaixo do forro rebaixado; a menos de ~6 m ele
              // enche a tela, já que a câmera olha para o destino, além dele)
              if (q.y < CEIL + 3 && nearTelao(q)) return true; }
            // e sem atravessar a parede do tambor do teto retrátil (com o forro a 6,4 m, a descida passa na altura dele)
            return this.nearDrum(from, m, pose, 0.5); };
          const nearTelao = (p, mg = 6.0) => Math.hypot(Math.max(0, Math.abs(p.x - TELAO.x) - TELAO.t), Math.max(0, Math.abs(p.z - TELAO.z) - TELAO.t),
            p.y < TELAO.y0 ? TELAO.y0 - p.y : p.y > TELAO.y1 ? p.y - TELAO.y1 : 0) < mg;
          const us = LAYOUT.portas.map(([a, b]) => F.ux((a + b) / 2)).sort((p, r) => Math.abs(p - um) - Math.abs(r - um));
          // primeiro as portas a até 8 m do meio do caminho, subindo W por cima da copa se preciso (uma porta longe faz a
          // câmera cruzar o salão de viés, rente às paredes e aos painéis do alto); só depois as outras portas
          // (a primeira tentativa é a de sempre: a borda de porta mais perto do meio, 4 m à frente da parede)
          const ub = LAYOUT.portas.map(([a]) => F.ux(a)).sort((p, r) => Math.abs(p - um) - Math.abs(r - um))[0];
          const near = us.filter((u) => Math.abs(u - um) < 8), ys = [yW]; for (let y = Math.max(yW, cp[5]) + 1.5; y <= cp[5] + 9; y += 1.5) ys.push(y);
          let W = null;
          // por último, W mais perto da parede ou já sobre o salão (a descida fica mais em pé, longe do tambor e do telão)
          const lin = la.w < lb.w ? la : lb, tiers = [[[ub], 4.0], [near, WW], [us, WW], ...[2.0, 0, -3, -6].map((ww) => [us, ww]), ...[0, -3, lin.w / 2, lin.w].map((ww) => [[lin.u, um], ww])];
          for (const [L, ww] of tiers) { for (const u of L) { for (const y of ys) { const c = F.P(u, y, ww); if (!hits(c)) { W = c; break; } } if (W) break; } if (W) break; }
          if (!W) W = F.P(us[0], Math.max(yW, cp[5] + 9), WW);
          mid.copy(ctl(W)); cross = true;
        }
      } }
    let resolve; const promise = new Promise((r) => { resolve = r; });
    this.fly = { from, to: pose, mid, t: 0, dur: duration, resolve, fresh: true, cross };
    return { promise };
  }
  // a Bézier from → mid → to passa a menos de mg (0,35 m) do tambor do teto retrátil (cornija até o apoio da cúpula) num
  // trecho em que ele é desenhado (câmera abaixo de CEIL − 0,1 e o corte de maquete acima do pé dele)?
  nearDrum(from, mid, to, mg = 0.35) {
    const R = this.venue.ring, rIn = R.rIn - 0.1, rOut = R.rOut + 0.1, yB = CEIL - ROOF.COLLAR_DROP, yT = CEIL + ROOF.LEAF_Y;
    for (let i = 1; i < 2048; i++) { // (passo fino: perto das pontas a câmera sobe ou desce depressa)
      const e = i / 2048, a = 1 - e, y = a * a * from.pos.y + 2 * a * e * mid.y + e * e * to.pos.y;
      if (y > CEIL - 0.1 || y > yT + 0.35) continue;
      const cutT = smoothstep(0.1, 0.92, lerp(from.cut || 0, to.cut || 0, e));
      if (cutT > 0 && lerp(CEIL + 6, CUT, cutT) < yB) continue;
      const x = a * a * from.pos.x + 2 * a * e * mid.x + e * e * to.pos.x, z = a * a * from.pos.z + 2 * a * e * mid.z + e * e * to.pos.z;
      const r = Math.hypot(x - R.x, z - R.z), dr = r < rIn ? rIn - r : r > rOut ? r - rOut : 0, dy = y < yB ? yB - y : 0;
      if (Math.hypot(dr, dy) < mg) return true;
    }
    return false;
  }
  apply(pose) { this.focusDist = pose.target ? pose.pos.distanceTo(pose.target) : 20; this.cam.position.copy(pose.pos); this.cam.quaternion.copy(pose.quat); this.cam.fov = pose.fov; this.cam.aspect = this.aspect; this.cam.updateProjectionMatrix(); }
  setLook(yaw, pitch) { if (!isFinite(yaw) || !isFinite(pitch)) return; this.look.yaw = yaw; this.look.pitch = clamp(pitch, -35, 35); }

  resize(w, h) {
    this.w = Math.max(1, w); this.h = Math.max(1, h); this._base = null;
    if (!this.fly) {
      const pose = this.resolve(this.shot);
      if (pose) {
        if (pose.map && this.map) { // mantém o zoom relativo do usuário
          const rel = this.map.goal.zoom / (this.pose.home?.zoom || 1);
          this.map.goal = { cx: pose.cx, cz: pose.cz, zoom: pose.zoom * rel }; this.clampMap(this.map.goal); this.map.cur = { ...this.map.goal };
        }
        this.pose = pose;
      }
    } else { const pose = this.resolve(this.shot); if (pose) { this.fly.to = pose; this.pose = pose; } }
    this.cam.aspect = this.aspect; this.cam.updateProjectionMatrix();
  }

  cancel() { if (this.fly) { const f = this.fly; this.fly = null; f.resolve(); } }

  update(dt, t, realDt = dt) {
    this.t = t; const cam = this.cam; let arrived = false;
    if (this.fly) {
      const f = this.fly;
      // o relógio do voo começa no primeiro quadro depois do pedido (o quadro em curso não conta)
      if (f.fresh) f.fresh = false; else f.t = Math.min(1, f.t + realDt / f.dur);
      const e = easeInOut(f.t), a = 1 - e;
      cam.position.set(
        a * a * f.from.pos.x + 2 * a * e * f.mid.x + e * e * f.to.pos.x,
        a * a * f.from.pos.y + 2 * a * e * f.mid.y + e * e * f.to.pos.y,
        a * a * f.from.pos.z + 2 * a * e * f.mid.z + e * e * f.to.pos.z);
      // a orientação chega um pouco antes da posição (sensação de "olhar para onde vai")
      const eq = easeInOut(clamp(f.t * 1.12, 0, 1));
      if (f.t >= 1) cam.quaternion.copy(f.to.quat);
      else {
        // atravessando a fachada, a mira vai antes para o destino (a câmera olha para onde vai, não para a cornija)
        _tg.copy(f.from.target).lerp(f.to.target, f.cross ? Math.pow(eq, 0.6) : eq); _up.set(0, 1, 0).applyQuaternion(f.to.quat).multiplyScalar(eq).addScaledVector(f.from.up, 1 - eq);
        if (_up.lengthSq() < 1e-6) _up.set(0, 1, 0);
        cam.up.copy(_up.normalize()); cam.lookAt(_tg); cam.up.set(0, 1, 0);
        this.focusDist = cam.position.distanceTo(_tg);
      }
      cam.fov = lerp(f.from.fov, f.to.fov, e); this.mapMix = lerp(f.from.mapMix, f.to.mapMix, e); this.cut = lerp(f.from.cut, f.to.cut || 0, e); this.corner = lerp(f.from.corner, f.to.corner || 0, e); this.shift = lerp(f.from.shift, f.to.shift || 0.5, e);
      // atravessando a fachada, o "lado de fora" (cúpula alta e branca, luzes da rua) troca antes de a câmera chegar à cúpula
      const eo = !f.cross ? e : (f.to.out || 0) > f.from.out ? smoothstep(0.55, 0.85, f.t) : smoothstep(0.15, 0.45, f.t);
      this.out = lerp(f.from.out, f.to.out || 0, eo);
      if (f.t >= 1) { this.fly = null; this.arrivedAt = t; this.look.cy = this.look.cp = 0; arrived = true; f.resolve(); }
    } else if (this.pose) {
      const p = this.pose; this.mapMix = p.mapMix; this.cut = p.cut || 0; this.corner = p.corner || 0; this.out = p.out || 0; this.shift = p.shift || 0.5;
      if (p.map && this.map) {
        const c = this.map.cur, g = this.map.goal;
        c.cx = damp(c.cx, g.cx, 14, dt); c.cz = damp(c.cz, g.cz, 14, dt); c.zoom = damp(c.zoom, g.zoom, 12, dt);
        const mp = this.mapPose(c.cx, c.cz, c.zoom); cam.position.copy(mp.pos); cam.quaternion.copy(mp.quat); cam.fov = mp.fov; this.focusDist = mp.pos.distanceTo(mp.target);
      } else if (p.seat) {
        const L = this.look; L.cy = damp(L.cy, L.yaw, 16, dt); L.cp = damp(L.cp, L.pitch, 16, dt);
        cam.position.copy(p.pos); this.focusDist = p.pos.distanceTo(p.target);
        // yaw positivo = para a direita (rotação negativa em Y); pitch positivo = para cima
        const qy = new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), -L.cy * DEG), qp = new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), L.cp * DEG);
        // base: olhando para o palco na horizontal + inclinação original do shot preservada via pose.quat
        cam.quaternion.copy(qy).multiply(p.quat).multiply(qp);
        cam.fov = p.fov;
      } else {
        const k = p.drift || 0, tt = t - this.arrivedAt;
        this.focusDist = p.pos.distanceTo(p.target);
        if (k > 0) {
          const right = V(1, 0, 0).applyQuaternion(p.quat), amp = (p.high ? 2.2 : 1.0) * k;
          const sx = Math.sin(tt * 0.11) * 1.5 * amp, sy = Math.sin(tt * 0.083 + 1.0) * 0.28 * amp, sf = (1 - Math.cos(tt * 0.06)) * 0.9 * amp;
          const fwd = p.target.clone().sub(p.pos).normalize();
          cam.position.copy(p.pos).addScaledVector(right, sx).addScaledVector(fwd, sf); cam.position.y += sy;
          cam.up.set(0, 1, 0); cam.lookAt(p.target);
        } else { cam.position.copy(p.pos); cam.quaternion.copy(p.quat); }
        cam.fov = p.fov;
      }
    }
    cam.aspect = this.aspect;
    // centro óptico deslocado (abertura e look:…:cy): a imagem desliza na vertical sem inclinar as verticais; no voo, gradual
    const sh = this.shift;
    if (Math.abs(sh - 0.5) > 1e-4) cam.setViewOffset(1000 * this.aspect, 1000, 0, (0.5 - sh) * 1000, 1000 * this.aspect, 1000); else if (cam.view) cam.clearViewOffset();
    cam.updateProjectionMatrix(); cam.updateMatrixWorld(true);
    return arrived;
  }
}
