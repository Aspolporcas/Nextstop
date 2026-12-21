// Fachada externa e entorno (maquete do arquiteto): parede grafite com a cornija de LED vermelho no alto, bloco do logo
// que avança, portas pretas duplas (puxadores brancos em "⊔"), patamar elevado com canteiros e escadas de corrimão laranja,
// árvore grande, calçada, rua e, ao fundo, prédios de vidro e o anexo de telhado inclinado à direita.
// Tudo é montado num referencial LOCAL da fachada — u ao longo dela (esquerda → direita de quem olha da rua), y para cima,
// w para fora (em direção à rua; w = 0 é a face da parede) — e levado ao mundo por frameFachada(). Para trocar o lado da
// rua basta mudar FACHADA.LADO: a parede vai para além da parte mais saliente daquele lado (nichos inclusive) e o
// desenho (LAYOUT) se estica no comprimento dele.
// A fachada é térrea e baixa como na maquete (TOPO < pé-direito do salão). Vista de fora, o salão fica escondido (index.js)
// ou cortado rente ao topo dela, e a cúpula desce junto e pousa logo atrás da cornija (materials.js, uDomeDrop).
// Custo: 4 draw calls próprias (corpo, folhagem, prédios, LEDs), nenhuma no mapa. Na ida para a vista de cima a árvore
// recolhe (folhas caem uma a uma, galhos voltam para o pé), os prédios e a fachada afundam no chão e tudo esmaece para o
// fundo do mapa (uCut/uMapMix): nada daqui tapa os lugares e no mapa nada é desenhado.
import * as THREE from 'three';
import { Geo, rgb, rng, clamp } from './util.js';
import { drawLogo, LOGOS } from '../brand/logo.js';
import { GROUND_Y } from './arch.js';

export const FACHADA = {
  LADO: 'sul',       // lado do prédio que dá para a rua: 'sul' (z+, embaixo no mapa), 'norte', 'leste' ou 'oeste'
  RECUO: 0.45,       // folga entre a parte mais saliente do prédio (no sul, o nicho do bar do fundo) e a parede (m)
  TOPO: 6.0,         // topo da cornija (~2,2 × a altura das portas, como na maquete); a cúpula aparece logo atrás dela
  CORNIJA: 0.5,      // altura da aba da cornija
  ABA: 1.35,         // quanto a cornija avança além da parede
  BLOCO: 0.9,        // quanto o bloco do logo avança
  PATAMAR: 3.0,      // fundo do patamar (da parede até a borda que dá para a calçada)
  CALCADA_Y: -0.95,  // nível da calçada (o patamar fica no nível do salão, y = 0)
  RUA_Y: -1.1,       // nível da rua (meio-fio de 15 cm)
  CALCADA: 4.0,      // largura da calçada da frente
  RUA: 14.0,         // largura da rua
  CHAO_Y: GROUND_Y,  // chão da cidade (o plano do chão externo de arch.js)
  PORTA: 2.7,        // altura das portas
};

// Desenho ao longo da fachada, em metros a partir da ponta esquerda, para o comprimento do lado sul (67,35 m); em outro
// lado tudo é esticado na proporção. Portas e escadas: centro (u), número de portas duplas e largura da escada.
export const LAYOUT = {
  L: 67.35,
  bloco: [27.0, 35.4],                 // bloco do logo (avança FACHADA.BLOCO)
  logo: [27.6, 30.2, 2.95],            // VILA JK no bloco (pequeno, à esquerda, na altura do alto das portas): u0, u1, altura
  arvore: [37.7, 2.35],                // tronco da árvore: u e w (no canteiro da frente; a luz do pé, em camera.js, acompanha)
  portas: [[8.0, 2], [23.3, 3], [47.4, 2], [59.6, 2]],
  escadas: [[8.0, 4.4, false], [23.3, 5.2, true], [47.4, 4.6, true], [59.6, 3.8, false]],
  guarda: [[0.5, 5.4], [10.6, 20.3], [62.0, 66.6]], // guarda-corpo laranja atrás do canteiro
};

const SUN_LOCAL = new THREE.Vector3(-0.42, 0.74, 0.52).normalize(); // sol de dia: alto, à esquerda, de frente para a fachada
const RED = [1.0, 0.075, 0.025], ORANGE = [1.0, 0.3, 0.04], WARM = [1.0, 0.6, 0.3];
const mul = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
const V3 = THREE.Vector3;

// cores (lineares)
const C = {
  wall: [0.062, 0.063, 0.067], block: [0.15, 0.15, 0.155], glass: [0.010, 0.011, 0.013], frame: [0.018, 0.018, 0.02],
  white: [0.72, 0.72, 0.7], cornice: [0.03, 0.03, 0.032], stone: [0.07, 0.07, 0.072], planter: [0.05, 0.051, 0.054],
  step: [0.075, 0.075, 0.078], orange: [0.92, 0.16, 0.025], paving: [0.33, 0.33, 0.32], curb: [0.3, 0.3, 0.29],
  asphalt: [0.048, 0.049, 0.052], lane: [0.66, 0.66, 0.64], soil: [0.028, 0.02, 0.014], bark: [0.13, 0.11, 0.095],
};
// tipos de superfície (aExtra.x = tipo + 10 × grupo; grupo 1 = madeira da árvore). aExtra.y = brilho de LED próximo (noite)
const K = { matte: 0, glass: 1, paving: 2, asphalt: 3, orange: 4, bark: 5, logo: 6, soil: 7, white: 8, stone: 9 };

// ------------------------------------------------------------------ referencial da fachada
export function frameFachada(venue, lado = FACHADA.LADO) {
  const O = { sul: [0, 1], norte: [0, -1], leste: [1, 0], oeste: [-1, 0] }[lado] || [0, 1];
  const R = [O[1], -O[0]]; // direita de quem olha da rua
  const pts = venue.outline.slice();
  for (const r of [...venue.bars, ...venue.exits]) for (const sx of [-0.5, 0.5]) for (const sz of [-0.5, 0.5]) pts.push([r.x + sx * r.w, r.z + sz * r.d]);
  let wMax = -Infinity, u0 = Infinity, u1 = -Infinity;
  for (const [x, z] of pts) { wMax = Math.max(wMax, x * O[0] + z * O[1]); const u = x * R[0] + z * R[1]; u0 = Math.min(u0, u); u1 = Math.max(u1, u); }
  const w0 = wMax + FACHADA.RECUO;
  u0 -= 0.4; u1 += 0.4;
  const k = (u1 - u0) / LAYOUT.L;
  const matrix = new THREE.Matrix4().set(R[0], 0, O[0], O[0] * w0, 0, 1, 0, 0, R[1], 0, O[1], O[1] * w0, 0, 0, 0, 1);
  // frente do prédio vista da rua: para cada u, o w (local, negativo) da parede do salão ou do nicho mais saliente. Em trechos
  // de 0,25 m, juntando os iguais: [ua, ub, w]. O vão entre a fachada e o salão (piso, laje e retornos) vai só até ali.
  const toL = ([x, z]) => [x * R[0] + z * R[1], x * O[0] + z * O[1] - w0];
  const edges = venue.outline.map((p, i, a) => [toL(p), toL(a[(i + 1) % a.length])]);
  const rects = [...venue.bars, ...venue.exits].map((r) => { const c = [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]].map(([sx, sz]) => toL([r.x + sx * r.w, r.z + sz * r.d])); return [Math.min(...c.map((q) => q[0])), Math.max(...c.map((q) => q[0])), Math.max(...c.map((q) => q[1]))]; });
  const frontAt = (u) => {
    let w = -Infinity;
    for (const [a, b] of edges) { const lo = Math.min(a[0], b[0]), hi = Math.max(a[0], b[0]); if (hi - lo > 1e-6 && u >= lo && u <= hi) w = Math.max(w, a[1] + (b[1] - a[1]) * (u - a[0]) / (b[0] - a[0])); }
    for (const [ra, rb, rw] of rects) if (u >= ra && u <= rb) w = Math.max(w, rw);
    return w;
  };
  const front = [];
  { const ST = 0.25, n = Math.ceil((u1 - u0) / ST), ws = [];
    for (let i = 0; i < n; i++) ws.push(frontAt(u0 + (i + 0.5) * ST));
    // pontas (além do prédio): o valor válido mais perto
    const fst = ws.findIndex(isFinite), lst = ws.length - 1 - [...ws].reverse().findIndex(isFinite);
    for (let i = 0; i < n; i++) if (!isFinite(ws[i])) ws[i] = ws[i < fst ? fst : lst];
    for (let i = 0; i < n; i++) {
      const ua = u0 + i * ST, ub = Math.min(u1, ua + ST), prev = front[front.length - 1];
      if (prev && Math.abs(prev[2] - ws[i]) < 0.01) prev[1] = ub; else front.push([ua, ub, ws[i]]);
    } }
  return {
    lado, O, R, w0, u0, u1, k, matrix, front,
    at: (s) => u0 + s * k,                                                     // posição do LAYOUT → u
    P: (u, y, w) => new V3(R[0] * u + O[0] * (w0 + w), y, R[1] * u + O[1] * (w0 + w)), // local → mundo
    local: (p) => ({ u: p.x * R[0] + p.z * R[1], w: p.x * O[0] + p.z * O[1] - w0, y: p.y }),
    dir: (u, y, w) => new V3(R[0] * u + O[0] * w, y, R[1] * u + O[1] * w).normalize(),
  };
}

// ------------------------------------------------------------------ texturas (canvas)
function canvasTex(w, h, draw, { srgb = true } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}
// logo VILA JK em cinza sobre fundo branco (máscara multiplicada pela cor do bloco): letras ~45% do cinza do bloco
function makeLogoTex() {
  return canvasTex(1024, 256, (g, w, h) => {
    g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);
    if (LOGOS.wordmark) drawLogo(g, 'wordmark', { cx: w / 2, cy: h / 2, width: w * 0.9, color: '#6a6a6a' });
  }, { srgb: false });
}
// folhas: 2 quadros de 256² — à esquerda um cacho de folhinhas miúdas (árvore), à direita folhagem larga (canteiros)
function makeLeafTex() {
  const t = canvasTex(512, 256, (g) => {
    const r = rng(31);
    const leaf = (x, y, len, wid, ang, col, hi) => {
      g.save(); g.translate(x, y); g.rotate(ang);
      const gr = g.createLinearGradient(0, -wid, 0, wid); gr.addColorStop(0, hi); gr.addColorStop(1, col);
      g.fillStyle = gr; g.beginPath(); g.moveTo(-len / 2, 0); g.quadraticCurveTo(0, -wid, len / 2, 0); g.quadraticCurveTo(0, wid, -len / 2, 0); g.fill();
      g.strokeStyle = 'rgba(20,35,12,0.55)'; g.lineWidth = 1; g.beginPath(); g.moveTo(-len / 2, 0); g.lineTo(len / 2, 0); g.stroke();
      g.restore();
    };
    // árvore: folhas pequenas e alongadas (tipuana), tons de verde-oliva escuros, mais densas no meio
    const TREE = [['#2b4f1f', '#4f7a36'], ['#355e25', '#5f8a3e'], ['#24441a', '#43692e'], ['#3e6a2a', '#6e9a48'], ['#2f5622', '#557f3a']];
    // cacho: miolo denso e borda recortada (folhas maiores para ler de longe, sem virar chuvisco)
    for (let i = 0; i < 95; i++) {
      const a = r() * Math.PI * 2, d = Math.pow(r(), 0.8) * 100, [c0, c1] = TREE[Math.floor(r() * TREE.length)];
      leaf(128 + Math.cos(a) * d, 128 + Math.sin(a) * d * 0.85, 30 + r() * 22, 7 + r() * 5, a + (r() - 0.5) * 1.2, c0, c1);
    }
    // canteiro: folhas largas, verdes mais vivos, saindo do pé para cima
    const SH = [['#2f6a26', '#5fa040'], ['#3c7a2c', '#74b24e'], ['#285a20', '#4e8c36'], ['#3a7428', '#6fae48']];
    for (let i = 0; i < 70; i++) {
      const x = 256 + 30 + r() * 196, y = 60 + r() * 180, [c0, c1] = SH[Math.floor(r() * SH.length)];
      leaf(x, y, 34 + r() * 26, 9 + r() * 6, -Math.PI / 2 + (r() - 0.5) * 1.9, c0, c1);
    }
  });
  t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}

// ------------------------------------------------------------------ peças de geometria (referencial local: x = u, z = w)
// tronco de cone entre a e b (raios ra, rb), n lados, com normais suaves
function cone(G, a, b, ra, rb, n = 7, col = C.orange) {
  const A = new V3(...a), B = new V3(...b), d = B.clone().sub(A), L = d.length(); if (L < 1e-4) return;
  d.divideScalar(L);
  const t1 = Math.abs(d.y) < 0.9 ? new V3(0, 1, 0).cross(d).normalize() : new V3(1, 0, 0).cross(d).normalize(), t2 = d.clone().cross(t1);
  const slope = (ra - rb) / L;
  const ring = (P, r, i) => { const t = (i / n) * Math.PI * 2, c = Math.cos(t), s = Math.sin(t); const nr = t1.clone().multiplyScalar(c).addScaledVector(t2, s); return { p: P.clone().addScaledVector(nr, r), n: nr.clone().addScaledVector(d, slope).normalize() }; };
  for (let i = 0; i < n; i++) {
    const a0 = ring(A, ra, i), a1 = ring(A, ra, i + 1), b0 = ring(B, rb, i), b1 = ring(B, rb, i + 1);
    for (const q of [a0, a1, b1, a0, b1, b0]) G._v(q.p.x, q.p.y, q.p.z, q.n.x, q.n.y, q.n.z, 0, 0, col);
  }
}
// caixa alinhada pelos limites (u0..u1, y0..y1, w0..w1)
const boxR = (G, u0, u1, y0, y1, w0, w1, col) => G.box((u0 + u1) / 2, (y0 + y1) / 2, (w0 + w1) / 2, u1 - u0, y1 - y0, w1 - w0, col);
// parede em w (olha para +w) de u0 a u1, com recortes retangulares [{u0,u1,y0,y1}]
function wallHoles(G, u0, u1, w, y0, y1, holes, col) {
  const hs = holes.filter((h) => h.u1 > u0 && h.u0 < u1).sort((a, b) => a.u0 - b.u0);
  let u = u0;
  for (const h of hs) {
    if (h.u0 > u) G.wall([u, w], [h.u0, w], y0, y1, true, col);
    if (h.y1 < y1) G.wall([h.u0, w], [h.u1, w], h.y1, y1, true, col);
    if (h.y0 > y0) G.wall([h.u0, w], [h.u1, w], y0, h.y0, true, col);
    u = h.u1;
  }
  if (u < u1) G.wall([u, w], [u1, w], y0, y1, true, col);
}

// ------------------------------------------------------------------ árvore (galhos afunilados + cachos de folhas)
function buildTree(Gw, leaves, F, base, rnd) {
  const tips = [];
  const T = FACHADA.TOPO;
  // copa encostada na fachada abaixo da cornija (não atravessa a parede); acima dela pode passar por cima do telhado
  const keepOut = (p, m = 0.5) => {
    const mm = p.y > T - FACHADA.CORNIJA - 1.3 ? FACHADA.ABA + m * 0.6 : m;
    if (p.y < T + 0.8 && p.z < mm) p.z = mm + (mm - p.z) * 0.3;
    return p;
  };
  const grow = (p0, dir, len, r0, depth) => {
    let p = p0.clone(), d = dir.clone().normalize(), r = r0;
    const segs = depth === 0 ? 3 : 2, rEnd = r0 * (depth === 0 ? 0.62 : 0.55);
    for (let i = 0; i < segs; i++) {
      d.x += (rnd() - 0.5) * 0.28; d.z += (rnd() - 0.5) * 0.28; d.y += depth ? -0.04 : 0.03; d.normalize();
      const q = keepOut(p.clone().addScaledVector(d, len / segs)), r1 = r0 + (rEnd - r0) * ((i + 1) / segs);
      cone(Gw, [p.x, p.y, p.z], [q.x, q.y, q.z], r, r1, depth === 0 ? 8 : depth === 1 ? 6 : 5);
      if (depth >= 1) tips.push({ p: p.clone().lerp(q, 0.5), s: depth === 1 ? 0.7 : 0.9 });
      p = q; r = r1;
    }
    if (depth >= 2) { tips.push({ p: p.clone(), s: 1.0 }); return; }
    const n = depth === 0 ? 3 : 2 + (rnd() < 0.6 ? 1 : 0);
    const a0 = rnd() * Math.PI * 2;
    for (let k = 0; k < n; k++) {
      // filhos abrem para fora e se deitam (copa larga, em guarda-chuva, como a tipuana da maquete)
      const az = a0 + (k / n) * Math.PI * 2 + (rnd() - 0.5) * 0.8, tilt = (depth === 0 ? 0.55 : 0.75) + rnd() * 0.35;
      const side = new V3(Math.cos(az), 0, Math.sin(az));
      const nd = d.clone().multiplyScalar(Math.cos(tilt)).addScaledVector(side, Math.sin(tilt));
      nd.y = Math.max(nd.y, depth === 0 ? 0.35 : 0.12);
      grow(p, nd, len * (depth === 0 ? 0.8 : 0.72) * (0.85 + rnd() * 0.3), r * 0.72, depth + 1);
    }
  };
  // tronco curto e torto que se abre em quatro pernadas desiguais (como a árvore da maquete), mais para os lados
  const fork = base.clone().add(new V3(0.25, 1.9, 0.15));
  cone(Gw, [base.x, base.y - 0.1, base.z], [base.x + 0.08, base.y + 0.8, base.z + 0.05], 0.48, 0.34, 10); // colo
  cone(Gw, [base.x + 0.08, base.y + 0.8, base.z + 0.05], [fork.x, fork.y, fork.z], 0.34, 0.28, 9);
  const legs = [[2.6, 0.42, 5.6, 0.2], [0.9, 0.18, 6.4, 0.22], [4.4, 0.5, 4.9, 0.17], [5.6, 0.3, 5.4, 0.16]]; // azimute, inclinação, comprimento, raio
  for (const [az, lean, len, r] of legs) {
    const dir = new V3(Math.cos(az) * Math.sin(lean), Math.cos(lean), Math.sin(az) * Math.sin(lean) * 0.55);
    grow(fork.clone(), dir, len * (0.9 + rnd() * 0.2), r, 0);
  }
  // cachos: cartões de folha em volta de cada ponta (normais puxadas para fora do centro da copa)
  const cen = new V3(); for (const t of tips) cen.add(t.p); cen.multiplyScalar(1 / tips.length); cen.y -= 1.0;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const t of tips) {
    const n = Math.round(11 * t.s + rnd() * 5);
    for (let i = 0; i < n; i++) {
      const off = new V3(rnd() - 0.5, (rnd() - 0.3) * 0.75, rnd() - 0.5).multiplyScalar(3.0 * t.s);
      const c = keepOut(t.p.clone().add(off), 0.9);
      const size = (1.5 + rnd() * 0.9) * (0.8 + 0.2 * t.s);
      leaves.card(c, size, cen, rnd, 1);
      x0 = Math.min(x0, c.x); x1 = Math.max(x1, c.x); y0 = Math.min(y0, c.y); y1 = Math.max(y1, c.y); z0 = Math.min(z0, c.z); z1 = Math.max(z1, c.z);
    }
  }
  // elipsoide da copa (local) para a sombra de dia
  return { c: new V3((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), r: new V3((x1 - x0) / 2 + 0.4, (y1 - y0) / 2 + 0.4, (z1 - z0) / 2 + 0.4) };
}

// acumulador de cartões de folha: posição, normal, uv, cor, centro do cartão (aC) e (sorteio, grupo) (aR)
function leafGeo() {
  const p = [], n = [], uv = [], c = [], ac = [], ar = [];
  const v = (P, N, U, col, cen, r) => { p.push(P.x, P.y, P.z); n.push(N.x, N.y, N.z); uv.push(U[0], U[1]); c.push(col[0], col[1], col[2]); ac.push(cen.x, cen.y, cen.z); ar.push(r[0], r[1]); };
  const quad = (cen, ax, ay, N, tile, col, r) => {
    const u0 = tile * 0.5 + 0.004, u1 = tile * 0.5 + 0.496;
    const A = cen.clone().sub(ax).sub(ay), B = cen.clone().add(ax).sub(ay), Cc = cen.clone().add(ax).add(ay), D = cen.clone().sub(ax).add(ay);
    v(A, N, [u0, 0.004], col, cen, r); v(B, N, [u1, 0.004], col, cen, r); v(Cc, N, [u1, 0.996], col, cen, r);
    v(A, N, [u0, 0.004], col, cen, r); v(Cc, N, [u1, 0.996], col, cen, r); v(D, N, [u0, 0.996], col, cen, r);
  };
  return {
    // cartão da árvore: orientação sorteada; normal = mistura do raio da copa com a face (sombreado de volume)
    card(cen, size, canopyC, rnd, grp) {
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rnd() * Math.PI, rnd() * Math.PI * 2, rnd() * Math.PI));
      const ax = new V3(size / 2, 0, 0).applyQuaternion(q), ay = new V3(0, size / 2, 0).applyQuaternion(q);
      const rad = cen.clone().sub(canopyC).normalize(), N = rad.clone().multiplyScalar(0.85).add(new V3(0, 0.25, 0)).normalize();
      // oclusão: mais escuro para dentro e para baixo da copa
      const ao = clamp(0.55 + 0.45 * cen.distanceTo(canopyC) / 6.5, 0.45, 1.0) * (0.85 + 0.15 * clamp((cen.y - canopyC.y) / 4 + 0.5, 0, 1));
      const tint = 0.82 + rnd() * 0.36, col = [ao * tint * (0.95 + rnd() * 0.1), ao * tint, ao * tint * (0.9 + rnd() * 0.15)];
      quad(cen, ax, ay, N, 0, col, [rnd(), grp]);
    },
    // touceira do canteiro: dois cartões em X, em pé
    tuft(cen, w, h, rnd) {
      const a = rnd() * Math.PI, col = [0.85 + rnd() * 0.3, 0.85 + rnd() * 0.3, 0.8 + rnd() * 0.3].map((x) => x * 0.9);
      const top = cen.clone().add(new V3(0, h / 2, 0));
      for (const da of [0, Math.PI / 2]) {
        const ax = new V3(Math.cos(a + da) * w / 2, 0, Math.sin(a + da) * w / 2), ay = new V3(0, h / 2, 0);
        quad(top, ax, ay, new V3(0, 1, 0), 1, col, [rnd(), 0]);
      }
    },
    build(matrix) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
      g.setAttribute('aC', new THREE.Float32BufferAttribute(ac, 3)); g.setAttribute('aR', new THREE.Float32BufferAttribute(ar, 2));
      g.applyMatrix4(matrix);
      // o centro do cartão também vai para o mundo
      const A = g.attributes.aC, t = new V3(); for (let i = 0; i < A.count; i++) { t.fromBufferAttribute(A, i).applyMatrix4(matrix); A.setXYZ(i, t.x, t.y, t.z); }
      g.computeBoundingSphere();
      return g;
    },
  };
}

// ------------------------------------------------------------------ prédios (caixas com janelas procedurais no shader)
// aT = (sorteio, estilo, altura do andar, largura da janela). Estilos: 0 pele de vidro, 1 faixas horizontais, 2 malha de
// montantes, 3 reboco (vizinhos). uv = (metros ao longo da face, metros desde o chão).
function towerGeo() {
  const p = [], n = [], uv = [], at = [];
  const v = (P, N, U, T) => { p.push(P[0], P[1], P[2]); n.push(N[0], N[1], N[2]); uv.push(U[0], U[1]); at.push(T[0], T[1], T[2], T[3]); };
  const quad = (A, B, Cc, D, N, uA, uB, T) => { v(A, N, uA, T); v(B, N, [uB[0], uA[1]], T); v(Cc, N, uB, T); v(A, N, uA, T); v(Cc, N, uB, T); v(D, N, [uA[0], uB[1]], T); };
  return {
    // caixa (cx, cz, largura, fundo, y0, y1, giro), sem fundo
    box(cx, cz, w, d, y0, y1, ry, T) {
      const c = Math.cos(ry), s = Math.sin(ry), P = (a, b, y) => [cx + a * c - b * s, y, cz + a * s + b * c];
      const hw = w / 2, hd = d / 2, H0 = y0 - FACHADA.CHAO_Y, H1 = y1 - FACHADA.CHAO_Y;
      const faces = [[[-hw, hd], [hw, hd], [0, 1]], [[hw, hd], [hw, -hd], [1, 0]], [[hw, -hd], [-hw, -hd], [0, -1]], [[-hw, -hd], [-hw, hd], [-1, 0]]];
      let acc = 0;
      for (const [a, b, nn] of faces) {
        const L = Math.hypot(b[0] - a[0], b[1] - a[1]), N = [nn[0] * c - nn[1] * s, 0, nn[0] * s + nn[1] * c];
        quad(P(a[0], a[1], y0), P(b[0], b[1], y0), P(b[0], b[1], y1), P(a[0], a[1], y1), N, [acc, H0], [acc + L, H1], T); acc += L;
      }
      quad(P(-hw, hd, y1), P(hw, hd, y1), P(hw, -hd, y1), P(-hw, -hd, y1), [0, 1, 0], [0, 0], [w, d], [T[0], 4, T[2], T[3]]);
    },
    // telhado de duas águas (cumeeira ao longo de a), por cima de uma caixa
    gable(cx, cz, w, d, y0, rise, ry, T) {
      const c = Math.cos(ry), s = Math.sin(ry), P = (a, b, y) => [cx + a * c - b * s, y, cz + a * s + b * c];
      const hw = w / 2, hd = d / 2, y1 = y0 + rise, R4 = [T[0], 4, T[2], T[3]];
      const nf = new V3(0, hd, rise).normalize(), nb = new V3(0, hd, -rise).normalize();
      const rot = (x, y, z) => [x * c - z * s, y, x * s + z * c];
      quad(P(-hw, hd, y0), P(hw, hd, y0), P(hw, 0, y1), P(-hw, 0, y1), rot(nf.x, nf.y, nf.z), [0, 0], [w, hd], R4);
      quad(P(hw, -hd, y0), P(-hw, -hd, y0), P(-hw, 0, y1), P(hw, 0, y1), rot(nb.x, nb.y, nb.z), [0, 0], [w, hd], R4);
      const H0 = y0 - FACHADA.CHAO_Y;
      for (const sx of [-1, 1]) { // oitões
        const N = rot(sx, 0, 0), A = P(sx * hw, sx * hd, y0), B = P(sx * hw, -sx * hd, y0), Cc = P(sx * hw, 0, y1);
        v(A, N, [0, H0], T); v(B, N, [d, H0], T); v(Cc, N, [hd, H0 + rise], T);
      }
    },
    build(matrix) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('aT', new THREE.Float32BufferAttribute(at, 4));
      g.applyMatrix4(matrix); g.computeBoundingSphere();
      return g;
    },
  };
}

// ------------------------------------------------------------------ GLSL compartilhado
// referencial da fachada no shader: uFr = (R.x, R.z, O.x, O.z), uFw = w0 → coordenadas locais (u, w)
const FRAME_GLSL = `
  uniform vec4 uFr; uniform float uFw;
  vec2 locUW(vec3 p){ return vec2(dot(p.xz, uFr.xy), dot(p.xz, uFr.zw) - uFw); }`;
// ida para a vista de cima: a fachada (tudo acima do patamar) afunda no chão mais depressa do que o plano de corte desce,
// então ela nunca é cortada (nada de tampa nem de laje sumindo de uma vez) e no mapa sobra só um risco que esmaece
const SINK_GLSL = `
  float facSink(float cut){ return mix(1.0, 0.06, smoothstep(0.45, 0.85, cut)); }
  float towerSink(float cut){ return 1.0 - smoothstep(0.03, 0.55, cut); }`;
// fundo do mapa, igual ao do chão externo (materials.js, M.ground): halo da base da maquete à noite, papel de dia
const MAPBG_GLSL = `
  vec3 mapBg(vec3 p, sampler2D nz, float day, vec3 paper){
    float gg = smoothstep(1.0, 0.2, length((p.xz - vec2(-1.0, 0.5)) / vec2(60.0, 44.0)));
    vec2 gr = abs(fract(p.xz / 5.0) - 0.5); float gl = smoothstep(0.486, 0.5, max(gr.x, gr.y));
    float gn = texture2D(nz, p.xz * 0.045).g;
    return mix(gg * (vec3(0.02, 0.032, 0.042) * (0.7 + 0.6 * gn) + vec3(0.014, 0.024, 0.03) * gl), paper, day);
  }`;
// sombra suave da copa (elipsoide uTreeC/uTreeR, mundo) sobre um ponto, ao longo do sol; manchada pelo ruído (vãos entre folhas)
const TREE_SHADOW_GLSL = `
  uniform vec3 uTreeC; uniform vec3 uTreeR; uniform vec3 uSunW;
  float treeShadow(vec3 p, sampler2D nz){
    vec3 o = (p - uTreeC) / uTreeR, d = uSunW / uTreeR;
    float a = dot(d, d), b = dot(o, d), t = max(-b / a, 0.0);
    vec3 q = o + t * d; float m = length(q);
    float s = (1.0 - smoothstep(0.62, 1.0, m)) * step(0.0, t);
    vec3 hp = uTreeC + q * uTreeR;
    float n = texture2D(nz, hp.xz * 0.21 + hp.y * 0.07).g * 0.6 + texture2D(nz, hp.zy * 0.43).g * 0.4;
    return 1.0 - 0.82 * s * smoothstep(0.3, 0.62, n);
  }`;

// ------------------------------------------------------------------ materiais
function bodyMaterial(U, F, T, tree) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0.0 });
  m.envMapIntensity = 0.25;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, {
      uDay: U.day, uMapMix: U.mapMix, uCut: U.cut, uNoise: U.noise, uPaper: U.paper, uAtlas: { value: T.logo },
      uFr: { value: new THREE.Vector4(F.R[0], F.R[1], F.O[0], F.O[1]) }, uFw: { value: F.w0 },
      uTreeC: { value: tree.c }, uTreeR: { value: tree.r }, uSunW: { value: F.sun }, uTreeBase: { value: tree.base.y }, uTreeBaseW: { value: tree.base },
      uFac: { value: new THREE.Vector4(FACHADA.TOPO - FACHADA.CORNIJA, FACHADA.ABA, FACHADA.BLOCO, FACHADA.PATAMAR) },
      uBlock: { value: new THREE.Vector2(F.bloco[0], F.bloco[1]) }, uSpan: { value: new THREE.Vector2(F.u0, F.u1) },
    });
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec2 aExtra; varying vec3 vWp; varying vec2 vK; varying vec2 vLuv; uniform float uCut; uniform vec3 uTreeBaseW;
        ${SINK_GLSL}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vK = aExtra; vLuv = uv;
        // ida para a vista de cima: a madeira da árvore (grupo 1) recolhe inteira para o pé (em 3D: no mapa não sobra risco
        // deitado); o resto acima do patamar afunda. O corpo já está em coordenadas de mundo.
        if (aExtra.x > 9.5) transformed = mix(transformed, uTreeBaseW, smoothstep(0.22, 0.62, uCut));
        else if (transformed.y > 0.0) transformed.y *= facSink(uCut);
        vWp = (modelMatrix * vec4(transformed, 1.0)).xyz;`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <clipping_planes_fragment>', '') // não é cortada: afunda (o plano de corte de fora fica rente ao topo dela)
      .replace('#include <common>', `#include <common>
        varying vec3 vWp; varying vec2 vK; varying vec2 vLuv; uniform float uDay; uniform float uMapMix; uniform sampler2D uNoise; uniform sampler2D uAtlas; uniform vec3 uPaper;
        uniform vec4 uFac; uniform vec2 uBlock; uniform vec2 uSpan; uniform float uTreeBase;
        ${FRAME_GLSL}
        ${TREE_SHADOW_GLSL}
        ${MAPBG_GLSL}
        float hash2(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float kindIs(float k){ return 1.0 - step(0.5, abs(mod(vK.x, 10.0) - k)); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec2 fUW = locUW(vWp); float fKind = mod(vK.x, 10.0);
        float fN = texture2D(uNoise, vec2(fUW.x, vWp.y + fUW.y) * 0.11).g, fN2 = texture2D(uNoise, vec2(fUW.x, fUW.y + vWp.y) * 0.9).g;
        diffuseColor.rgb *= 0.9 + 0.2 * fN;
        // calçada: placas de 0,6 m com junta e tom de cada placa. Junta antisserrilhada (fwidth) e apagada quando fica
        // menor que ~1 px (de longe virava fileiras de pontinhos); junto ao muro do patamar, sombra de contato
        if (kindIs(2.0) > 0.5) { vec2 t = fUW / 0.6, j = abs(fract(t) - 0.5); float a = fwidth(t.x) + fwidth(t.y);
          float jn = smoothstep(0.47 - a, 0.5 - a, max(j.x, j.y)) * (1.0 - smoothstep(0.15, 0.4, a));
          float d = fUW.y - uFac.w, ao = 1.0 - 0.45 * (1.0 - smoothstep(0.0, 0.9, d)) * step(-0.01, d) * step(uSpan.x, fUW.x) * step(fUW.x, uSpan.y);
          diffuseColor.rgb *= (0.86 + 0.22 * hash2(floor(t))) * (1.0 - 0.45 * jn) * (0.9 + 0.2 * fN2) * ao; }
        // patamar: pedra em placas de 1,2 × 0,6 m (junta como a da calçada); escurece junto à parede
        if (kindIs(9.0) > 0.5) { vec2 t = fUW / vec2(1.2, 0.6), j = abs(fract(t) - 0.5); float a = fwidth(t.x) + fwidth(t.y);
          float jn = smoothstep(0.475 - a, 0.5 - a, max(j.x, j.y)) * (1.0 - smoothstep(0.15, 0.4, a));
          diffuseColor.rgb *= (0.85 + 0.25 * hash2(floor(t))) * (1.0 - 0.5 * jn) * mix(0.6, 1.0, smoothstep(0.0, 0.7, fUW.y)); }
        // asfalto: grão fino e manchas
        if (kindIs(3.0) > 0.5) diffuseColor.rgb *= (0.72 + 0.5 * fN2) * (0.85 + 0.3 * texture2D(uNoise, fUW * 0.031).g);
        // casca: listras verticais
        if (kindIs(5.0) > 0.5) diffuseColor.rgb *= 0.7 + 0.5 * texture2D(uNoise, vec2(atan(vWp.x, vWp.z) * 0.8, vWp.y * 0.35)).g;
        // logo no bloco (cinza sobre cinza)
        if (kindIs(6.0) > 0.5) diffuseColor.rgb *= texture2D(uAtlas, vLuv).r;
        // vista de cima: o entorno fica neutro e mais escuro (não compete com as categorias)
        diffuseColor.rgb *= 1.0 - 0.45 * uMapMix;`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = fKind < 0.5 ? 0.88 : fKind < 1.5 ? 0.12 : fKind < 3.5 ? 0.94 : fKind < 4.5 ? 0.42 : fKind > 7.5 && fKind < 8.5 ? 0.5 : fKind > 8.5 ? 0.72 : 0.9;`)
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = kindIs(4.0) * 0.2;')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        {
          // sol de dia (luz direcional falsa) com a sombra da copa, da cornija e do bloco do logo
          vec3 nW = normalize((vec4(normal, 0.0) * viewMatrix).xyz);
          float sh = treeShadow(vWp, uNoise);
          float wallOut = step(0.5, dot(nW.xz, uFr.zw)) * step(fUW.y, uFac.z + 0.05) * step(-0.2, fUW.y);
          vec2 sUW = vec2(dot(uSunW.xz, uFr.xy), dot(uSunW.xz, uFr.zw));
          float abaH = uFac.x - (uFac.y - fUW.y) * uSunW.y / max(sUW.y, 0.05);         // sombra da aba na parede
          sh *= 1.0 - 0.85 * wallOut * smoothstep(abaH - 0.12, abaH + 0.12, vWp.y);
          float uB = fUW.x + (uFac.z - fUW.y) * sUW.x / max(sUW.y, 0.05);             // sombra do bloco na parede à direita
          sh *= 1.0 - 0.8 * wallOut * step(fUW.y, 0.05) * step(uBlock.x, uB) * step(uB, uBlock.y) * step(uBlock.y, fUW.x + 0.0) * step(vWp.y, uFac.x);
          IncidentLight sun; sun.direction = normalize((viewMatrix * vec4(uSunW, 0.0)).xyz);
          sun.color = vec3(2.3, 2.15, 1.9) * uDay * sh; sun.visible = true;
          RE_Direct(sun, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
        }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        {
          vec3 nW = normalize((vec4(normal, 0.0) * viewMatrix).xyz);
          float up = nW.y, facing = dot(nW.xz, uFr.zw);
          // dia: céu claro como luz ambiente (mais forte nas faces para cima) e rebatimento do chão
          totalEmissiveRadiance += uDay * diffuseColor.rgb * (vec3(0.34, 0.4, 0.5) * (0.55 + 0.45 * up) + vec3(0.1, 0.09, 0.08) * (0.5 - 0.5 * up));
          // noite: faixa vermelha lavando a parede logo abaixo da aba e o forro da aba; brilho dos degraus e da árvore
          vec3 e = vec3(0.0);
          float onWall = step(0.4, facing) * step(fUW.y, uFac.z + 0.05) * step(-0.25, fUW.y);
          e += vec3(1.0, 0.09, 0.03) * onWall * 0.16 * exp(-(uFac.x - vWp.y) / 0.8) * step(vWp.y, uFac.x + 0.01);
          e += diffuseColor.rgb * vec3(0.07, 0.075, 0.09);                                                   // brilho difuso da cidade
          // bloco do logo: luz rasante de cima (sob a aba), o VILA JK escuro se lê sobre o cinza claro
          float onBlock = step(0.4, facing) * step(uFac.z - 0.05, fUW.y) * step(fUW.y, uFac.z + 0.05) * step(uBlock.x, fUW.x) * step(fUW.x, uBlock.y);
          e += onBlock * diffuseColor.rgb * vec3(1.0, 0.86, 0.7) * 0.25 * exp(-(uFac.x - vWp.y) / 1.6); // rasante: some para baixo
          float soffit = step(up, -0.5) * step(abs(vWp.y - uFac.x), 0.06);
          e += vec3(1.0, 0.1, 0.035) * soffit * (0.05 + 0.5 * smoothstep(0.0, uFac.y, fUW.y));
          e += vec3(1.0, 0.07, 0.02) * 0.012 * step(0.5, up) * (1.0 - smoothstep(3.0, 9.0, fUW.y)) * smoothstep(1.0, 3.0, fUW.y); // reflexo na calçada
          e += vec3(1.0, 0.6, 0.3) * vK.y * 0.22;                                                           // LED dos degraus
          e += kindIs(4.0) * vec3(1.0, 0.25, 0.04) * (0.07 + 0.3 * vK.y);                                  // corrimão laranja
          e += kindIs(1.0) * vec3(0.008, 0.005, 0.003) * (0.3 + 0.7 * smoothstep(0.2, 2.6, vWp.y));         // portas: vidro preto, só um reflexo quente
          e += kindIs(5.0) * vec3(1.0, 0.55, 0.25) * 0.05 * exp(-(vWp.y - uTreeBase) / 3.5);             // tronco: luz subindo
          totalEmissiveRadiance += e * (1.0 - uDay) * (1.0 - 0.6 * uMapMix);
        }`)
      .replace('#include <opaque_fragment>', `
        // vista de cima: chão (rua, calçada, terra, patamar) vira o fundo do mapa — o mesmo do chão externo, sem costura — e o
        // resto esmaece até sumir nele no fim do voo (no mapa o corpo nem é desenhado: apply)
        { float g = clamp(kindIs(2.0) + kindIs(3.0) + kindIs(7.0) + kindIs(9.0), 0.0, 1.0);
          float k = uMapMix * mix(mix(0.35, 1.0, g), 1.0, smoothstep(0.6, 0.97, uMapMix));
          outgoingLight = mix(outgoingLight, mapBg(vWp, uNoise, uDay, uPaper), k); }
        if (any(isnan(outgoingLight)) || any(isinf(outgoingLight))) outgoingLight = vec3(0.0);
        outgoingLight = clamp(outgoingLight, vec3(0.0), vec3(8.0));
        #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'fachada-corpo';
  return m;
}

function foliageMaterial(U, F, tex, tree) {
  // alpha-to-coverage: com MSAA (degraus cheios) a borda dos cartões sai suave contra o céu; sem MSAA vira alpha test 0,5
  const m = new THREE.MeshStandardMaterial({ map: tex, vertexColors: true, alphaTest: 0.5, alphaToCoverage: true, side: THREE.DoubleSide, roughness: 0.78, metalness: 0 });
  m.envMapIntensity = 0.2;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uDay: U.day, uMapMix: U.mapMix, uCut: U.cut, uTime: U.time, uNoise: U.noise,
      uTreeC: { value: tree.c }, uTreeR: { value: tree.r }, uSunW: { value: F.sun }, uTreeBase: { value: tree.base.y } });
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aC; attribute vec2 aR; varying vec3 vWp; varying float vGrp; uniform float uCut; uniform float uTime; uniform float uTreeBase;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vGrp = aR.y;
        if (aR.y > 0.5) {
          // árvore: balanço leve (mais no alto) e, na ida para a vista de cima, as folhas caem uma a uma
          float h = clamp((aC.y - uTreeBase) / 14.0, 0.0, 1.0), ph = aR.x * 6.283;
          transformed += vec3(sin(uTime * 0.9 + ph + aC.x * 0.2), 0.0, cos(uTime * 0.7 + ph * 1.3)) * 0.06 * h;
          float k = 1.0 - smoothstep(0.08 + 0.3 * aR.x, 0.16 + 0.3 * aR.x, uCut);
          transformed = aC + (transformed - aC) * k;
        } else {
          // touceiras: balanço leve; na ida para a vista de cima encolhem para o centro
          transformed.x += sin(uTime * 1.3 + aR.x * 9.0 + aC.z) * 0.05 * max(0.0, position.y - aC.y);
          transformed = aC + (transformed - aC) * (1.0 - smoothstep(0.35, 0.8, uCut));
        }
        vWp = (modelMatrix * vec4(transformed, 1.0)).xyz;`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <clipping_planes_fragment>', '') // não é cortada: a copa recolhe
      .replace('#include <common>', `#include <common>
        varying vec3 vWp; varying float vGrp; uniform float uDay; uniform float uMapMix; uniform sampler2D uNoise;
        ${TREE_SHADOW_GLSL}`)
      // folhas: a normal é a do volume da copa nos dois lados do cartão (sem virar no verso)
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal); nonPerturbedNormal = normal;')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        {
          float sh = vGrp > 0.5 ? 1.0 : treeShadow(vWp, uNoise);
          IncidentLight sun; sun.direction = normalize((viewMatrix * vec4(uSunW, 0.0)).xyz);
          // luz "embrulhada": folha translúcida também clareia do lado oposto ao sol
          float wrap = 0.45 + 0.55 * max(dot(normal, sun.direction), 0.0);
          sun.color = vec3(2.0, 1.9, 1.6) * uDay * sh * wrap; sun.visible = true;
          IncidentLight s2 = sun; s2.direction = normal;
          RE_Direct(s2, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
        }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        {
          float up = dot(normal, normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz));
          totalEmissiveRadiance += uDay * diffuseColor.rgb * vec3(0.3, 0.34, 0.31) * (0.6 + 0.4 * up);
          // noite: a luz quente que sobe do pé da árvore pega por baixo da copa; touceiras pegam um pouco do LED dos degraus
          totalEmissiveRadiance += (1.0 - uDay) * diffuseColor.rgb * (vGrp > 0.5 ? vec3(1.0, 0.62, 0.32) * 2.2 * clamp(0.5 - 0.75 * up, 0.12, 1.25) * exp(-max(vWp.y - 3.0, 0.0) / 6.0) + vec3(0.025, 0.03, 0.035) : vec3(0.03, 0.04, 0.03));
          totalEmissiveRadiance *= 1.0 - 0.4 * uMapMix;
        }`)
      .replace('#include <opaque_fragment>', `
        if (any(isnan(outgoingLight)) || any(isinf(outgoingLight))) outgoingLight = vec3(0.0);
        outgoingLight = clamp(outgoingLight, vec3(0.0), vec3(8.0));
        #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'fachada-folhas';
  return m;
}

// LEDs: de noite acesos (bloom); de dia a faixa é pintura vermelha (o LED apagado some na luz do dia). Na ida para a vista
// de cima afundam junto com a fachada (e as luzes de obstáculo com os prédios) e apagam antes de sumir (apply).
function ledMaterial(U) {
  const m = new THREE.MeshBasicMaterial({ vertexColors: true });
  m.onBeforeCompile = (s) => {
    s.uniforms.uDay = U.day; s.uniforms.uCut = U.cut;
    const CH = FACHADA.CHAO_Y.toFixed(2);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nuniform float uCut;\n${SINK_GLSL}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        if (transformed.y > 20.0) transformed.y = ${CH} + (transformed.y - (${CH})) * towerSink(uCut); // topo dos prédios
        else if (transformed.y > 0.0) transformed.y *= facSink(uCut);`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uDay; uniform float uCut;')
      .replace('#include <clipping_planes_fragment>', '')
      .replace('#include <color_fragment>', `#include <color_fragment>
        { float mx = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b));
          vec3 paint = diffuseColor.rgb / max(mx, 1e-3) * vec3(0.62, 0.5, 0.5);
          diffuseColor.rgb = mix(diffuseColor.rgb, paint, uDay * 0.85) * (1.0 - smoothstep(0.3, 0.58, uCut)); }`);
  };
  m.customProgramCacheKey = () => 'fachada-led';
  return m;
}

function towerMaterial(U, F) {
  const m = new THREE.MeshBasicMaterial({ color: 0xffffff });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uDay: U.day, uCut: U.cut, uTime: U.time, uSunW: { value: F.sun } });
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aT; varying vec4 vT; varying vec3 vWp; varying vec3 vWN; varying vec2 vQ; uniform float uCut;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vT = aT; vQ = uv; vWN = normalize(mat3(modelMatrix) * normal);
        // vista de cima: os prédios afundam no chão (na ida) e sobem de volta (na volta)
        transformed.y = ${FACHADA.CHAO_Y.toFixed(2)} + (transformed.y - (${FACHADA.CHAO_Y.toFixed(2)})) * (1.0 - smoothstep(0.03, 0.55, uCut));
        vWp = (modelMatrix * vec4(transformed, 1.0)).xyz;`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec4 vT; varying vec3 vWp; varying vec3 vWN; varying vec2 vQ; uniform float uDay; uniform float uTime; uniform vec3 uSunW;
        float th(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }`)
      .replace('#include <clipping_planes_fragment>', '') // o corte de maquete não fatia os prédios (eles afundam)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          vec3 N = normalize(vWN), Vd = normalize(cameraPosition - vWp);
          float style = floor(vT.y + 0.5), seed = floor(vT.x * 64.0 + 0.5) * 0.37;
          vec2 g = vec2(vQ.x / vT.w, vQ.y / vT.z), cid = floor(g), f = fract(g), fw = fwidth(g);
          float aa = smoothstep(0.25, 0.7, max(fw.x, fw.y)); // janela menor que ~2 px: usa a média (sem cintilar)
          // máscara de vidro: montante fino e laje (faixa) entre andares; estilo 1 tem faixas largas, 2 montantes largos
          float mw = style > 1.5 ? 0.16 : 0.09, sw = style > 0.5 && style < 1.5 ? 0.36 : 0.12;
          vec2 e = max(fw, vec2(1e-4));
          float gx = smoothstep(mw - e.x, mw + e.x, f.x) * smoothstep(mw - e.x, mw + e.x, 1.0 - f.x);
          float gy = smoothstep(sw - e.y, sw + e.y, f.y);
          float glassM = mix(gx * gy, (1.0 - 2.0 * mw) * (1.0 - sw), aa);
          float roof = step(0.5, N.y);
          vec3 sunC = vec3(1.0, 0.95, 0.85);
          float lamb = max(dot(N, uSunW), 0.0);
          // ---- dia: vidro reflete o céu (horizonte claro, zênite azul) e um pouco da cidade embaixo
          vec3 Rf = reflect(-Vd, N); float re = Rf.y;
          vec3 sky = mix(vec3(0.5, 0.62, 0.74), vec3(0.16, 0.32, 0.6), smoothstep(0.0, 0.7, re));
          sky = mix(sky, vec3(0.12, 0.14, 0.17), 1.0 - smoothstep(-0.25, 0.05, re));
          float pv = th(cid + seed * 7.3);
          vec3 tint = style > 1.5 ? vec3(0.32, 0.38, 0.44) : style > 0.5 ? vec3(0.34, 0.45, 0.55) : vec3(0.3, 0.42, 0.56);
          vec3 glassD = mix(tint * 0.35, sky, 0.62) * (0.88 + 0.24 * pv) + sunC * pow(max(dot(Rf, uSunW), 0.0), 60.0) * 1.2;
          vec3 frameD = (style > 1.5 ? vec3(0.42, 0.43, 0.45) : vec3(0.55, 0.57, 0.6)) * (0.42 + 0.6 * lamb);
          vec3 dayC = mix(frameD, glassD, glassM);
          vec3 plaster = vec3(0.2, 0.2, 0.2) * (0.45 + 0.75 * lamb);
          float plain = step(4.5, style); // estilo 5: reboco liso, sem janela (o anexo, como na maquete)
          if (style > 2.5) { // reboco: janelas pequenas e escuras (casas de máquinas)
            float wn = step(0.35, f.x) * step(f.x, 0.65) * step(0.3, f.y) * step(f.y, 0.75) * step(1.0, cid.y) * (1.0 - plain);
            dayC = mix(plaster, vec3(0.06, 0.07, 0.08), wn * (1.0 - aa) * 0.85);
          }
          dayC = mix(dayC, vec3(0.38, 0.38, 0.37) * (0.55 + 0.5 * lamb), roof);
          // ---- noite: escritório de vidro — andares acesos em faixas (blocos de 5 janelas, ~70% delas acesas) e poucas
          // janelas avulsas; o vidro reflete de leve o céu (mais na borda, fresnel), o que separa um prédio do outro
          float h1 = th(cid * vec2(1.0, 1.0) + seed * 13.1), fl = th(vec2(cid.y, seed)), blk = th(vec2(floor(cid.x / 5.0) + seed * 5.0, cid.y));
          float lit = max(step(0.93, h1), step(0.8, fl) * step(0.3, blk) * step(0.15, h1)) * step(0.5, cid.y);
          vec3 wc = mix(vec3(1.0, 0.72, 0.42), vec3(0.72, 0.85, 1.0), step(0.55, th(vec2(cid.y, seed * 3.7) + floor(cid.x / 5.0))));
          float li = 0.22 + 0.4 * th(cid * 3.1 + seed);
          vec3 skyN = vec3(0.03, 0.04, 0.062) * (0.35 + 0.65 * smoothstep(-0.1, 0.7, re));
          float fr = 0.25 + 0.75 * pow(1.0 - max(dot(N, Vd), 0.0), 3.0);
          vec3 glassN = vec3(0.004, 0.006, 0.009) + skyN * fr + wc * li * lit;
          vec3 avgN = vec3(0.004, 0.006, 0.009) + skyN * fr + vec3(0.85, 0.75, 0.6) * 0.42 * 0.18;
          glassN = mix(glassN, avgN, aa);
          vec3 nightC = mix(vec3(0.007, 0.008, 0.01) + skyN * 0.35 * fr, glassN, glassM);
          if (style > 2.5) nightC = vec3(0.006, 0.006, 0.007) + vec3(1.0, 0.7, 0.4) * 0.25 * step(0.35, f.x) * step(f.x, 0.65) * step(0.3, f.y) * step(f.y, 0.75) * step(0.9, h1) * (1.0 - aa) * (1.0 - plain);
          nightC = mix(nightC, vec3(0.005), roof);
          diffuseColor.rgb = mix(nightC, dayC, uDay);
        }`);
  };
  m.customProgramCacheKey = () => 'fachada-predios';
  return m;
}

// ------------------------------------------------------------------ montagem
export function buildFachada(venue, U) {
  const F = frameFachada(venue);
  F.sun = F.dir(SUN_LOCAL.x, SUN_LOCAL.y, SUN_LOCAL.z);
  const k = F.k, at = F.at, T = FACHADA.TOPO, yb = T - FACHADA.CORNIJA, CY = FACHADA.CALCADA_Y, RY = FACHADA.RUA_Y;
  const u0 = F.u0, u1 = F.u1, PD = FACHADA.PATAMAR;
  const rnd = rng(17);
  const G = new Geo(true);       // corpo (local)
  const L = new Geo(false);      // LEDs (local), material emissivo do arch
  const kind = (kd, glow = 0, grp = 0) => { G.ex = [kd + 10 * grp, glow]; };
  F.bloco = [at(LAYOUT.bloco[0]), at(LAYOUT.bloco[1])];

  // ---------------- portas: recortes na parede, nicho de 25 cm, vidro preto, montantes e puxadores brancos "⊔"
  const DW = 2.1, DH = FACHADA.PORTA, DR = 0.25;
  const holes = LAYOUT.portas.map(([s, n]) => { const c = at(s), wd = n * DW + (n - 1) * 0.22; return { u0: c - wd / 2, u1: c + wd / 2, y0: 0, y1: DH, n, c }; });
  for (const h of holes) {
    kind(K.matte);
    G.wall([h.u0, -DR], [h.u1, -DR], 0, DH, true, C.frame);                 // fundo do nicho (atrás do vidro)
    G.wall([h.u0, 0], [h.u0, -DR], 0, DH, true, C.wall); G.wall([h.u1, -DR], [h.u1, 0], 0, DH, true, C.wall); // laterais
    G.flat([[h.u0, -DR], [h.u1, -DR], [h.u1, 0], [h.u0, 0]], DH, false, C.wall);                                 // teto do nicho
    for (let i = 0; i < h.n; i++) {
      const c = h.u0 + DW / 2 + i * (DW + 0.22);
      kind(K.glass);
      G.wall([c - DW / 2, -DR + 0.06], [c + DW / 2, -DR + 0.06], 0.02, DH - 0.04, true, C.glass);
      kind(K.matte);
      for (const du of [-DW / 2, 0, DW / 2]) boxR(G, c + du - 0.035, c + du + 0.035, 0, DH, -DR + 0.04, -DR + 0.1, C.frame); // montantes
      boxR(G, c - DW / 2, c + DW / 2, DH - 0.08, DH, -DR + 0.04, -DR + 0.1, C.frame);
      kind(K.white);
      for (const sd of [-1, 1]) { // puxador em "⊔" em cada folha
        const cu = c + sd * DW / 4, wq = -DR + 0.13, hw = 0.26;
        boxR(G, cu - hw, cu + hw, 1.16, 1.2, wq - 0.015, wq + 0.015, C.white);
        for (const e of [-hw, hw]) boxR(G, cu + e - 0.02, cu + e + 0.02, 1.16, 1.32, wq - 0.015, wq + 0.015, C.white);
        for (const e of [-hw, hw]) boxR(G, cu + e - 0.015, cu + e + 0.015, 1.18, 1.21, -DR + 0.1, wq, C.white);
      }
    }
  }

  // ---------------- parede (grafite), bloco do logo, retornos nas pontas, vão até o salão e cornija
  const [b0, b1] = F.bloco, BW = FACHADA.BLOCO;
  kind(K.matte);
  wallHoles(G, u0, b0, 0, -0.05, yb, holes, C.wall);
  wallHoles(G, b1, u1, 0, -0.05, yb, holes, C.wall);
  G.wall([b0, 0], [b0, BW], -0.05, yb, true, C.block); G.wall([b1, BW], [b1, 0], -0.05, yb, true, C.block); // laterais do bloco
  { // frente do bloco com o logo
    const [l0, l1, lc] = LAYOUT.logo.map((x, i) => (i < 2 ? at(x) : x)), qh = (l1 - l0) / 4;
    const y0 = lc - qh / 2, y1 = lc + qh / 2; // a textura tem 4:1 (o logo ocupa 90% da largura)
    G.wall([b0, BW], [l0, BW], -0.05, yb, true, C.block); G.wall([l1, BW], [b1, BW], -0.05, yb, true, C.block);
    G.wall([l0, BW], [l1, BW], y1, yb, true, C.block); G.wall([l0, BW], [l1, BW], -0.05, y0, true, C.block);
    kind(K.logo); G.wall([l0, BW], [l1, BW], y0, y1, true, C.block, 0, 1, 0, 1); kind(K.matte);
  }
  // vão entre a fachada e o salão: piso, laje no topo e retornos nas pontas vão só até a frente do prédio (F.front), um
  // palmo para dentro da parede dele — nada passa por cima do salão (no voo a laje não cobre os lugares da faixa sul)
  const wIn = (w) => w - 0.12;
  const wL = wIn(F.front[0][2]), wR = wIn(F.front[F.front.length - 1][2]);
  G.wall([u0, wL], [u0, 0], CY - 0.02, yb, true, C.wall); G.wall([u1, 0], [u1, wR], CY - 0.02, yb, true, C.wall); // retornos (−u e +u)
  G.wall([u0, wL], [u0, -0.8], yb, T, true, C.cornice); G.wall([u1, -0.8], [u1, wR], yb, T, true, C.cornice);
  for (const [fa, fb, fw] of F.front) {
    const wb = wIn(fw); if (wb > -0.4) continue;
    kind(K.soil); G.flat([[fa, wb], [fb, wb], [fb, -0.35], [fa, -0.35]], -0.03, true, C.cornice); kind(K.matte); // piso do vão
    if (wb < -0.85) G.flat([[fa, wb], [fb, wb], [fb, -0.8], [fa, -0.8]], T, true, C.cornice);                  // laje (vista do alto)
  }
  // cornija: aba de 50 cm que avança 1,35 m; frente com a faixa de LED (malha L)
  boxR(G, u0 - 0.25, u1 + 0.25, yb, T, -0.8, FACHADA.ABA, C.cornice);
  L.wall([u0 - 0.25, FACHADA.ABA + 0.006], [u1 + 0.25, FACHADA.ABA + 0.006], yb + 0.07, T - 0.06, true, mul(RED, 1.45));
  L.wall([u0 - 0.25, FACHADA.ABA + 0.009], [u1 + 0.25, FACHADA.ABA + 0.009], yb + 0.21, yb + 0.26, true, mul([1.0, 0.16, 0.07], 2.3)); // miolo mais quente
  L.flat([[u0 - 0.25, FACHADA.ABA - 0.08], [u1 + 0.25, FACHADA.ABA - 0.08], [u1 + 0.25, FACHADA.ABA], [u0 - 0.25, FACHADA.ABA]], yb - 0.004, false, mul(RED, 2.0)); // filete embaixo da aba
  for (const [ua, sd] of [[u0 - 0.25, -1], [u1 + 0.25, 1]]) { // faixa vira a quina da cornija
    const a = [ua + sd * 0.006, FACHADA.ABA], b = [ua + sd * 0.006, -0.8];
    if (sd > 0) L.wall(a, b, yb + 0.07, T - 0.06, true, mul(RED, 2.2)); else L.wall(b, a, yb + 0.07, T - 0.06, true, mul(RED, 2.2));
  }
  // linha laranja vertical na quina direita
  L.wall([u1 - 0.14, 0.006], [u1, 0.006], 0.02, yb, true, mul(ORANGE, 2.4));
  L.wall([u1 + 0.006, 0], [u1 + 0.006, -0.14], 0.02, yb, true, mul(ORANGE, 2.4));

  // ---------------- patamar (pedra), muro de arrimo, canteiros e escadas
  const stairs = LAYOUT.escadas.map(([s, wd, meio]) => ({ c: at(s), w: wd, meio }));
  const NS = 6, rise = -CY / NS, tread = 0.34, wTop = PD - (NS - 1) * tread; // escada: 6 espelhos, 5 pisos + patamar
  const cuts = stairs.map((s) => [s.c - s.w / 2, s.c + s.w / 2]).sort((a, b) => a[0] - b[0]);
  kind(K.stone);
  { let ua = u0; // piso do patamar entre as escadas (até a borda) e atrás de cada escada (até o topo dela)
    for (const [ca, cb] of cuts) { G.flat([[ua, 0], [ca, 0], [ca, PD], [ua, PD]], 0, true, C.stone); G.flat([[ca, 0], [cb, 0], [cb, wTop], [ca, wTop]], 0, true, C.stone); ua = cb; }
    G.flat([[ua, 0], [u1, 0], [u1, PD], [ua, PD]], 0, true, C.stone); }
  kind(K.matte);
  { let ua = u0; // muro de arrimo (frente do patamar) e as pontas
    for (const [ca, cb] of cuts) { G.wall([ua, PD], [ca, PD], CY - 0.02, 0, true, C.planter); ua = cb; }
    G.wall([ua, PD], [u1, PD], CY - 0.02, 0, true, C.planter);
    G.wall([u0, 0], [u0, PD], CY - 0.02, 0, true, C.planter); G.wall([u1, PD], [u1, 0], CY - 0.02, 0, true, C.planter); }
  // canteiros na borda, rentes ao patamar (a frente é o próprio muro de arrimo), cheios de folhagem que transborda; o
  // guarda-corpo laranja fica inteiro à vista por cima
  const leaves = leafGeo();
  const [tu, tw] = [at(LAYOUT.arvore[0]), LAYOUT.arvore[1]];
  const PL0 = 1.8, PH = 0.1, RIM = 0.12, SOIL = PH - 0.03;
  const planters = []; { let ua = u0; for (const [ca, cb] of cuts) { planters.push([ua, ca]); ua = cb; } planters.push([ua, u1]); }
  for (const [pa, pb] of planters) {
    if (pb - pa < 0.5) continue;
    kind(K.matte);
    G.wall([pa, PD], [pb, PD], 0, PH, true, C.planter); G.wall([pb, PL0], [pa, PL0], 0, PH, true, C.planter);
    G.wall([pa, PL0], [pa, PD], 0, PH, true, C.planter); G.wall([pb, PD], [pb, PL0], 0, PH, true, C.planter);
    for (const [a, b] of [[[pa, PL0], [pb, PL0 + RIM]], [[pa, PD - RIM], [pb, PD]], [[pa, PL0], [pa + RIM, PD]], [[pb - RIM, PL0], [pb, PD]]])
      G.flat([[a[0], a[1]], [b[0], a[1]], [b[0], b[1]], [a[0], b[1]]], PH, true, C.planter);
    kind(K.soil); G.flat([[pa + RIM, PL0 + RIM], [pb - RIM, PL0 + RIM], [pb - RIM, PD - RIM], [pa + RIM, PD - RIM]], SOIL, true, C.soil);
    // touceiras em quincôncio, altas e cheias; a fileira da frente se debruça sobre o muro
    for (let u = pa + 0.25; u < pb - 0.15; u += 0.28) for (let r = 0; r < 3; r++) {
      const w = PL0 + 0.3 + r * 0.32 + (rnd() - 0.5) * 0.12, uu = u + (r % 2) * 0.14 + (rnd() - 0.5) * 0.12;
      if (uu > pb - 0.15 || Math.abs(uu - tu) < 0.5 && Math.abs(w - tw) < 0.5) continue;
      leaves.tuft(new V3(uu, SOIL - 0.06, w), 0.8 + rnd() * 0.4, 0.6 + rnd() * 0.35 - (r === 0 ? 0.1 : 0), rnd);
    }
  }
  // escadas: degraus maciços com focinho laranja e LED embaixo dele; corrimãos laterais e duplo no meio
  for (const s of stairs) {
    const sa = s.c - s.w / 2, sb = s.c + s.w / 2;
    kind(K.matte);
    G.wall([sa, PD], [sa, wTop], CY, 0, true, C.planter); G.wall([sb, wTop], [sb, PD], CY, 0, true, C.planter); // paredes do recorte
    G.wall([sa, wTop], [sb, wTop], CY + (NS - 1) * rise - 0.02, 0, true, C.step); // último espelho, do último piso até o patamar
    for (let i = 0; i < NS - 1; i++) {
      const top = CY + (i + 1) * rise, wf = PD - i * tread, wb = wf - tread;
      kind(K.matte, i === 0 ? 0.5 : 0.25);
      boxR(G, sa, sb, CY - 0.02, top, wb, wf, C.step);
      kind(K.orange, 0.6);
      boxR(G, sa + 0.02, sb - 0.02, top - 0.035, top + 0.004, wf - 0.05, wf + 0.004, C.orange);
      L.wall([sa + 0.12, wf + 0.008], [sb - 0.12, wf + 0.008], top - 0.09, top - 0.045, true, mul(WARM, 2.2));
    }
    kind(K.orange, 0.12);
    boxR(G, sa + 0.02, sb - 0.02, -0.035, 0.004, wTop - 0.05, wTop + 0.004, C.orange); // focinho do último espelho
    // corrimãos: tubo de cima e do meio acompanhando a escada, horizontais no patamar, montantes nas pontas
    const nos = (w) => Math.min(0, CY + rise * (1 + (PD - w) / tread)); // linha dos focinhos
    const rail = (u) => {
      const wB = PD - 0.2, wT = wTop + 0.04, yB = nos(wB), yT = 0, wE = Math.max(0.35, wTop - 0.75);
      for (const hh of [0.95, 0.5]) {
        cone(G, [u, yB + hh, wB], [u, yT + hh, wT], 0.025, 0.025, 6);
        cone(G, [u, yT + hh, wT], [u, yT + hh, wE], 0.025, 0.025, 6);
      }
      for (const [w, y] of [[wB, yB], [(wB + wT) / 2, (yB + yT) / 2], [wT, yT], [wE, yT]]) cone(G, [u, y, w], [u, y + 0.95, w], 0.028, 0.028, 6);
    };
    kind(K.orange, 0.15);
    rail(sa + 0.18); rail(sb - 0.18);
    if (s.meio) { rail(s.c - 0.06); rail(s.c + 0.06); }
  }
  // guarda-corpo laranja atrás dos canteiros (tubo de cima, tubo do meio e montantes)
  kind(K.orange, 0.0);
  for (const [ga, gb] of LAYOUT.guarda) {
    const a = at(ga), b = at(gb), w = PL0 - 0.08;
    for (const hh of [1.12, 0.6]) cone(G, [a, hh, w], [b, hh, w], 0.026, 0.026, 6);
    const n = Math.max(1, Math.round((b - a) / 1.6));
    for (let i = 0; i <= n; i++) { const u = a + ((b - a) * i) / n; cone(G, [u, 0, w], [u, 1.12, w], 0.028, 0.028, 6); }
  }

  // ---------------- calçada, meio-fio, rua com faixas, calçada do outro lado e lotes vizinhos
  const XA = u0 - 220, XB = u1 + 220, W1 = PD + FACHADA.CALCADA, W2 = W1 + FACHADA.RUA;
  kind(K.paving); G.flat([[XA, PD], [XB, PD], [XB, W1], [XA, W1]], CY, true, C.paving);
  G.flat([[XA, -30], [u0, -30], [u0, PD], [XA, PD]], CY, true, C.paving); G.flat([[u1, -30], [XB, -30], [XB, PD], [u1, PD]], CY, true, C.paving);
  G.flat([[XA, W2], [XB, W2], [XB, W2 + 9], [XA, W2 + 9]], CY, true, C.paving);
  kind(K.matte);
  for (const w of [W1, W2]) { // meio-fio (face e quina)
    const sd = w === W1 ? 1 : -1;
    G.wall(sd > 0 ? [XA, w] : [XB, w], sd > 0 ? [XB, w] : [XA, w], RY, CY, true, C.curb);
    G.flat([[XA, w - sd * 0.14], [XB, w - sd * 0.14], [XB, w], [XA, w]], CY + 0.002, true, C.curb);
  }
  kind(K.asphalt); G.flat([[XA, W1], [XB, W1], [XB, W2], [XA, W2]], RY, true, C.asphalt);
  kind(K.white);
  for (const w of [W1 + 1.6, W2 - 1.6]) G.flat([[XA, w - 0.07], [XB, w - 0.07], [XB, w + 0.07], [XA, w + 0.07]], RY + 0.004, true, C.lane);
  for (let u = XA; u < XB; u += 9) G.flat([[u, (W1 + W2) / 2 - 0.07], [u + 3.5, (W1 + W2) / 2 - 0.07], [u + 3.5, (W1 + W2) / 2 + 0.07], [u, (W1 + W2) / 2 + 0.07]], RY + 0.004, true, C.lane);

  // ---------------- árvore (no canteiro, à direita do bloco do logo)
  const base = new V3(tu, SOIL - 0.02, tw);
  const tree = buildTree({ _v: (x, y, z, nx, ny, nz) => { kind(K.bark, 0, 1); G._v(x, y, z, nx, ny, nz, 0, 0, C.bark); } }, leaves, F, base, rng(5));
  // luz quente no pé: dois projetores (pontos acesos) apontados para cima
  for (const du of [-0.55, 0.6]) L.flat([[tu + du - 0.07, tw + 0.45], [tu + du + 0.07, tw + 0.45], [tu + du + 0.07, tw + 0.59], [tu + du - 0.07, tw + 0.59]], SOIL + 0.012, true, mul(WARM, 3.0));
  // elipsoide da copa e pé da árvore no mundo
  const treeW = { c: tree.c.clone().applyMatrix4(F.matrix), r: new V3(), base: base.clone().applyMatrix4(F.matrix) };
  { const rl = tree.r; treeW.r.set(Math.abs(F.R[0]) * rl.x + Math.abs(F.O[0]) * rl.z, rl.y, Math.abs(F.R[1]) * rl.x + Math.abs(F.O[1]) * rl.z); }

  // ---------------- prédios: o anexo da direita (volume cinza mais alto, telhado inclinado) e torres de vidro ao fundo. Na
  // maquete não há vizinho à esquerda.
  const TG = towerGeo(), CH = FACHADA.CHAO_Y, r2 = rng(91);
  // anexo: na maquete, reboco cinza escuro liso (estilo 5, sem janela); a parede passa ~1,2 × a altura da fachada (do
  // chão) e a cumeeira ~1,5 × (mais alto, ele tapava o lado leste do salão na vista dos bares no celular)
  const AY = FACHADA.TOPO + 1.2;
  TG.box(u1 + 8.4, -14, 15.4, 25, CH, AY, 0, [0.31, 5, 3.2, 2.0]);
  TG.gable(u1 + 8.4, -14, 15.4, 25, AY, 2.4, 0, [0.31, 5, 3.2, 2.0]);
  const towers = [
    // [u, w, largura, fundo, altura, estilo] em relação ao centro da fachada; os primeiros aparecem acima dela na abertura
    [-8, -98, 30, 26, 118, 0], [-46, -150, 36, 30, 152, 1], [34, -128, 28, 26, 96, 2], [-78, -92, 30, 28, 72, 1], [66, -78, 26, 30, 58, 0],
    [8, -215, 42, 34, 165, 0], [98, -172, 34, 30, 128, 1], [-120, -165, 34, 34, 112, 2], [-30, -260, 40, 36, 140, 2], [140, -110, 30, 30, 84, 0],
    [-165, -95, 32, 26, 66, 0], [120, -250, 38, 32, 150, 0], [-200, -230, 40, 40, 120, 1], [200, -190, 36, 36, 100, 2], [60, -300, 44, 36, 130, 1],
    [-95, -300, 36, 36, 96, 0], [175, -55, 30, 34, 46, 2], [-205, -40, 32, 30, 52, 1],
    // lados e atrás da câmera (aparecem pelo teto aberto e no voo)
    [-150, -32, 34, 30, 78, 0], [160, -30, 32, 34, 92, 1], [-60, 95, 34, 30, 62, 2], [40, 110, 38, 32, 88, 0], [130, 140, 34, 34, 120, 1],
    [-150, 150, 36, 34, 104, 0], [-10, 210, 40, 36, 138, 2], [230, 90, 34, 30, 70, 0], [-250, 100, 34, 34, 96, 1],
  ];
  const uc = (u0 + u1) / 2;
  for (const [du, w, wd, dp, h, st] of towers) {
    const cx = uc + du + (r2() - 0.5) * 6, cz = w + (r2() - 0.5) * 6, ry = (r2() - 0.5) * 0.18, seed = r2();
    const fh = st === 1 ? 3.9 : 3.6, ww = st === 2 ? 1.5 : 1.8;
    TG.box(cx, cz, wd, dp, CH, h, ry, [seed, st, fh, ww]);
    if (h > 105) for (const sx of [-0.42, 0.42]) L.box(cx + sx * wd * Math.cos(ry), h + 0.4, cz + sx * wd * Math.sin(ry), 0.6, 0.6, 0.6, mul(RED, 5)); // luz de obstáculo
    if (r2() < 0.45) TG.box(cx + (r2() - 0.5) * wd * 0.2, cz + (r2() - 0.5) * dp * 0.2, wd * 0.62, dp * 0.62, h, h + 6 + r2() * 14, ry, [seed + 0.5, st, fh, ww]); // coroa recuada
    else TG.box(cx, cz, wd * 0.35, dp * 0.3, h, h + 2.6, ry, [seed, 3, 3.0, 9.0]);                                                     // casa de máquinas
  }

  // ---------------- malhas
  const tex = { logo: makeLogoTex(), leaf: makeLeafTex() };
  const mat = { body: bodyMaterial(U, F, tex, treeW), leaf: foliageMaterial(U, F, tex.leaf, treeW), tower: towerMaterial(U, F), led: ledMaterial(U) };
  const mk = (geo, material, order = 0) => { const m = new THREE.Mesh(geo, material); m.frustumCulled = false; m.matrixAutoUpdate = false; m.renderOrder = order; return m; };
  const gBody = G.build(); gBody.applyMatrix4(F.matrix);
  const gLed = L.build(); gLed.applyMatrix4(F.matrix);
  const body = mk(gBody, mat.body), leafM = mk(leaves.build(F.matrix), mat.leaf), towersM = mk(TG.build(F.matrix), mat.tower), led = mk(gLed, mat.led);
  const group = new THREE.Group(); group.add(body, leafM, towersM, led);

  return {
    group,
    // a cada vista: dentro do salão (teto fechado) nada daqui aparece; na ida para a vista de cima cada malha some quando já
    // não mostra nada (LEDs apagados e prédios afundados em 0,6; copa recolhida e corpo esmaecido no fundo no fim): no mapa,
    // nenhuma draw call
    apply({ inside = false, roofOpen = 0, cut = 0 } = {}) {
      const through = !inside || roofOpen > 0.01, map = cut > 0.99;
      body.visible = !inside && !map; led.visible = !inside && cut < 0.6;
      leafM.visible = through && !map;
      towersM.visible = through && cut < 0.6;
    },
    dispose() { for (const t of Object.values(tex)) t.dispose(); for (const m of Object.values(mat)) m.dispose(); },
  };
}
