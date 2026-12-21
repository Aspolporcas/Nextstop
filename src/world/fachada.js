// Fachada externa e entorno COPIADOS da maquete do arquiteto (render 848×480 de dia). Tudo foi medido no vídeo: câmera
// recuperada, foto retificada e elevação em metros (escala pelos degraus e pela cúpula). Marquise com a faixa vermelha no
// alto (4,60–4,95 m, 2,10 m à frente da parede) e forro preto; poste laranja na quina; parede grafite com 5 portas duplas
// pretas de puxador branco; totem do logo SOLTO da parede (1,7 m de vão); patamar 1,12 m acima da calçada com 2 escadas de
// 5 espelhos (bocel laranja) e 4 corrimãos cada; rampa com guarda-corpo duplo à esquerda; canteiros baixos; árvore de
// troncos claros abrindo em leque; calçada lisa até a linha branca; rua clara; anexo cinza com oitão escuro à direita; ao
// fundo a cúpula branca (esfera da maquete: materials.js, index.js) e as torres onde a maquete as mostra.
// Referencial LOCAL da fachada: u ao longo dela (esquerda → direita de quem olha da rua), y para cima (0 = patamar = piso
// do salão), w para fora (w = 0 é a face da parede). As posições (LAYOUT) são o x da planta no lado sul, amarradas pelo
// centro da cúpula (o anel do teto retrátil); frameFachada() leva tudo ao mundo (em outro lado, ancora no anel).
// A fachada é térrea e baixa como na maquete (TOPO < pé-direito do salão). Vista da rua o salão fica escondido (index.js)
// e a cúpula vira a esfera da maquete, à mesma distância da parede que lá.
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
  TOPO: 4.95,        // topo da marquise (= topo da faixa vermelha): acima dela, só a cúpula, o oitão do anexo e o céu
  FAIXA: 0.35,       // altura da faixa vermelha (4,60–4,95)
  FORRO: 3.95,       // onde o forro preto da marquise encontra a parede
  ABA: 2.10,         // frente da marquise (quanto ela avança além da parede)
  PATAMAR: 3.97,     // fundo do patamar (da parede até o bocel de cima das escadas)
  CALCADA_Y: -1.12,  // nível da calçada (o patamar fica no nível do salão, y = 0): 5 espelhos de 0,224
  RUA_Y: -1.17,      // nível da rua (sem meio-fio visível na maquete)
  LINHA: 7.40,       // linha branca pintada na rua, junto à calçada (distância da parede)
  RUA: 14.0,         // largura da rua
  CHAO_Y: GROUND_Y,  // chão da cidade (o plano do chão externo de arch.js)
  PORTA: 2.70,       // altura das portas
  PISO: 0.4225,      // piso dos degraus (4 pisos entre o bocel de cima, no patamar, e o pé da escada)
  TOTEM: { W: 2.05, ESP: 0.33, Y: 4.25 },          // totem do logo: face (w), espessura e topo
  CANTEIRO: { W: 5.30, Y: -0.15 },                  // frente dos canteiros e borda de cima
  // anexo cinza da direita: face (rente à parede) e fundo; EMPENA = topo da face [x, y], que sobe por baixo do telhado
  ANEXO: { W: 0.0, FUNDO: -14, EMPENA: [[11.6, 5.33], [14.5, 5.9], [18.6, 6.7], [22.0, 7.08], [27.3, 7.08]] },
  // telhado escuro sobre o pórtico e o anexo: frente (w), cumeeira (x, y), caimento das duas águas (m/m), onde ele termina
  // (x; à direita dali só a face cinza), a faixa escura baixa sobre a faixa vermelha [x inicial, y, subida m/m] e o fundo
  OITAO: { W: 0.67, U: 17.0, Y: 9.0, ESQ: 0.24, DIR: 0.268, FIM: 22.0, FAIXA: [-2.3, 5.63, 0.04], FUNDO: -14 },
  QUINA: 0.35,       // profundidade do poste laranja da quina (da frente da aba para dentro)
  // cúpula vista da rua: esfera da maquete (raio, altura do centro, distância do centro à parede); centro em u = anel
  CUPULA: { R: 14.13, Y: -2.84, W: -16.49 },
};

// Peças ao longo da fachada: x da planta (lado sul), medidos na maquete. ANCORA é o x do centro da cúpula (anel).
export const LAYOUT = {
  ANCORA: -19.43,
  canto: [11.28, 11.48],                                   // poste laranja da quina (frente), onde a marquise termina
  anexo: [11.6, 27.3],                                     // anexo cinza, rente à parede, atrás do poste (vai até onde o oitão desce)
  totem: [-13.86, -2.30],                                  // totem do logo (face em FACHADA.TOTEM.W)
  logo: [-13.69, -11.76, 2.20],                            // VILA JK retroiluminado: u0, u1 do quadro (letras em 80% dele: −13,50 a −11,95), altura do centro
  portas: [[-19.33, -17.47], [-16.83, -14.83], [-14.28, -12.42], [-2.40, -0.50], [0.07, 1.68]],
  // escadas: u0, u1, corrimãos e cor (laranja ao sol, vermelho escuro sob o pórtico). Corrimão da escada A (triangulado em
  // k97, k130 e k185): [u e w do poste de cima, u e w do poste do pé] — o laço vai reto de um ao outro, o poste de cima fica
  // no patamar, um pouco atrás da borda, e o do pé no último piso (sem trecho em nível). Na B (sob o pórtico, em sombra) o
  // corrimão é dado pelo u: em nível 0,55 m sobre o patamar e 0,3 m no pé
  escadas: [[-19.40, -13.85, [[-19.08, 3.39, -19.31, 5.64], [-16.67, 3.61, -16.87, 5.245], [-16.34, 3.61, -16.54, 5.245], [-13.85, 3.25, -14.02, 5.22]], 0],
    [-2.10, 1.65, [-1.98, 0.35, 0.70, 1.53], 1]],
  rampa: [-25.60, -24.20, -22.78, -21.34, -19.88],        // postes do guarda-corpo da rampa (passo de 1,43 m, continua)
  // guarda-corpo da rampa (medido em k130, k150, k185 e k195): [w, y do tubo de cima e do meio em u = -19,6, subida (m/m)
  // de cada um, postes]. O da frente é laranja e tem os postes; o de trás, vermelho, não mostra poste na maquete
  guarda: [[1.9, 1.21, 0.65, 0.100, 0.095, 1], [1.2, 1.22, 0.79, 0.067, 0.075, 0]],
  canteiros: [[null, -19.6, 0], [-13.8, -2.1, 0], [1.7, 12.15, 1]], // u0 (null = ponta), u1, folhagem (0) ou grama (1)
  arvore: [-8.65, 4.4],                                    // pé da árvore: u e w (no canteiro do meio)
  // copa: tufos [u, y, w, raio, peso] tirados do casco visual da folhagem da maquete (voxels que caem na copa em todos os 14
  // quadros com câmera, agrupados em 36 tufos): a copa abre para a esquerda sobre o totem (até u ≈ −15,5) e tem um grupo à
  // direita, alto, servido por troncos finos e escuros
  tufos: [
    [-14.71, 8.12, 2.31, 0.81, 81], [-14.3, 7.52, 3.96, 0.76, 96], [-14.16, 6.93, 5.38, 0.68, 75], [-14.07, 6.62, 2.49, 0.78, 97],
    [-13.93, 9.00, 2.01, 0.72, 85], [-13.72, 6.29, 6.77, 0.83, 81], [-13.6, 5.75, 4.7, 0.77, 85], [-13.55, 8.30, 3.34, 0.73, 86],
    [-13.16, 5.10, 7.57, 0.92, 91], [-13.0, 7.49, 5.29, 0.72, 63], [-12.68, 6.41, 2.14, 0.73, 88], [-12.67, 6.39, 3.63, 0.75, 101],
    [-12.37, 9.22, 2.26, 0.74, 78], [-12.26, 6.00, 8.01, 0.71, 73], [-12.08, 7.40, 2.13, 0.8, 101], [-12.08, 5.71, 5.78, 0.83, 88],
    [-12.05, 8.17, 4.0, 0.74, 75], [-11.91, 6.77, 6.7, 0.75, 83], [-11.3, 5.36, 7.84, 0.84, 99], [-11.22, 7.66, 5.21, 0.75, 82],
    [-10.87, 6.69, 4.18, 0.8, 86], [-10.85, 8.74, 3.47, 0.75, 70], [-10.79, 6.46, 6.18, 0.85, 62], [-10.76, 9.63, 2.09, 0.66, 53],
    [-10.55, 7.35, 2.44, 0.81, 72], [-7.58, 9.36, 3.63, 1.15, 64], [-6.82, 4.39, 7.86, 0.67, 49], [-5.73, 4.72, 6.42, 0.72, 31],
    [-5.65, 6.25, 7.42, 0.76, 51], [-4.58, 7.14, 5.9, 0.75, 69], [-4.11, 7.68, 7.65, 0.81, 44], [-3.5, 8.04, 4.3, 0.83, 69],
    [-2.97, 8.74, 6.0, 0.75, 50], [-2.2, 9.14, 2.48, 0.91, 38], [-1.82, 9.85, 4.23, 0.77, 44], [-0.58, 11.10, 2.41, 0.77, 31],
    [-9.3, 7.95, 3.6, 0.9, 70], [-8.6, 6.95, 5.2, 0.9, 70], [-8.0, 8.45, 4.6, 0.9, 60], [-9.0, 9.35, 2.8, 0.8, 60]],
  copa: [-15.5, 0.2, 1.3, 8.7, 4.0, 12.3],                 // caixa da copa (u0, u1, w0, w1, y0, y1): voos passam longe dela
  // sombra da copa, ajustada aos perfis medidos na maquete (u, y, w; elipsoides ao longo do sol): no totem (claro à esquerda de
  // u ≈ −12,9, manchado até −9, fundo à direita de −6), no muro e na folhagem do canteiro do meio (escuro de −8,6 a −3,4) e no
  // chão (mancha na calçada à direita do tronco: centro u, w e raios)
  sombra: { totem: [[-4.3, 3.2, 2.49], [9.2, 5.4, 1.8]], muro: [[-8.68, 5.87, 7.72], [4.18, 0.5, 0.53]], chao: [-7.5, 7.2, 1.15, 1.45] },
  portico: -2.30,                                          // à direita do totem a parede fica em sombra funda (pórtico)
};

const SUN_LOCAL = new THREE.Vector3(-0.4, 0.86, 0.32).normalize(); // sol de dia: alto, da esquerda, do lado da rua
const RED = [1.0, 0.075, 0.025], ORANGE = [1.0, 0.3, 0.04], WARM = [1.0, 0.6, 0.3];
const mul = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
const V3 = THREE.Vector3;
const hex = (h) => rgb(h); // sRGB → linear

// cores (lineares), amostradas na maquete de dia e ajustadas pela luz do 3D (sobreposição)
const C = {
  wall: hex(0x5d6470), portico: hex(0x3e434a), band: hex(0x050505), soffit: hex(0x040404),
  door: hex(0x727b80), seam: hex(0x050506), white: hex(0xd6d5da),
  totem: hex(0x93837a), stone: hex(0x7d6f64), riser: hex(0x836855), tread: hex(0x7c6a5e), nose: hex(0xf0944e),
  noseB: hex(0xac402c), treadB: hex(0x7a0808), riserB: hex(0x5a0a06), landB: hex(0x6b2c23),
  planter: hex(0x70695e), soil: hex(0x2b2418), paving: hex(0x98897d), line: hex(0xc8bdb0), asphalt: hex(0x90897b),
  hedge: hex(0xa69e5c), grass: hex(0xe6e78a),
  annex: hex(0x8d948b), roof: hex(0x725f52), bark: hex(0xc0b98d), barkD: hex(0x4a4630), orange: hex(0xff8a44), redrail: hex(0xac402c),
  rampO: hex(0xf26a48), rampR: hex(0x8a2a30), slab: hex(0x4a4743), curb: hex(0x8a8178),
};
// tipos de superfície (aExtra.x = tipo + 10 × grupo; grupo 1 = madeira da árvore, grupo 2 = volumes altos que só
// existem para a rua: anexo, oitão — somem quando a câmera sai da rua; grupo 3 = topo da marquise e laje, que se dissolvem no voo por cima da fachada). aExtra.y = brilho de LED próximo (noite)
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
  // âncora: o centro da cúpula (anel) cai no x medido da maquete; no lado sul u = x da planta
  const uRing = venue.ring.x * R[0] + venue.ring.z * R[1], ux = (x) => x - LAYOUT.ANCORA + uRing;
  const matrix = new THREE.Matrix4().set(R[0], 0, O[0], O[0] * w0, 0, 1, 0, 0, R[1], 0, O[1], O[1] * w0, 0, 0, 0, 1);
  // frente do prédio vista da rua: para cada u, o w (local, negativo) da parede do salão ou do nicho mais saliente. Em trechos
  // de 0,25 m, juntando os iguais: [ua, ub, w]. A laje entre a fachada e o salão vai só até ali.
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
    const fst = ws.findIndex(isFinite), lst = ws.length - 1 - [...ws].reverse().findIndex(isFinite);
    for (let i = 0; i < n; i++) if (!isFinite(ws[i])) ws[i] = ws[i < fst ? fst : lst];
    for (let i = 0; i < n; i++) {
      const ua = u0 + i * ST, ub = Math.min(u1, ua + ST), prev = front[front.length - 1];
      if (prev && Math.abs(prev[2] - ws[i]) < 0.01) prev[1] = ub; else front.push([ua, ub, ws[i]]);
    } }
  const P = (u, y, w) => new V3(R[0] * u + O[0] * (w0 + w), y, R[1] * u + O[1] * (w0 + w));
  return {
    lado, O, R, w0, u0, u1, matrix, front, ux, uRing,
    P,                                                                           // local → mundo
    X: (x, y, w) => P(ux(x), y, w),                                              // x medido (LAYOUT) → mundo
    local: (p) => ({ u: p.x * R[0] + p.z * R[1], w: p.x * O[0] + p.z * O[1] - w0, y: p.y }),
    dir: (u, y, w) => new V3(R[0] * u + O[0] * w, y, R[1] * u + O[1] * w).normalize(),
    // centro da cúpula vista da rua (mundo) e raio: esfera da maquete, à mesma distância da parede que lá
    dome: () => ({ c: P(uRing, FACHADA.CUPULA.Y, FACHADA.CUPULA.W), r: FACHADA.CUPULA.R }),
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
// logo VILA JK: letras escuras retroiluminadas (pedido do cliente: "luz amarela atrás das letras").
// canal R = máscara das letras (multiplica a cor do totem, borda macia); canal G = halo da luz que sai de trás delas
function makeLogoTex() {
  const w = 1024, h = 256, mk = (blur, bg, col, width) => {
    const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d');
    g.fillStyle = bg; g.fillRect(0, 0, w, h); g.filter = `blur(${blur}px)`;
    if (LOGOS.wordmark) drawLogo(g, 'wordmark', { cx: w / 2, cy: h / 2, width, color: col });
    return g.getImageData(0, 0, w, h).data; };
  const L = mk(3, '#fff', '#2a2a2a', w * 0.8), H1 = mk(10, '#000', '#fff', w * 0.8), H2 = mk(34, '#000', '#fff', w * 0.82);
  return canvasTex(w, h, (g) => {
    const im = g.createImageData(w, h), d = im.data;
    for (let i = 0; i < d.length; i += 4) {
      const halo = Math.min(255, H1[i] * 1.6 + H2[i] * 1.3);
      d[i] = L[i]; d[i + 1] = halo * (L[i] / 255); d[i + 2] = 0; d[i + 3] = 255; }
    g.putImageData(im, 0, 0);
  }, { srgb: false });
}
// folhas: 2 quadros de 256² — à esquerda um cacho de folhinhas miúdas (árvore), à direita folhagem baixa (canteiros)
function makeLeafTex() {
  const t = canvasTex(512, 256, (g) => {
    const r = rng(31);
    const leaf = (x, y, len, wid, ang, col, hi) => {
      g.save(); g.translate(x, y); g.rotate(ang);
      const gr = g.createLinearGradient(0, -wid, 0, wid); gr.addColorStop(0, hi); gr.addColorStop(1, col);
      g.fillStyle = gr; g.beginPath(); g.moveTo(-len / 2, 0); g.quadraticCurveTo(0, -wid, len / 2, 0); g.quadraticCurveTo(0, wid, -len / 2, 0); g.fill();
      g.restore();
    };
    // árvore: folhas médias (sem grão de pixel ao longe), verde-oliva acinzentado da maquete (#2b392e na sombra, #4a5a3a ao sol)
    const TREE = [['#2a3826', '#506641'], ['#33432c', '#5f7549'], ['#26331f', '#475b3a'], ['#3a4a30', '#6b7d51'], ['#2e3c28', '#566a40']];
    for (let i = 0; i < 58; i++) {
      const a = r() * Math.PI * 2, d = Math.pow(r(), 0.7) * 96, [c0, c1] = TREE[Math.floor(r() * TREE.length)];
      leaf(128 + Math.cos(a) * d, 128 + Math.sin(a) * d * 0.85, 40 + r() * 22, 11 + r() * 6, a + (r() - 0.5) * 1.2, c0, c1);
    }
    // canteiro: folhagem miúda oliva clara (#6c6e32), saindo do pé para cima
    const SH = [['#6a6e34', '#9a9c4e'], ['#787b3a', '#aaac5a'], ['#60632e', '#8c8e44'], ['#727538', '#a2a556']];
    // densa (massa cheia, como a maquete): mais folhas e maiores, as de cima mais claras (sol)
    for (let i = 0; i < 300; i++) {
      const x = 256 + 18 + r() * 220, y = 22 + Math.pow(r(), 0.8) * 218, [c0, c1] = SH[Math.floor(r() * SH.length)];
      leaf(x, y, 24 + r() * 18, 8 + r() * 5, -Math.PI / 2 + (r() - 0.5) * 2.4, c0, c1);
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
// tubo por uma polilinha (cotovelos simples: um tronco por trecho)
const tube = (G, pts, r, n, col) => { for (let i = 0; i + 1 < pts.length; i++) cone(G, pts[i], pts[i + 1], r, r, n, col); };
// caixa alinhada pelos limites (u0..u1, y0..y1, w0..w1)
const boxR = (G, u0, u1, y0, y1, w0, w1, col) => G.box((u0 + u1) / 2, (y0 + y1) / 2, (w0 + w1) / 2, u1 - u0, y1 - y0, w1 - w0, col);
// parede em w (olha para +w) de u0 a u1, com recortes retangulares [{u0,u1,y0,y1}]
function wallHoles(G, u0, u1, w, y0, y1, holes, col) {
  const hs = holes.filter((h) => h.u1 > u0 && h.u0 < u1).sort((a, b) => a.u0 - b.u0);
  let u = u0;
  for (const h of hs) {
    const a = Math.max(u0, h.u0), b = Math.min(u1, h.u1);
    if (a > u) G.wall([u, w], [a, w], y0, y1, true, col);
    if (h.y1 < y1) G.wall([a, w], [b, w], h.y1, y1, true, col);
    if (h.y0 > y0) G.wall([a, w], [b, w], y0, h.y0, true, col);
    u = b;
  }
  if (u < u1) G.wall([u, w], [u1, w], y0, y1, true, col);
}

// ------------------------------------------------------------------ árvore (tronco grosso + galhos até os tufos da copa)
// Como na maquete: um tronco grosso (3 caules colados, sem vãos) inclinado ~6° para −u até a forquilha (~3,2 m), que abre
// num galho grande para a esquerda (sobre o totem) e outro para cima e para a direita; à direita do tronco, 2 troncos finos e
// escuros sobem do pé até o grupo baixo da direita. Os galhos terminam dentro dos tufos (LAYOUT.tufos, já em u local);
// as folhas ficam só nos tufos (copa aberta, com céu entre eles, como a maquete).
function buildTree(G, leaves, base, tufos, rnd, cBark, cDark) {
  const v = (p) => [p.x, p.y, p.z];
  // galho curvo (2 trechos, o meio puxado para cima), afinando
  const limb = (a, b, ra, rb, n, col, up = 0.25) => {
    const m = a.clone().lerp(b, 0.5); m.y += up * a.distanceTo(b) * 0.25; m.x += (rnd() - 0.5) * 0.15; m.z += (rnd() - 0.5) * 0.15;
    const rm = (ra + rb) / 2; cone(G, v(a), v(m), ra, rm, n, col); cone(G, v(m), v(b), rm, rb, n, col);
  };
  const FY = 3.4, lean = -0.105, fork = base.clone().add(new V3(Math.sin(lean) * FY, FY, 0));
  // tronco: 3 caules colados, com sulcos entre eles (lado do sol claro, o outro escuro)
  for (const [du, dw, r] of [[-0.17, 0.08, 0.21], [0.14, 0.11, 0.2], [0.0, -0.15, 0.21], [0.05, 0.2, 0.15]]) {
    const a = base.clone().add(new V3(du, 0, dw)), b = fork.clone().add(new V3(du * 0.6, 0, dw * 0.6));
    limb(a, b, r * 1.35, r * 0.9, 9, cBark, 0.05);
  }
  const cen = (L) => { const c = new V3(), t = L.reduce((x, q) => x + q[4], 0); for (const q of L) c.addScaledVector(new V3(q[0], q[1], q[2]), q[4] / t); return c; };
  const left = tufos.filter((q) => q[0] < fork.x - 1.0), right = tufos.filter((q) => q[0] >= fork.x - 1.0);
  const high = right.filter((q) => q[1] > 8.3), low = right.filter((q) => q[1] <= 8.3);
  // ramos de um nó até cada tufo (param a 85% do caminho, dentro das folhas), com um galhinho lateral no meio
  const twigs = (node, L, r0, col) => { for (const q of L) { const t = new V3(q[0], q[1], q[2]), e = node.clone().lerp(t, 0.85); limb(node, e, r0, 0.035, 5, col, 0.4);
    const m = node.clone().lerp(e, 0.55), sd = new V3((rnd() - 0.5) * 2.2, 0.9 + rnd() * 0.8, (rnd() - 0.5) * 1.4); limb(m, m.clone().add(sd), r0 * 0.5, 0.025, 4, col, 0.3); } };
  // galho grande para a esquerda (dois trechos: sobe e abre), outro para cima e para a direita
  if (left.length) { const c = cen(left), e1 = fork.clone().add(new V3(-0.45, 1.5, 0.1)), e2 = e1.clone().lerp(c, 0.55);
    limb(fork, e1, 0.2, 0.15, 8, cBark, 0.2); limb(e1, e2, 0.15, 0.1, 7, cBark, 0.2);
    twigs(e1, left.filter((q) => q[0] > c.x + 0.6), 0.08, cBark); twigs(e2, left.filter((q) => q[0] <= c.x + 0.6), 0.08, cBark); }
  if (high.length) { const c = cen(high), e1 = fork.clone().add(new V3(0.3, 1.7, -0.1)), e2 = e1.clone().lerp(c, 0.5);
    limb(fork, e1, 0.17, 0.13, 8, cBark, 0.1); limb(e1, e2, 0.13, 0.08, 7, cBark, 0.2); twigs(e2, high, 0.07, cBark); }
  // troncos finos e escuros à direita do principal, do pé até o grupo baixo da direita
  if (low.length) {
    const tops = [new V3(base.x + 0.8, 5.3, base.z + 0.5), new V3(base.x + 1.1, 6.3, base.z - 0.2)];
    tops.forEach((t, i) => limb(base.clone().add(new V3(0.36 + 0.2 * i, 0, 0.14 - 0.24 * i)), t, 0.09, 0.065, 6, cDark, 0.05));
    for (const q of low) { const t = new V3(q[0], q[1], q[2]); const node = tops[t.distanceTo(tops[0]) < t.distanceTo(tops[1]) ? 0 : 1]; limb(node, node.clone().lerp(t, 0.85), 0.06, 0.03, 5, cDark, 0.4); }
  }
  // folhas: cartões espalhados em cada tufo (desvio ~0,8 do raio medido), em número proporcional ao peso do tufo
  const cc = cen(tufos);
  const g = () => { let x = 0; for (let i = 0; i < 4; i++) x += rnd(); return (x - 2) * 1.7; };
  for (const [u, y, w, r, n] of tufos) {
    const k = Math.round(Math.max(n, 70) * 0.4);
    for (let i = 0; i < k; i++) {
      const c = new V3(u + g() * r * 0.55, y + g() * r * 0.55, w + g() * r * 0.7);
      leaves.card(c, 0.75 + rnd() * 0.45, cc, rnd, 1);
    }
  }
}

// tons das touceiras (multiplicam a textura): canteiro do meio e canteiro da rampa (calibrados pela maquete ao sol)
const TUFT0 = 1.3, TUFT1 = [1.0, 0.86, 1.2], TUFT2 = [2.1, 1.3, 0.55];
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
      const ao = clamp(0.5 + 0.5 * cen.distanceTo(canopyC) / 5.5, 0.4, 1.0) * (0.8 + 0.2 * clamp((cen.y - canopyC.y) / 3 + 0.5, 0, 1));
      const tint = 1.2 + rnd() * 0.5, col = [ao * tint * (0.85 + rnd() * 0.1), ao * tint, ao * tint * (1.3 + rnd() * 0.2)]; // verde-acinzentado frio (maquete)
      quad(cen, ax, ay, N, 0, col, [rnd(), grp]);
    },
    // touceira do canteiro: dois cartões em X, em pé
    // touceira do canteiro: dois cartões em X, em pé. Estilo 0 grama (folhinha miúda), 1 forração do canteiro do meio (mais
    // clara), 2 folhas largas amarelo-esverdeadas do canteiro da rampa (o cacho de folhas maiores do quadro da árvore)
    tuft(cen, w, h, rnd, style = 0) {
      const a = rnd() * Math.PI, k = 0.85 + rnd() * 0.3;
      const col = style === 2 ? TUFT2.map((x, i) => x * k * (i === 1 ? 0.92 + rnd() * 0.16 : 1))
        : [1.19 * k, 1.15 * (0.9 + rnd() * 0.2), 1.35 * (0.85 + rnd() * 0.3)].map((x, i) => x * (style === 1 ? TUFT1[i] : TUFT0));
      const top = cen.clone().add(new V3(0, h / 2, 0));
      for (const da of [0, Math.PI / 2]) {
        const ax = new V3(Math.cos(a + da) * w / 2, 0, Math.sin(a + da) * w / 2), ay = new V3(0, h / 2, 0);
        quad(top, ax, ay, new V3(0, 1, 0), style === 2 ? 0 : 1, col, [rnd(), 0]);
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
// montantes, 3 reboco (vizinhos), 6 concreto claro com rasgos verticais de vidro, 7 prédio branco com faixas de vidro
// (atrás da árvore), 8 vidro claro com aletas brancas espaçadas (as torres da direita da maquete). uv = (metros ao longo da face, metros desde o chão).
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
      quad(P(-hw, hd, y1), P(hw, hd, y1), P(hw, -hd, y1), P(-hw, -hd, y1), [0, 1, 0], [0, 0], [w, d], [T[0], 4 + (T[1] > 9.5 ? 10 : 0), T[2], T[3]]);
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
// sombra da copa no referencial local (u, y, w), pelos perfis medidos na maquete (LAYOUT.sombra): no totem e no canteiro do
// meio, elipsoides ao longo do sol, manchadas na borda (vãos entre as folhas); na calçada e na rua, a mancha à direita do pé
const TREE_SHADOW_GLSL = `
  uniform vec3 uShC1; uniform vec3 uShR1; uniform vec3 uShC2; uniform vec3 uShR2; uniform vec4 uShG; uniform vec2 uShT; uniform vec2 uShM;
  uniform vec3 uSunL;
  float ellSh(vec3 p, vec3 C, vec3 R, sampler2D nz){
    vec3 o = (p - C) / R, d = uSunL / R;
    float a = dot(d, d), b = dot(o, d), t = max(-b / a, 0.0);
    vec3 q = o + t * d; float m = length(q);
    float s = (1.0 - smoothstep(0.62, 1.0, m)) * step(0.0, t);
    // manchas de folha: ruído na própria superfície (borrões de ~0,3–0,6 m), mais vazadas na borda da sombra
    // (no totem, riscos alongados na diagonal, de cima à esquerda para baixo à direita, como as folhas projetadas na maquete)
    vec2 sd = vec2(0.8 * (p.x + 0.4 * p.z) - 0.6 * p.y, 0.6 * (p.x + 0.4 * p.z) + 0.8 * p.y);
    float n = texture2D(nz, sd * vec2(0.08, 0.26)).g * 0.65 + texture2D(nz, sd * vec2(0.2, 0.6) + 0.37).g * 0.35;
    float k = mix(smoothstep(0.39, 0.59, n), 1.0, 1.0 - smoothstep(0.3, 0.72, m));
    return 1.0 - 0.96 * s * k;
  }
  float treeShadowL(vec3 p, sampler2D nz, float ground){
    if (ground > 0.5) {
      if (p.y > -0.9) return 1.0;
      vec2 e = (p.xz - uShG.xy) / uShG.zw;
      float n = texture2D(nz, p.xz * 0.33).g * 0.6 + texture2D(nz, p.xz * 0.81 + 0.3).g * 0.4;
      return 1.0 - 0.55 * (1.0 - smoothstep(0.55, 1.0, length(e) * 0.85 + 0.7 * (n - 0.5)));
    }
    if (p.z > 1.55 && p.z < 2.2 && p.y > 0.02 && p.y < 4.4 && p.x > uShT.x && p.x < uShT.y) return ellSh(p, uShC1, uShR1, nz);
    if (p.z > 3.85 && p.z < 5.45 && p.y < 0.8 && p.x > uShM.x - 0.1 && p.x < uShM.y + 0.1) return ellSh(p, uShC2, uShR2, nz);
    return 1.0;
  }`;
// sombra de caixas (marquise, totem, anexo) no referencial local: o raio do ponto para o sol atravessa a caixa?
const BOX_SHADOW_GLSL = `
  float boxHit(vec3 p, vec3 d, vec3 a, vec3 b){
    vec3 inv = 1.0 / d, t0 = (a - p) * inv, t1 = (b - p) * inv, tn = min(t0, t1), tf = max(t0, t1);
    float n = max(max(tn.x, tn.y), tn.z), f = min(min(tf.x, tf.y), tf.z);
    return step(max(n, 0.03), f);
  }`;

// corrimãos das escadas como segmentos no referencial local (u, y, w): tubos (cima, meio e as curvas do laço) e postes.
// Corrimão dado por [ut, wt, uf, wf] (escada A): laço reto do poste de cima (no patamar) ao do pé (no último piso), a RH e RM
// acima da linha dos bocéis em cada ponta. Dado por u (escada B): em nível 0,55 m sobre o patamar e 0,3 m no pé.
const RH = 1.17, RM = 0.62;
function railSegs(F, r) {
  const CY = FACHADA.CALCADA_Y, PD = FACHADA.PATAMAR, P = FACHADA.PISO, rise = -CY / 5, yB = -4 * rise, wB = PD + 4 * P;
  const yS = (w) => -clamp((w - PD) / P, 0, 4) * rise;                                   // linha dos bocéis
  const yF = (w) => (w <= PD + 1e-3 ? 0 : w >= wB - 1e-3 ? CY : -Math.ceil((w - PD) / P - 1e-6) * rise); // piso sob w
  const S = [], seg = (pts) => { for (let i = 0; i + 1 < pts.length; i++) S.push([pts[i], pts[i + 1]]); };
  if (Array.isArray(r)) {
    const [ut, wt, uf, wf] = [F.ux(r[0]), r[1], F.ux(r[2]), r[3]], H = RH, M = RM;
    const T = [ut, yS(wt) + H, wt], B = [uf, yS(wf) + H, wf], Tm = [ut, yS(wt) + M, wt], Bm = [uf, yS(wf) + M, wf];
    seg([T, B]); seg([Tm, Bm]);
    seg([T, [ut, T[1] - 0.08, wt - 0.05], [ut, Tm[1] + 0.08, wt - 0.05], Tm]);
    seg([B, [uf, B[1] - 0.08, wf + 0.05], [uf, Bm[1] + 0.08, wf + 0.05], Bm]);
    S.push([[ut, yF(wt), wt], T], [[uf, yF(wf), wf], B]);
    return { segs: S, a: [ut, wt], b: [uf, wf] };
  }
  const u = F.ux(r), H = 1.15, M = 0.62, wT0 = PD - 0.55, wB1 = wB + 0.3;
  seg([[u, H, wT0], [u, H, PD], [u, yB + H, wB], [u, yB + H, wB1]]); seg([[u, M, wT0 + 0.06], [u, M, PD], [u, yB + M, wB], [u, yB + M, wB1 - 0.06]]);
  seg([[u, H, wT0], [u, H - 0.08, wT0 - 0.04], [u, M + 0.08, wT0 - 0.04], [u, M, wT0 + 0.06]]);
  seg([[u, yB + H, wB1], [u, yB + H - 0.08, wB1 + 0.04], [u, yB + M + 0.08, wB1 + 0.04], [u, yB + M, wB1 - 0.06]]);
  S.push([[u, 0, PD - 0.1], [u, H, PD - 0.1]], [[u, CY, wB1 - 0.1], [u, yB + H, wB1 - 0.1]]);
  return { segs: S, a: [u, wT0 - 0.1], b: [u, wB1 + 0.1] };
}
// sombra fina dos corrimãos (tubos de 3 cm) no piso, nos degraus e na calçada: o raio do ponto para o sol cruza o plano
// vertical de cada corrimão perto dos tubos e postes (mesmos segmentos da geometria), com penumbra que cresce com a distância
function thinShadowGLSL(F) {
  const f = (v) => v.toFixed(3);
  const rails = LAYOUT.escadas.flatMap((e) => e[2].map((r) => railSegs(F, r)));
  const ua = Math.min(...LAYOUT.escadas.map((e) => F.ux(e[0]))) - 3, ub = Math.max(...LAYOUT.escadas.map((e) => F.ux(e[1]))) + 3;
  const fn = rails.map(({ segs, a, b }, i) => {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]), D = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
    const q = (p) => `vec2(${f(D[0] * (p[0] - a[0]) + D[1] * (p[2] - a[1]))}, ${f(p[1])})`;
    const e = segs.map(([p, r]) => `segD(q, ${q(p)}, ${q(r)})`).reduce((acc, x) => `min(${acc}, ${x})`);
    return `
  float rail${i}(vec3 p, vec3 d){
    vec2 A = vec2(${f(a[0])}, ${f(a[1])}), D = vec2(${f(D[0])}, ${f(D[1])}), N = vec2(D.y, -D.x);
    float den = dot(N, d.xz); if (abs(den) < 1e-3) return 1.0;
    float t = dot(N, A - p.xz) / den; if (t < 0.0 || t > 5.0) return 1.0;
    vec3 h = p + d * t; vec2 q = vec2(dot(D, h.xz - A), h.y);
    return mix(0.1, 1.0, smoothstep(0.03, 0.05 + 0.016 * t, ${e}));
  }`;
  }).join('');
  return `
  float segD(vec2 p, vec2 a, vec2 b){ vec2 pa = p - a, ba = b - a; return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0)); }
  ${fn}
  float railShadow(vec3 p, vec3 d){
    if (p.x < ${f(ua)} || p.x > ${f(ub)}) return 1.0;
    return ${rails.map((_, i) => `rail${i}(p, d)`).join(' * ')};
  }`;
}

// ------------------------------------------------------------------ materiais
function bodyMaterial(U, F, T, tree, G0) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0.0 });
  m.envMapIntensity = 0.25;
  const CH = FACHADA.CHAO_Y.toFixed(2);
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, {
      uDay: U.day, uMapMix: U.mapMix, uCut: U.cut, uNoise: U.noise, uPaper: U.paper, uAtlas: { value: T.logo }, uRua: F.rua, uTop: F.top,
      uFr: { value: new THREE.Vector4(F.R[0], F.R[1], F.O[0], F.O[1]) }, uFw: { value: F.w0 },
      uShC1: { value: tree.sh.c1 }, uShR1: { value: tree.sh.r1 }, uShC2: { value: tree.sh.c2 }, uShR2: { value: tree.sh.r2 }, uShG: { value: tree.sh.g },
      uShT: { value: tree.sh.tt }, uShM: { value: tree.sh.cm },
      uSunW: { value: F.sun }, uSunL: { value: F.sunL }, uTreeBase: { value: tree.base.y }, uTreeBaseW: { value: tree.base },
      uFac: { value: new THREE.Vector4(FACHADA.TOPO, FACHADA.ABA, FACHADA.TOTEM.W, FACHADA.PATAMAR) },
      uMq0: { value: G0.mq0 }, uMq1: { value: G0.mq1 }, uTt0: { value: G0.tt0 }, uTt1: { value: G0.tt1 }, uAx0: { value: G0.ax0 }, uAx1: { value: G0.ax1 }, uRf0: { value: G0.rf0 }, uRf1: { value: G0.rf1 },
      uDoorA: { value: G0.doorA }, uSpan: { value: new THREE.Vector2(F.u0, F.u1) },
    });
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec2 aExtra; varying vec3 vWp; varying vec2 vK; varying vec2 vLuv; uniform float uCut; uniform float uRua; uniform vec3 uTreeBaseW;
        ${SINK_GLSL}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vK = aExtra; vLuv = uv;
        float grp = floor(aExtra.x / 10.0 + 0.01);
        // volumes altos que só existem para a rua (anexo, oitão, laje): afundam no chão quando a câmera sai da rua
        if (grp > 1.5 && grp < 2.5) transformed.y = ${CH} + (transformed.y - (${CH})) * uRua;
        // ida para a vista de cima: a madeira da árvore (grupo 1) recolhe inteira para o pé (em 3D: no mapa não sobra risco
        // deitado); o resto acima do patamar afunda. O corpo já está em coordenadas de mundo.
        if (grp > 0.5 && grp < 1.5) transformed = mix(transformed, uTreeBaseW, smoothstep(0.22, 0.62, uCut));
        else if (transformed.y > 0.0) transformed.y *= facSink(uCut);
        vWp = (modelMatrix * vec4(transformed, 1.0)).xyz;`);
    s.fragmentShader = s.fragmentShader
      // não é cortada: afunda (o plano de corte de fora fica rente ao topo dela). Grupo 3 (topo da marquise e laje) se dissolve
      // em pontilhado com uTop (sem ordenar transparência, sem draw call a mais)
      .replace('#include <clipping_planes_fragment>', 'if (vK.x > 29.5 && uTop > 0.001 && fract(sin(dot(floor(gl_FragCoord.xy), vec2(12.9898, 78.233))) * 43758.5453) < uTop) discard;')
      .replace('#include <common>', `#include <common>
        varying vec3 vWp; varying vec2 vK; varying vec2 vLuv; uniform float uDay; uniform float uMapMix; uniform sampler2D uNoise; uniform sampler2D uAtlas; uniform vec3 uPaper;
        uniform vec4 uFac; uniform vec2 uSpan; uniform float uTreeBase; uniform float uTop; uniform vec3 uSunW;
        uniform vec3 uMq0; uniform vec3 uMq1; uniform vec3 uTt0; uniform vec3 uTt1; uniform vec3 uAx0; uniform vec3 uAx1; uniform vec3 uRf0; uniform vec3 uRf1; uniform vec4 uDoorA;
        ${FRAME_GLSL}
        ${TREE_SHADOW_GLSL}
        ${BOX_SHADOW_GLSL}
        ${thinShadowGLSL(F)}
        ${MAPBG_GLSL}
        float kindIs(float k){ return 1.0 - step(0.5, abs(mod(vK.x, 10.0) - k)); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec2 fUW = locUW(vWp); float fKind = mod(vK.x, 10.0);
        // sombra da copa (o sol e o céu que ela tapa); os caules, claros como na maquete, quase não pegam
        float fGround = clamp(kindIs(2.0) + kindIs(3.0), 0.0, 1.0);
        float fTree = uDay > 0.01 ? treeShadowL(vec3(fUW.x, vWp.y, fUW.y), uNoise, fGround) : 1.0;
        float fN = texture2D(uNoise, vec2(fUW.x, vWp.y + fUW.y) * 0.11).g, fN2 = texture2D(uNoise, vec2(fUW.x, fUW.y + vWp.y) * 0.9).g;
        diffuseColor.rgb *= 0.94 + 0.12 * fN;
        // calçada e patamar: lisos como na maquete (sem juntas), só um grão leve; junto ao muro dos canteiros, sombra de contato
        if (kindIs(2.0) > 0.5) { float d = fUW.y - ${FACHADA.CANTEIRO.W.toFixed(2)};
          diffuseColor.rgb *= (0.95 + 0.1 * fN2) * (1.0 - 0.5 * (1.0 - smoothstep(0.0, 0.5, d)) * step(-0.01, d) * step(vWp.y, ${(FACHADA.CALCADA_Y - 0.005).toFixed(3)})); }
        if (kindIs(9.0) > 0.5) diffuseColor.rgb *= (0.95 + 0.1 * fN2);
        // totem, de dia: o alto escurece debaixo do forro (como na maquete, onde o terço de cima fica na penumbra)
        diffuseColor.rgb *= 1.0 - uDay * 0.5 * smoothstep(2.2, 4.0, vWp.y) * step(abs(fUW.y - uTt1.z), 0.03) * step(uTt0.x, fUW.x) * step(fUW.x, uTt1.x);
        // portas: vidro preto lustroso, um reflexo suave e vertical no alto da folha
        if (kindIs(1.0) > 0.5) diffuseColor.rgb *= 0.8 + 0.45 * smoothstep(1.3, 2.6, vWp.y);
        // maciço dos canteiros: folhas miúdas (mosqueado forte, em duas escalas)
        if (kindIs(7.0) > 0.5) diffuseColor.rgb *= 0.45 + 0.75 * texture2D(uNoise, vec2(fUW.x, fUW.y + vWp.y) * 2.3).g + 0.35 * (texture2D(uNoise, vec2(fUW.x, fUW.y + vWp.y) * 7.1).g - 0.5);
        // asfalto: grão fino e manchas
        if (kindIs(3.0) > 0.5) diffuseColor.rgb *= (0.88 + 0.2 * fN2) * (0.92 + 0.16 * texture2D(uNoise, fUW * 0.031).g);
        // casca: listras verticais
        if (kindIs(5.0) > 0.5) diffuseColor.rgb *= 0.8 + 0.35 * texture2D(uNoise, vec2(atan(vWp.x, vWp.z) * 0.8, vWp.y * 0.35)).g;
        // logo no totem (baixo-relevo escuro sobre o concreto)
        if (kindIs(6.0) > 0.5) diffuseColor.rgb *= texture2D(uAtlas, vLuv).r;
        // vista de cima: o entorno fica neutro e mais escuro (não compete com as categorias)
        diffuseColor.rgb *= 1.0 - 0.45 * uMapMix;`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = fKind < 0.5 ? 0.9 : fKind < 1.5 ? 0.45 : fKind < 3.5 ? 0.95 : fKind < 4.5 ? 0.42 : fKind > 7.5 && fKind < 8.5 ? 0.5 : fKind > 8.5 ? 0.85 : 0.9;`)
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = 0.0;')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        {
          // sol de dia (luz direcional falsa) com a sombra da copa, da marquise, do totem e do anexo
          vec3 pL = vec3(fUW.x, vWp.y, fUW.y);
          float sh = fTree;
          sh *= 1.0 - 0.95 * boxHit(pL, uSunL, uMq0, uMq1);
          sh *= 1.0 - 0.95 * boxHit(pL, uSunL, uTt0, uTt1);
          sh *= 1.0 - 0.95 * boxHit(pL, uSunL, uAx0, uAx1);
          sh *= 1.0 - 0.95 * boxHit(pL, uSunL, uRf0, uRf1);
          sh *= railShadow(pL, uSunL);
          // sob a copa o céu e o rebatimento também somem (sombra funda, como na maquete)
          // (os troncos, sob a copa, quase sem céu: o lado do sol claro e o outro bem escuro, como na maquete)
          float fAmb = mix(mix(fTree, 0.2, kindIs(5.0)), 1.0, 0.6 * fGround);
          reflectedLight.indirectDiffuse *= mix(1.0, 0.04 + 0.96 * fAmb, uDay);
          IncidentLight sun; sun.direction = normalize((viewMatrix * vec4(uSunW, 0.0)).xyz);
          sun.color = vec3(2.3, 2.15, 1.9) * uDay * sh; sun.visible = true;
          RE_Direct(sun, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
        }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        {
          vec3 nW = normalize((vec4(normal, 0.0) * viewMatrix).xyz);
          float up = nW.y, facing = dot(nW.xz, uFr.zw);
          // dia: céu claro como luz ambiente (mais forte nas faces para cima) e rebatimento do chão; sob a marquise o céu
          // some pela metade (a parede e as portas ficam na sombra funda, como na maquete)
          float under = step(fUW.y, uFac.y + 0.02) * step(vWp.y, uMq0.y + 0.01) * step(uMq0.x, fUW.x) * step(fUW.x, uMq1.x) * (1.0 - smoothstep(1.6, uFac.y, fUW.y));
          float fSky = mix(mix(fTree, 0.2, kindIs(5.0)), 1.0, 0.6 * fGround), sky = (1.0 - 0.3 * under) * (0.07 + 0.93 * fSky);
          // bocéis (e de leve os corrimãos): o laranja da maquete é vivo também de dia, como se acendesse um pouco
          totalEmissiveRadiance += uDay * kindIs(4.0) * vK.y * diffuseColor.rgb * 0.5;
          totalEmissiveRadiance += uDay * diffuseColor.rgb * (vec3(0.34, 0.4, 0.5) * (0.55 + 0.45 * up) * sky + vec3(0.1, 0.09, 0.08) * (0.5 - 0.5 * up) * (0.1 + 0.9 * fSky));
          // noite: a faixa vermelha lava o forro e o alto do que está embaixo dela; luz suave nas portas e no patamar em frente
          // a elas, bocéis acesos, pé da árvore; o resto fica no escuro da rua (nada estourado)
          vec3 e = vec3(0.0);
          float soffit = step(up, -0.5) * step(abs(vWp.y - uMq0.y), 0.06) * step(fUW.y, uFac.y + 0.02);
          e += vec3(1.0, 0.1, 0.035) * soffit * (0.03 + 0.35 * smoothstep(0.6, uFac.y, fUW.y));
          float front = step(0.4, facing) * step(fUW.y, uFac.y) * step(-0.25, fUW.y) * step(uMq0.x, fUW.x) * step(fUW.x, uMq1.x);
          e += vec3(1.0, 0.12, 0.04) * front * 0.12 * exp(-(uMq0.y - vWp.y) / 0.7) * step(vWp.y, uMq0.y + 0.01);
          e += diffuseColor.rgb * vec3(0.06, 0.065, 0.08);                                                 // brilho difuso da cidade
          // luz de serviço embutida no forro: lava de leve a parede, as portas e o pé do totem sob a marquise (de noite a
          // fachada inteira se lê, sem estourar)
          // (o corte em w fica entre a frente do totem, 2,05, e a da marquise, 2,10, com margem: um step() rente à face do
          // totem acendia e apagava por coluna de pixel — o "código de barras" de noite)
          float sw = step(0.4, facing) * (1.0 - smoothstep(uFac.z + 0.02, uFac.y + 0.02, fUW.y)) * step(uMq0.x, fUW.x) * step(fUW.x, uMq1.x) * step(vWp.y, uMq0.y - 0.02) * step(-0.05, vWp.y);
          e += sw * diffuseColor.rgb * vec3(1.0, 0.78, 0.58) * 0.55 * exp(-(uMq0.y - vWp.y) / 2.2);
          // totem: luz rasante de cima (escondida sob o forro): o VILA JK escuro se lê sobre o concreto
          float onTotem = step(0.4, facing) * (1.0 - smoothstep(0.08, 0.16, abs(fUW.y - uTt1.z))) * step(uTt0.x, fUW.x) * step(fUW.x, uTt1.x);
          e += onTotem * diffuseColor.rgb * vec3(1.0, 0.82, 0.62) * 0.5 * exp(-(uTt1.y - vWp.y) / 1.8);
          // portas: vidro preto com um reflexo quente de dentro; poça de luz quente no patamar em frente a cada grupo
          e += kindIs(1.0) * vec3(1.0, 0.62, 0.36) * 0.012 * (0.4 + 0.6 * smoothstep(0.2, 2.4, vWp.y));
          float pool = kindIs(9.0) * (step(uDoorA.x, fUW.x) * step(fUW.x, uDoorA.y) + step(uDoorA.z, fUW.x) * step(fUW.x, uDoorA.w)) * exp(-max(fUW.y, 0.0) / 1.6);
          e += diffuseColor.rgb * vec3(1.0, 0.66, 0.4) * 0.35 * pool;
          e += vec3(1.0, 0.6, 0.3) * vK.y * 0.2;                                                            // LED dos bocéis
          e += kindIs(4.0) * vec3(1.0, 0.25, 0.04) * (0.035 + 0.22 * vK.y);                                // corrimãos
          e += kindIs(5.0) * vec3(1.0, 0.55, 0.25) * 0.06 * exp(-(vWp.y - uTreeBase) / 3.0);             // troncos: luz subindo
          totalEmissiveRadiance += e * (1.0 - uDay) * (1.0 - 0.6 * uMapMix);
          // logo retroiluminado: luz amarela atrás das letras (forte de noite, ainda visível de dia)
          totalEmissiveRadiance += kindIs(6.0) * texture2D(uAtlas, vLuv).g * vec3(1.0, 0.74, 0.16) * mix(2.4, 0.5, uDay) * (1.0 - 0.6 * uMapMix);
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
  const m = new THREE.MeshStandardMaterial({ map: tex, vertexColors: true, alphaTest: 0.5, alphaToCoverage: true, side: THREE.DoubleSide, roughness: 0.8, metalness: 0 });
  m.envMapIntensity = 0.2;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uDay: U.day, uMapMix: U.mapMix, uCut: U.cut, uTime: U.time, uNoise: U.noise,
      uShC1: { value: tree.sh.c1 }, uShR1: { value: tree.sh.r1 }, uShC2: { value: tree.sh.c2 }, uShR2: { value: tree.sh.r2 }, uShG: { value: tree.sh.g },
      uShT: { value: tree.sh.tt }, uShM: { value: tree.sh.cm }, uSunL: { value: F.sunL },
      uFr: { value: new THREE.Vector4(F.R[0], F.R[1], F.O[0], F.O[1]) }, uFw: { value: F.w0 },
      uSunW: { value: F.sun }, uTreeBase: { value: tree.base.y } });
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aC; attribute vec2 aR; varying vec3 vWp; varying float vGrp; uniform float uCut; uniform float uTime; uniform float uTreeBase;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vGrp = aR.y;
        if (aR.y > 0.5) {
          // árvore: balanço leve (mais no alto) e, na ida para a vista de cima, as folhas caem uma a uma
          float h = clamp((aC.y - uTreeBase) / 12.0, 0.0, 1.0), ph = aR.x * 6.283;
          transformed += vec3(sin(uTime * 0.9 + ph + aC.x * 0.2), 0.0, cos(uTime * 0.7 + ph * 1.3)) * 0.05 * h;
          float k = 1.0 - smoothstep(0.08 + 0.3 * aR.x, 0.16 + 0.3 * aR.x, uCut);
          transformed = aC + (transformed - aC) * k;
        } else {
          // touceiras: balanço leve; na ida para a vista de cima encolhem para o centro
          transformed.x += sin(uTime * 1.3 + aR.x * 9.0 + aC.z) * 0.03 * max(0.0, position.y - aC.y);
          transformed = aC + (transformed - aC) * (1.0 - smoothstep(0.35, 0.8, uCut));
        }
        vWp = (modelMatrix * vec4(transformed, 1.0)).xyz;`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <clipping_planes_fragment>', '') // não é cortada: a copa recolhe
      .replace('#include <common>', `#include <common>
        varying vec3 vWp; varying float vGrp; uniform float uDay; uniform float uMapMix; uniform sampler2D uNoise; uniform vec3 uSunW;
        ${FRAME_GLSL}
        ${TREE_SHADOW_GLSL}`)
      // folhas: a normal é a do volume da copa nos dois lados do cartão (sem virar no verso)
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal); nonPerturbedNormal = normal;')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        {
          vec2 lw = locUW(vWp); float sh = vGrp > 0.5 || uDay < 0.01 ? 1.0 : treeShadowL(vec3(lw.x, vWp.y, lw.y), uNoise, 0.0);
          IncidentLight sun; sun.direction = normalize((viewMatrix * vec4(uSunW, 0.0)).xyz);
          // luz "embrulhada": folha translúcida também clareia do lado oposto ao sol
          float wrap = 0.35 + 0.65 * max(dot(normal, sun.direction), 0.0);
          sun.color = vec3(2.0, 1.9, 1.6) * uDay * sh * wrap; sun.visible = true;
          IncidentLight s2 = sun; s2.direction = normal;
          RE_Direct(s2, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
        }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        {
          float up = dot(normal, normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz));
          totalEmissiveRadiance += uDay * diffuseColor.rgb * vec3(0.42, 0.46, 0.4) * (0.6 + 0.4 * up);
          // noite: a luz quente que sobe do pé da árvore pega por baixo da copa; touceiras pegam um pouco do LED dos bocéis
          totalEmissiveRadiance += (1.0 - uDay) * diffuseColor.rgb * (vGrp > 0.5 ? vec3(1.0, 0.62, 0.32) * 1.6 * clamp(0.5 - 0.75 * up, 0.12, 1.25) * exp(-max(vWp.y - 3.0, 0.0) / 5.0) + vec3(0.025, 0.03, 0.035) : vec3(0.03, 0.04, 0.03));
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

// LEDs: de noite acesos (bloom); de dia viram pintura (aExtra.x = brilho de dia; aExtra.y = quanto o tom vai para o branco
// do reflexo). Na ida para a vista de cima afundam junto com a fachada (e as luzes de obstáculo com os prédios) e apagam
// antes de sumir (apply).
function ledMaterial(U) {
  const m = new THREE.MeshBasicMaterial({ vertexColors: true });
  m.onBeforeCompile = (s) => {
    s.uniforms.uDay = U.day; s.uniforms.uCut = U.cut;
    const CH = FACHADA.CHAO_Y.toFixed(2);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nattribute vec2 aExtra; varying vec2 vDay; uniform float uCut;\n${SINK_GLSL}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vDay = aExtra;
        if (transformed.y > 20.0) transformed.y = ${CH} + (transformed.y - (${CH})) * towerSink(uCut); // topo dos prédios
        else if (transformed.y > 0.0) transformed.y *= facSink(uCut);`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uDay; uniform float uCut; varying vec2 vDay;')
      .replace('#include <clipping_planes_fragment>', '')
      .replace('#include <color_fragment>', `#include <color_fragment>
        { float mx = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b));
          vec3 paint = mix(diffuseColor.rgb / max(mx, 1e-3), vec3(1.0, 0.86, 0.8), vDay.y) * vDay.x;
          diffuseColor.rgb = mix(diffuseColor.rgb, paint, uDay) * (1.0 - smoothstep(0.3, 0.58, uCut)); }`);
  };
  m.customProgramCacheKey = () => 'fachada-led';
  return m;
}

function towerMaterial(U, F) {
  const m = new THREE.MeshBasicMaterial({ color: 0xffffff });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uDay: U.day, uCut: U.cut, uTime: U.time, uSunW: { value: F.sun }, uRua: F.rua });
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aT; varying vec4 vT; varying vec3 vWp; varying vec3 vWN; varying vec2 vQ; uniform float uCut; uniform float uRua;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vT = aT; vQ = uv; vWN = normalize(mat3(modelMatrix) * normal);
        // vista de cima: os prédios afundam no chão (na ida) e sobem de volta (na volta)
        transformed.y = ${FACHADA.CHAO_Y.toFixed(2)} + (transformed.y - (${FACHADA.CHAO_Y.toFixed(2)})) * (1.0 - smoothstep(0.03, 0.55, uCut)) * (aT.y > 9.5 ? uRua : 1.0);
        vWp = (modelMatrix * vec4(transformed, 1.0)).xyz;`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec4 vT; varying vec3 vWp; varying vec3 vWN; varying vec2 vQ; uniform float uDay; uniform float uTime; uniform vec3 uSunW;
        float th(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }`)
      .replace('#include <clipping_planes_fragment>', '') // o corte de maquete não fatia os prédios (eles afundam)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          vec3 N = normalize(vWN), Vd = normalize(cameraPosition - vWp);
          float style = mod(floor(vT.y + 0.5), 10.0), seed = floor(vT.x * 64.0 + 0.5) * 0.37;
          vec2 g = vec2(vQ.x / vT.w, vQ.y / vT.z), cid = floor(g), f = fract(g), fw = fwidth(g);
          float aa = smoothstep(0.25, 0.7, max(fw.x, fw.y)); // janela menor que ~2 px: usa a média (sem cintilar)
          // máscara de vidro: montante fino e laje (faixa) entre andares; estilo 1 tem faixas largas, 2 montantes largos,
          // 6 só rasgos verticais estreitos (concreto claro entre eles), 7 faixas de vidro corridas entre peitoris brancos,
          // 8 pano de vidro com aletas brancas finas
          float mw = style > 1.5 ? 0.16 : 0.09, sw = style > 0.5 && style < 1.5 ? 0.36 : 0.12;
          if (style > 5.5 && style < 6.5) { mw = 0.36; sw = 0.0; }
          if (style > 6.5 && style < 7.5) { mw = 0.025; sw = 0.46; }
          if (style > 7.5) { mw = 0.09; sw = 0.0; }
          vec2 e = max(fw, vec2(1e-4));
          float gx = smoothstep(mw - e.x, mw + e.x, f.x) * smoothstep(mw - e.x, mw + e.x, 1.0 - f.x);
          float gy = smoothstep(sw - e.y, sw + e.y, f.y);
          float glassM = mix(gx * gy, (1.0 - 2.0 * mw) * (1.0 - sw), aa);
          float roof = step(0.5, N.y);
          vec3 sunC = vec3(1.0, 0.95, 0.85);
          float lamb = max(dot(N, uSunW), 0.0);
          // ---- dia: vidro reflete o céu ciano da maquete e um pouco da cidade embaixo
          vec3 Rf = reflect(-Vd, N); float re = Rf.y;
          vec3 sky = mix(vec3(0.17, 0.27, 0.34), vec3(0.08, 0.19, 0.3), smoothstep(0.0, 0.7, re));
          sky = mix(sky, vec3(0.12, 0.14, 0.17), 1.0 - smoothstep(-0.25, 0.05, re));
          float pv = th(cid + seed * 7.3);
          vec3 tint = style > 1.5 ? vec3(0.32, 0.38, 0.44) : style > 0.5 ? vec3(0.34, 0.45, 0.55) : vec3(0.22, 0.36, 0.5);
          vec3 glassD = mix(tint * 0.35, sky, 0.55) * (0.88 + 0.24 * pv) + sunC * pow(max(dot(Rf, uSunW), 0.0), 60.0) * 1.2;
          if (style > 7.5) glassD = mix(glassD, vec3(0.5, 0.56, 0.64) * (0.75 + 0.35 * lamb), 0.65); // vidro claro, azul-acinzentado
          vec3 frameD = (style > 5.5 ? vec3(0.78, 0.8, 0.82) : style > 1.5 ? vec3(0.42, 0.43, 0.45) : style > 0.5 ? vec3(0.55, 0.57, 0.6) : vec3(0.3, 0.34, 0.4)) * (0.42 + 0.6 * lamb);
          vec3 dayC = mix(frameD, glassD, glassM);
          vec3 plaster = vec3(0.2, 0.2, 0.2) * (0.45 + 0.75 * lamb);
          if (style > 2.5 && style < 5.5) { // reboco: janelas pequenas e escuras (casas de máquinas)
            float wn = step(0.35, f.x) * step(f.x, 0.65) * step(0.3, f.y) * step(f.y, 0.75) * step(1.0, cid.y);
            dayC = mix(plaster, vec3(0.06, 0.07, 0.08), wn * (1.0 - aa) * 0.85);
          }
          dayC = mix(dayC, vec3(0.38, 0.38, 0.37) * (0.55 + 0.5 * lamb), roof);
          // ---- noite: poucas janelas acesas, em faixas de andar (sem "confete"), e o vidro reflete de leve o céu (fresnel)
          float h1 = th(cid * vec2(1.0, 1.0) + seed * 13.1), fl = th(vec2(cid.y, seed)), blk = th(vec2(floor(cid.x / 5.0) + seed * 5.0, cid.y));
          float lit = max(step(0.985, h1), step(0.92, fl) * step(0.55, blk) * step(0.35, h1)) * step(0.5, cid.y);
          vec3 wc = mix(vec3(1.0, 0.74, 0.46), vec3(0.78, 0.86, 1.0), step(0.6, th(vec2(cid.y, seed * 3.7) + floor(cid.x / 5.0))));
          float li = 0.07 + 0.12 * th(cid * 3.1 + seed);
          vec3 skyN = vec3(0.03, 0.04, 0.062) * (0.35 + 0.65 * smoothstep(-0.1, 0.7, re));
          float fr = 0.25 + 0.75 * pow(1.0 - max(dot(N, Vd), 0.0), 3.0);
          vec3 glassN = vec3(0.004, 0.006, 0.009) + skyN * fr + wc * li * lit;
          vec3 avgN = vec3(0.004, 0.006, 0.009) + skyN * fr + vec3(0.85, 0.75, 0.6) * 0.2 * 0.1;
          glassN = mix(glassN, avgN, aa);
          vec3 nightC = mix(vec3(0.007, 0.008, 0.01) + skyN * 0.35 * fr, glassN, glassM);
          if (style > 2.5 && style < 5.5) nightC = vec3(0.006, 0.006, 0.007) + vec3(1.0, 0.7, 0.4) * 0.2 * step(0.35, f.x) * step(f.x, 0.65) * step(0.3, f.y) * step(f.y, 0.75) * step(0.92, h1) * (1.0 - aa);
          nightC = mix(nightC, vec3(0.005), roof);
          diffuseColor.rgb = mix(nightC, dayC, uDay);
        }`);
  };
  m.customProgramCacheKey = () => 'fachada-predios';
  return m;
}

// prédios do fundo onde a maquete os mostra: [x, w, largura, fundo, altura, estilo] (x da planta, w a partir da parede,
// altura acima do patamar). Profundidade medida com ±15–20%.
const TORRES = [
  [-84, -130, 26, 24, 86, 0], [-62, -108, 20, 18, 79, 0], [-46, -116, 10, 14, 72, 0],      // vidro, atrás e à esquerda da cúpula
  [101.5, -107, 46, 24, 138, 8], [149, -107, 40, 24, 142, 8], [211, -132, 19, 22, 109, 6], // à direita: torres de vidro claro com aletas brancas
  [-60, -52, 24, 18, 32, 0], [-30, -55, 16, 16, 30, 0], [-6, -66, 22, 14, 30, 2], [35.5, -56, 13, 12, 37, 0], // médios atrás da cúpula (os da esquerda de vidro azul, como na maquete)
  [5, -38, 34, 20, 21, 7],                                                                   // prédio baixo branco com faixas de vidro, atrás da árvore
];
// fora do quadro da maquete (lados e atrás da câmera: aparecem pelo teto aberto e no voo), em relação ao centro da fachada
const TORRES_FORA = [
  [-165, -95, 32, 26, 66, 0], [175, -55, 30, 34, 46, 2], [-205, -40, 32, 30, 52, 1], [8, -215, 42, 34, 165, 0], [-120, -165, 34, 34, 112, 2],
  [-30, -260, 40, 36, 140, 2], [120, -250, 38, 32, 150, 0], [-200, -230, 40, 40, 120, 1], [200, -190, 36, 36, 100, 2], [60, -300, 44, 36, 130, 1],
  [-150, -32, 34, 30, 78, 0], [160, -30, 32, 34, 92, 1], [-60, 95, 34, 30, 62, 2], [40, 110, 38, 32, 88, 0], [130, 140, 34, 34, 120, 1],
  [-150, 150, 36, 34, 104, 0], [-10, 210, 40, 36, 138, 2], [230, 90, 34, 30, 70, 0], [-250, 100, 34, 34, 96, 1],
];

// ------------------------------------------------------------------ montagem
export function buildFachada(venue, U) {
  const F = frameFachada(venue);
  F.sun = F.dir(SUN_LOCAL.x, SUN_LOCAL.y, SUN_LOCAL.z); F.sunL = SUN_LOCAL.clone();
  F.rua = { value: 1 }; // volumes da rua (grupo 2): 1 com a câmera na rua, 0 fora dela (apply)
  F.top = { value: 0 }; // topo da marquise e laje (grupo 3): 0 visível … 1 dissolvido (voo por cima da fachada; apply)
  const X = F.ux, T = FACHADA.TOPO, YB = T - FACHADA.FAIXA, CY = FACHADA.CALCADA_Y, RY = FACHADA.RUA_Y, PD = FACHADA.PATAMAR, ABA = FACHADA.ABA;
  const uL = F.u0; // ponta esquerda: a da maquete nunca aparece no vídeo; a fachada vai até a ponta do prédio
  const uK0 = X(LAYOUT.canto[0]), uK1 = X(LAYOUT.canto[1]), uA0 = X(LAYOUT.anexo[0]), uA1 = X(LAYOUT.anexo[1]);
  const uP = X(LAYOUT.portico), uR0 = X(LAYOUT.escadas[0][0]), uC1 = X(LAYOUT.canteiros[2][1]);
  const rnd = rng(17);
  const G = new Geo(true);       // corpo (local)
  const L = new Geo(true);       // LEDs (local): aExtra = (brilho de dia, branco do reflexo)
  const kind = (kd, glow = 0, grp = 0) => { G.ex = [kd + 10 * grp, glow]; };
  const led = (dayK, white = 0) => { L.ex = [dayK, white]; };
  const RAMPA = 0.10; // caimento da rampa (10%, como o guarda-corpo), descendo para a esquerda desde a escada até a calçada
  const rampY = (u) => Math.max(CY, Math.min(0, RAMPA * (u - uR0)));
  // quadrilátero de piso (olha para cima) entre u0..u1 e w0..w1, com alturas ya (em u0) e yb (em u1)
  const floorQ = (u0, ya, u1, yb, w0, w1, col) => G.quad([u0, ya, w0], [u0, ya, w1], [u1, yb, w1], [u1, yb, w0], col);

  // ---------------- portas: vão na parede, folhas pretas lustrosas (2 por porta), puxadores brancos em "⊔" junto ao meio
  const DH = FACHADA.PORTA, DR = 0.06;
  const holes = LAYOUT.portas.map(([a, b]) => ({ u0: X(a), u1: X(b), y0: 0, y1: DH }));
  for (const h of holes) {
    const c = (h.u0 + h.u1) / 2, hw = (h.u1 - h.u0) / 2;
    kind(K.matte);
    G.wall([h.u0, 0], [h.u0, -DR], 0, DH, true, C.wall); G.wall([h.u1, -DR], [h.u1, 0], 0, DH, true, C.wall);
    G.flat([[h.u0, -DR], [h.u1, -DR], [h.u1, 0], [h.u0, 0]], DH, false, C.wall);
    kind(K.stone); floorQ(h.u0, 0, h.u1, 0, -DR, 0, C.stone); // soleira (sem ela, um fio claro de fora aparecia por baixo)
    kind(K.glass);
    G.wall([h.u0, -DR], [c - 0.006, -DR], 0, DH, true, C.door); G.wall([c + 0.006, -DR], [h.u1, -DR], 0, DH, true, C.door);
    kind(K.matte); G.wall([c - 0.006, -DR], [c + 0.006, -DR], 0, DH, true, C.seam);
    // puxadores: inox claro (de dia pintura sem sombra, como o branco marcado da maquete; de noite só um brilho fraco)
    led(1.0, 0);
    for (const sd of [-1, 1]) {
      const a = c + sd * 0.05, b = c + sd * hw * 0.76, ua = Math.min(a, b), ub = Math.max(a, b), wq = -DR + 0.05;
      boxR(L, ua, ub, 1.105, 1.155, wq - 0.02, wq + 0.02, mul([0.96, 0.96, 1.0], 0.05));
      for (const e of [ua, ub]) boxR(L, e - 0.022, e + 0.022, 1.105, 1.40, wq - 0.02, wq + 0.02, mul([0.96, 0.96, 1.0], 0.05));
    }
  }

  // ---------------- parede grafite (até o forro), faixa preta do forro, forro e topo da marquise
  kind(K.matte);
  wallHoles(G, uL, uP, 0, CY - 0.02, FACHADA.FORRO, holes, C.wall);
  wallHoles(G, uP, uA0, 0, CY - 0.02, FACHADA.FORRO, holes, C.portico); // à direita do totem: sombra funda do pórtico
  G.wall([uL, 0], [uA0, 0], FACHADA.FORRO, YB, true, C.band);
  G.wall([uL, -0.35], [uA0, -0.35], CY - 0.02, YB, true, C.band); // fundo escuro atrás da parede: nenhum ponto claro pelas emendas
  const mL = uL - 0.3; // a marquise passa um pouco da ponta da parede e dobra para trás
  G.flat([[mL, -0.6], [uK1, -0.6], [uK1, ABA], [mL, ABA]], YB, false, C.soffit);   // forro (olha para baixo)
  G.wall([uL, -3], [uL, 0], CY - 0.02, YB, true, C.wall);                           // retorno da ponta esquerda
  // topo da marquise e laje entre a parede e o salão, na altura do topo (grupo 3): só aparecem de cima. No voo que atravessa
  // a fachada eles se dissolvem enquanto a câmera passa por cima (uTop, index.js): nada de cunha escura enchendo a tela
  kind(K.matte, 0, 3);
  G.flat([[mL, -0.6], [uK1, -0.6], [uK1, ABA], [mL, ABA]], T, true, C.slab);
  for (const [ua, ub, w] of F.front) { const a = Math.max(ua, mL), b = Math.min(ub, uK1); if (b > a + 0.01 && w < -0.6) G.flat([[a, w - 0.05], [b, w - 0.05], [b, -0.6], [a, -0.6]], T, true, C.slab); }
  kind(K.matte);
  // faixa vermelha na frente da marquise (LED de noite, pintura laqueada de dia) e na dobra da ponta. De cima para baixo,
  // como o "tubo" lustroso da maquete: fio de reflexo claro, vermelho mais fundo, vermelho-laranja vivo, faixa clara
  // embaixo e a aresta escura. Cada faixa: [espessura (m), brilho de dia, branco do reflexo, tom (linear, normalizado)]
  const BANDS = [[0.05, 1.05, 0, [1.0, 0.2, 0.1]], [0.075, 0.82, 0, [1.0, 0.085, 0.012]], [0.10, 1.38, 0, [1.0, 0.075, 0.012]],
    [0.075, 1.8, 0, [1.0, 0.15, 0.085]], [0.05, 0.72, 0, [1.0, 0.12, 0.03]]];
  // fundo escuro logo atrás da faixa (e 3 cm abaixo dela): pela emenda entre a faixa e o forro não vaza nada claro de trás
  // (a cúpula branca aparecia como um pontilhado sob a faixa)
  G.wall([mL, ABA - 0.012], [uK1, ABA - 0.012], YB - 0.03, T, true, C.band);
  { let y1 = T; for (const [th, dk, wh, tone] of BANDS) { const y0 = y1 - th; led(dk, wh);
    L.wall([mL, ABA + 0.004], [uK1, ABA + 0.004], y0, y1, true, mul(tone, 1.6));
    L.wall([mL - 0.004, -0.6], [mL - 0.004, ABA + 0.004], y0, y1, true, mul(tone, 1.6)); y1 = y0; } }
  // poste laranja da quina (0,20 de frente × 0,35 de fundo), em continuação da faixa até o patamar: a face lateral (a que
  // se vê da rua, do lado da escada) laranja viva, a frente estreita mais escura
  const QD = FACHADA.QUINA, QO = [1.0, 0.105, 0.0];
  led(1.5, 0); L.wall([uK0 - 0.004, ABA - QD], [uK0 - 0.004, ABA + 0.004], 0, YB, true, mul(QO, 2.0));
  led(0.5, 0); L.wall([uK0, ABA + 0.004], [uK1, ABA + 0.004], 0, YB, true, mul([1.0, 0.285, 0.105], 1.6));
  L.wall([uK1 + 0.004, ABA + 0.004], [uK1 + 0.004, ABA - QD], 0, YB, true, mul([1.0, 0.285, 0.105], 1.6));
  led(0.62, 0); L.flat([[uK0, ABA - QD], [uK1, ABA - QD], [uK1, ABA], [uK0, ABA]], YB - 0.004, false, mul(RED, 1.6));

  // ---------------- totem do logo: solto da parede (vão de 1,7 m), 0,33 m de espessura; VILA JK em baixo-relevo
  { const t0 = X(LAYOUT.totem[0]), t1 = X(LAYOUT.totem[1]), tw1 = FACHADA.TOTEM.W, tw0 = tw1 - FACHADA.TOTEM.ESP, ty = FACHADA.TOTEM.Y;
    const [l0, l1] = [X(LAYOUT.logo[0]), X(LAYOUT.logo[1])], lh = (l1 - l0) / 4, ly0 = LAYOUT.logo[2] - lh / 2, ly1 = LAYOUT.logo[2] + lh / 2;
    kind(K.matte);
    G.wall([t0, tw0], [t0, tw1], 0, ty, true, C.band); G.wall([t1, tw1], [t1, tw0], 0, ty, true, C.totem); // lateral esquerda na sombra funda, como na maquete G.wall([t1, tw0], [t0, tw0], 0, ty, true, C.totem);
    G.flat([[t0, tw0], [t1, tw0], [t1, tw1], [t0, tw1]], ty, true, C.totem);
    G.wall([t0, tw1], [l0, tw1], 0, ty, true, C.totem); G.wall([l1, tw1], [t1, tw1], 0, ty, true, C.totem);
    G.wall([l0, tw1], [l1, tw1], ly1, ty, true, C.totem); G.wall([l0, tw1], [l1, tw1], 0, ly0, true, C.totem);
    kind(K.logo); G.wall([l0, tw1], [l1, tw1], ly0, ly1, true, C.totem, 0, 1, 0, 1); kind(K.matte); }

  // ---------------- patamar (1,12 m acima da calçada), rampa à esquerda e muro da frente
  kind(K.stone);
  { const b0 = X(LAYOUT.escadas[1][0]), b1 = X(LAYOUT.escadas[1][1]); // no alto da escada B o piso é vermelho-escuro (maquete)
    floorQ(uR0, 0, b0, 0, 0, PD, C.stone); floorQ(b1, 0, uA0, 0, 0, PD, C.stone);
    floorQ(b0, 0, b1, 0, 0, 0.6, C.stone); floorQ(b0, 0, b1, 0, 0.6, PD, C.landB); }
  floorQ(uA0, 0, uC1, 0, FACHADA.ANEXO.W, PD, C.stone);
  for (let u = uL; u < uR0 - 1e-3; u += 2) { const ub = Math.min(uR0, u + 2); floorQ(u, rampY(u), ub, rampY(ub), 0, PD, C.stone); }
  kind(K.matte);
  G.wall([uR0, PD], [uC1, PD], CY - 0.02, 0, true, C.riser);
  G.wall([uC1, PD], [uC1, 0], CY - 0.02, 0, true, C.riser); // ponta do patamar, na frente do anexo
  for (let u = uL; u < uR0 - 1e-3; u += 2) { const ub = Math.min(uR0, u + 2); G.quad([u, CY, PD], [ub, CY, PD], [ub, rampY(ub), PD], [u, rampY(u), PD], C.planter); }

  // ---------------- escadas: 5 espelhos de 0,224 e 4 pisos de 0,42; 5 bocéis laranja (o de cima é a borda do patamar)
  const NR = 5, rise = -CY / NR, nos = (i) => PD + i * FACHADA.PISO;
  for (const [a, b, rails, cor] of LAYOUT.escadas) {
    const sa = X(a), sb = X(b);
    for (let i = 1; i <= 4; i++) {
      const y = -i * rise, wa = nos(i - 1), wb = nos(i), yb = i === 4 ? CY - 0.02 : -(i + 1) * rise;
      const ct = cor ? C.treadB : C.tread, cr = cor ? C.riserB : C.riser;
      kind(K.stone); G.flat([[sa, wa], [sb, wa], [sb, wb], [sa, wb]], y, true, ct);
      kind(K.matte); G.wall([sa, wb], [sb, wb], yb, y, true, cr);
      G.wall([sa, wa], [sa, wb], CY - 0.02, y, true, cr); G.wall([sb, wb], [sb, wa], CY - 0.02, y, true, cr);
    }
    for (let i = 0; i <= 4; i++) {
      const y = -i * rise, w = nos(i);
      kind(K.orange, i === 0 ? 0.35 : 0.6); boxR(G, sa + 0.01, sb - 0.01, y - 0.05, y + 0.008, w - 0.045, w + 0.01, cor ? C.noseB : C.nose);
      led(0.05, 0); L.wall([sa + 0.1, w + 0.008], [sb - 0.1, w + 0.008], y - 0.085, y - 0.04, true, mul(WARM, 1.15));
    }
    // corrimãos: laço fechado (tubo de cima e do meio unidos nas pontas) com um poste em cada ponta (railSegs)
    const col = cor ? C.redrail : C.orange;
    kind(K.orange, 0.15);
    for (const r of rails) for (const [p, q] of railSegs(F, r).segs) cone(G, p, q, 0.03, 0.03, 6, col);
  }

  // ---------------- rampa: guarda-corpo duplo (frente laranja com postes a ~1,43 m, fundo vermelho sem postes), subindo
  // ~10% até a escada (LAYOUT.guarda), terminando num laço junto à escada
  { const uE = X(-19.6), postes = LAYOUT.rampa.map(X);
    for (let u = postes[0] - 1.43; u > uL + 0.2; u -= 1.43) postes.unshift(u);
    for (const [w, yt, ym, st, sm, hasPosts] of LAYOUT.guarda) {
      const col = hasPosts ? C.rampO : C.rampR;
      kind(K.orange, 0.05);
      const yT = (u) => yt + st * (u - uE), yM = (u) => ym + sm * (u - uE);
      tube(G, [[uL + 0.2, yT(uL + 0.2), w], [uE, yT(uE), w]], 0.03, 6, col);
      tube(G, [[uL + 0.2, yM(uL + 0.2), w], [uE - 0.05, yM(uE), w]], 0.03, 6, col);
      tube(G, [[uE, yT(uE), w], [uE + 0.07, yT(uE) - 0.08, w], [uE + 0.07, yM(uE) + 0.08, w], [uE - 0.05, yM(uE), w]], 0.03, 6, col);
      if (hasPosts) for (const u of postes) cone(G, [u, rampY(u), w], [u, yT(u), w], 0.03, 0.03, 6, col);
    } }

  // ---------------- canteiros baixos na frente do patamar: muro cinza, folhagem oliva miúda (grama no da direita)
  const leaves = leafGeo(), CW = FACHADA.CANTEIRO.W, CR = FACHADA.CANTEIRO.Y, SOIL = CR - 0.1, GUT = 0.04, GW = 0.45;
  const [tu, tw] = [X(LAYOUT.arvore[0]), LAYOUT.arvore[1]];
  for (const [a, b, grass] of LAYOUT.canteiros) {
    const pa = a === null ? uL : X(a), pb = X(b);
    kind(K.matte);
    G.wall([pa, CW], [pb, CW], CY - GUT - 0.02, CR, true, C.planter); // o pé desce na sarjeta (rodapé escuro da maquete)
    G.wall([pa, PD], [pa, CW], CY - GUT - 0.02, CR, true, C.planter); G.wall([pb, CW], [pb, PD], CY - GUT - 0.02, CR, true, C.planter);
    if (a === null) G.wall([pb, PD], [pa, PD], CY, CR, true, C.planter); // costas, viradas para a rampa
    G.flat([[pa, CW - 0.1], [pb, CW - 0.1], [pb, CW], [pa, CW]], CR, true, C.planter);
    // maciço de folhagem quase rente à borda do muro (só esconde a terra; sem face na frente) e touceiras: no canteiro do meio
    // uma forração baixa e rala (~0,25 m acima da borda: o pé do totem e da árvore aparecem); no da rampa folhas largas mais
    // claras (~0,5 m); no da direita, grama em monte (~0,5 m). Alturas medidas na maquete (hedge.py, 7 quadros)
    const mid = a !== null && !grass;
    kind(K.soil); { const ht = CR + 0.03, w0 = PD + 0.04, w1 = CW - 0.1, col = grass ? C.grass : C.hedge;
      G.flat([[pa + 0.04, w0], [pb - 0.04, w0], [pb - 0.04, w1], [pa + 0.04, w1]], ht, true, col); }
    const step = grass ? 0.42 : mid ? 0.3 : 0.34, rows = grass ? 4 : 3;
    for (let u = pa + 0.16; u < pb - 0.1; u += step) for (let r = 0; r < rows; r++) {
      const w = PD + 0.25 + r * (grass ? 0.235 : 0.32) + (rnd() - 0.5) * 0.08, uu = u + (r % 2) * step * 0.45 + (rnd() - 0.5) * 0.1;
      if (uu > pb - 0.1 || (Math.abs(uu - tu) < 0.5 && Math.abs(w - tw) < 0.5)) continue;
      if (mid && rnd() < 0.3) continue; // rala
      const h = grass ? 0.62 + rnd() * 0.14 : mid ? 0.3 + rnd() * 0.13 : 0.68 + rnd() * 0.25;
      const wd = grass ? 0.5 : mid ? 0.42 : 0.62;
      leaves.tuft(new V3(uu, SOIL - 0.04, w), Math.min(wd, 2 * (CW - 0.04 - w)), h, rnd, grass ? 0 : mid ? 1 : 2);
    }
    // canteiro do meio: uma fileira na beira, que debruça um pouco sobre o muro e esconde a aresta de cima (maquete, k185)
    if (mid) for (let u = pa + 0.2; u < pb - 0.15; u += 0.28) {
      const uu = u + (rnd() - 0.5) * 0.08; if (Math.abs(uu - tu) < 0.5) continue;
      leaves.tuft(new V3(uu, SOIL - 0.06, CW - 0.08 + (rnd() - 0.5) * 0.05), 0.4, 0.27 + rnd() * 0.1, rnd, 1);
    }
  }

  // ---------------- calçada lisa até a linha branca, degrau de 5 cm, rua clara, calçada do outro lado
  const XA = uL - 220, XB = F.u1 + 220, WL = FACHADA.LINHA - 0.07, W2 = WL + FACHADA.RUA, AW = FACHADA.ANEXO.W;
  kind(K.paving);
  // sarjeta rasa ao pé dos canteiros (de uL até o fim do canteiro da direita, menos sob as escadas): o pé do muro fica
  // GUT abaixo da calçada, como a linha do pé na maquete
  const WG = CW + GW, stairs = LAYOUT.escadas.map(([a, b]) => [X(a), X(b)]);
  G.flat([[XA, WG], [XB, WG], [XB, WL], [XA, WL]], CY, true, C.paving);
  G.flat([[XA, PD], [uL, PD], [uL, WG], [XA, WG]], CY, true, C.paving);
  G.flat([[uC1, PD], [XB, PD], [XB, WG], [uC1, WG]], CY, true, C.paving);
  { let u = uL; const segs = [];
    for (const [a, b] of stairs) { segs.push([u, a, 1]); segs.push([a, b, 0]); u = b; }
    segs.push([u, uC1, 1]);
    for (const [a, b, g] of segs) { if (b <= a + 1e-3) continue;
      if (g) G.quad([a, CY - GUT, CW], [a, CY, WG], [b, CY, WG], [b, CY - GUT, CW], C.paving);
      else G.flat([[a, PD], [b, PD], [b, WG], [a, WG]], CY, true, C.paving); } }
  G.flat([[XA, -30], [uL, -30], [uL, PD], [XA, PD]], CY, true, C.paving);
  G.flat([[uC1, AW], [XB, AW], [XB, PD], [uC1, PD]], CY, true, C.paving);
  G.flat([[uA1, -30], [XB, -30], [XB, AW], [uA1, AW]], CY, true, C.paving);
  G.flat([[XA, W2], [XB, W2], [XB, W2 + 9], [XA, W2 + 9]], CY, true, C.paving);
  kind(K.matte); G.wall([XA, WL], [XB, WL], RY, CY, true, C.curb); G.wall([XB, W2], [XA, W2], RY, CY, true, C.curb);
  kind(K.asphalt); G.flat([[XA, WL], [XB, WL], [XB, W2], [XA, W2]], RY, true, C.asphalt);
  kind(K.white); G.flat([[XA, WL], [XB, WL], [XB, WL + 0.14], [XA, WL + 0.14]], RY + 0.004, true, C.line);

  // ---------------- anexo cinza à direita e telhado escuro (grupo 2: só existem para a rua)
  // A face cinza do anexo (rente à parede) sobe em empena por baixo do telhado (ANEXO.EMPENA). O telhado escuro começa no
  // pórtico como uma faixa baixa logo acima da faixa vermelha, sobe em duas águas até a cumeeira e termina em OITAO.FIM;
  // à direita dali fica só a face cinza. Frente do telhado em OITAO.W, beiral inclinado por baixo dele.
  { const A = FACHADA.ANEXO, O = FACHADA.OITAO, af = A.FUNDO, ow = O.W, ob = O.FUNDO, uR = X(O.U), uF = X(O.FIM), uB = X(O.FAIXA[0]);
    const EP = A.EMPENA.map(([x, y]) => [X(x), y]);
    const ye = (u) => { if (u <= EP[0][0]) return EP[0][1]; for (let i = 1; i < EP.length; i++) if (u <= EP[i][0]) { const [a, ya] = EP[i - 1], [b, yb] = EP[i]; return ya + (yb - ya) * (u - a) / (b - a); } return EP[EP.length - 1][1]; };
    const band = (u) => O.FAIXA[1] + O.FAIXA[2] * (u - uB);
    const topY = (u) => (u <= uR ? Math.max(band(u), O.Y - O.ESQ * (uR - u)) : O.Y - O.DIR * (u - uR));
    const botY = (u) => (u < uA0 ? T : Math.max(T, ye(u)));
    const uS = (O.Y - O.ESQ * uR - O.FAIXA[1] + O.FAIXA[2] * uB) / (O.FAIXA[2] - O.ESQ); // onde a faixa baixa encontra a água esquerda
    const brk = (a, b, extra) => { const us = new Set([a, b, ...extra.filter((u) => u > a && u < b)]); for (let u = Math.ceil(a); u < b; u += 1) us.add(u); return [...us].sort((p, q) => p - q); };
    kind(K.matte, 0, 2);
    // face cinza do anexo, do pé até a empena, e a ponta direita
    const ua = brk(uA0, uA1, EP.map((q) => q[0]));
    for (let i = 0; i + 1 < ua.length; i++) { const a = ua[i], b = ua[i + 1]; G.quad([a, CY - 0.02, AW], [b, CY - 0.02, AW], [b, ye(b), AW], [a, ye(a), AW], C.annex); }
    G.wall([uA1, AW], [uA1, af], CY - 0.02, ye(uA1), true, C.annex);
    G.flat([[uF, af], [uA1, af], [uA1, AW], [uF, AW]], ye(uF), true, C.annex); // topo do anexo à direita do telhado (visto de cima)
    // telhado: frente (w = ow) entre o pé (topo da marquise ou beiral) e o contorno de cima; o mesmo polígono atrás (fundo)
    const ur = brk(uB, uF, [uS, uA0, uR, ...EP.map((q) => q[0])]);
    for (let i = 0; i + 1 < ur.length; i++) {
      const a = ur[i], b = ur[i + 1], m = (a + b) / 2, ba = m < uA0 ? T : botY(a), bb = m < uA0 ? T : botY(b);
      G.quad([a, ba, ow], [b, bb, ow], [b, topY(b), ow], [a, topY(a), ow], C.roof);
      G.quad([b, ba === T ? T : CY, ob], [a, ba === T ? T : CY, ob], [a, topY(a), ob], [b, topY(b), ob], C.roof);
      // água (de cima): da frente ao fundo
      floorQ(a, topY(a), b, topY(b), ob, ow, C.roof);
      // beiral inclinado por baixo, entre a face do anexo e a frente do telhado
      if (m > uA0) G.quad([a, ye(a), AW], [b, ye(b), AW], [b, ye(b), ow], [a, ye(a), ow], C.roof);
    }
    G.wall([uB, ob], [uB, ow], T, topY(uB), true, C.roof);                 // ponta esquerda da faixa escura
    G.wall([uF, ow], [uF, ob], ye(uF), topY(uF), true, C.roof);             // ponta direita do telhado (empena curta)
    G.wall([uA0, ow], [uA0, AW], T, ye(uA0), true, C.roof);                // lado do beiral junto à marquise
  }

  // ---------------- árvore (no canteiro do meio, na frente do totem)
  const base = new V3(tu, SOIL - 0.02, tw);
  buildTree({ _v: (x, y, z, nx, ny, nz, u, w, col) => { kind(K.bark, 0, 1); G._v(x, y, z, nx, ny, nz, 0, 0, col); } }, leaves, base,
    LAYOUT.tufos.map(([u, y, w, r, n]) => [X(u), y, w, r, n]), rng(5), C.bark, C.barkD);
  // copinha de uma árvore por trás do anexo (aparece por cima do telhado nos quadros da maquete; longe da abertura do teto)
  { const cu = X(15), cw = -8, cy = 9.6, r5 = rng(23), C0 = new V3(cu, cy, cw);
    kind(K.bark, 0, 1); cone(G, [cu, FACHADA.CHAO_Y, cw], [cu, cy - 0.6, cw], 0.2, 0.12, 6, C.barkD); kind(K.matte);
    for (let i = 0; i < 44; i++) leaves.card(new V3(cu + (r5() - 0.5) * 3.6, cy - 0.3 + (r5() - 0.5) * 1.6, cw + (r5() - 0.5) * 3.6), 1.0 + r5() * 0.5, C0, r5, 1); }
  // luz quente no pé: dois projetores (pontos acesos) apontados para cima
  led(0.04, 0); for (const du of [-0.5, 0.55]) L.flat([[tu + du - 0.07, tw + 0.4], [tu + du + 0.07, tw + 0.4], [tu + du + 0.07, tw + 0.54], [tu + du - 0.07, tw + 0.54]], SOIL + 0.012, true, mul(WARM, 3.0));
  const SB = LAYOUT.sombra, xl = (c) => new V3(X(c[0]), c[1], c[2]);
  const treeW = { base: base.clone().applyMatrix4(F.matrix), sh: { c1: xl(SB.totem[0]), r1: new V3(...SB.totem[1]), c2: xl(SB.muro[0]), r2: new V3(...SB.muro[1]),
    g: new THREE.Vector4(X(SB.chao[0]), SB.chao[1], SB.chao[2], SB.chao[3]), tt: new THREE.Vector2(X(LAYOUT.totem[0]) - 0.1, X(LAYOUT.totem[1]) + 0.1),
    cm: new THREE.Vector2(X(LAYOUT.canteiros[1][0]), X(LAYOUT.canteiros[1][1])) } };

  // ---------------- prédios ao fundo
  const TG = towerGeo(), CH = FACHADA.CHAO_Y, r2 = rng(91);
  // planta do salão no referencial local (com 2 m de folga): prédio da maquete que cairia sobre ela (a maquete é mais rasa que
  // o salão) só existe para a rua (estilo + 10: afunda com uRua, como o anexo); de dentro e nos voos ele não aparece
  const vw = venue.outline.map(([x, z]) => x * F.O[0] + z * F.O[1] - F.w0), VB = [F.u0 - 2, F.u1 + 2, Math.min(...vw) - 2];
  const tower = (cx, cz, wd, dp, h, st, ry, seed) => {
    const fh = st === 1 ? 3.9 : 3.6, ww = st === 2 ? 1.5 : st === 6 ? 2.4 : st === 7 ? 3.2 : st === 8 ? 7.0 : 1.8;
    const r = Math.hypot(wd, dp) / 2, onVenue = cx + r > VB[0] && cx - r < VB[1] && cz + r > VB[2];
    TG.box(cx, cz, wd, dp, CH, h, ry, [seed, st + (onVenue ? 10 : 0), fh, ww]);
    if (h > 105) for (const sx of [-0.42, 0.42]) { led(0.3, 0); L.box(cx + sx * wd * Math.cos(ry), h + 0.4, cz + sx * wd * Math.sin(ry), 0.6, 0.6, 0.6, mul(RED, 5)); }
    TG.box(cx, cz, wd * 0.35, dp * 0.3, h, h + 2.6, ry, [seed, 3 + (onVenue ? 10 : 0), 3.0, 9.0]); // casa de máquinas
  };
  for (const [x, w, wd, dp, h, st] of TORRES) tower(X(x), w, wd, dp, h, st, 0, r2());
  const uc = (F.u0 + F.u1) / 2;
  for (const [du, w, wd, dp, h, st] of TORRES_FORA) tower(uc + du + (r2() - 0.5) * 6, w + (r2() - 0.5) * 6, wd, dp, h, st, (r2() - 0.5) * 0.18, r2());

  // ---------------- malhas
  const tex = { logo: makeLogoTex(), leaf: makeLeafTex() };
  const G0 = { // caixas que fazem sombra (local) e trechos das portas, para o shader do corpo
    mq0: new V3(mL - 0.3, YB, -0.7), mq1: new V3(uK1, T, ABA),
    tt0: new V3(X(LAYOUT.totem[0]), 0, FACHADA.TOTEM.W - FACHADA.TOTEM.ESP), tt1: new V3(X(LAYOUT.totem[1]), FACHADA.TOTEM.Y, FACHADA.TOTEM.W),
    ax0: new V3(uA0, CY, FACHADA.ANEXO.FUNDO), ax1: new V3(uA1, FACHADA.ANEXO.EMPENA[0][1], AW),
    // beiral do telhado sobre o anexo (frente em OITAO.W): o alto da face do anexo junto à quina fica na sombra dele e só
    // um triângulo embaixo, à direita, pega sol (como na maquete)
    rf0: new V3(uA0 - 0.3, FACHADA.ANEXO.EMPENA[0][1] + 0.02, FACHADA.OITAO.FUNDO), rf1: new V3(uA1, FACHADA.OITAO.Y, FACHADA.OITAO.W),
    doorA: new THREE.Vector4(X(LAYOUT.portas[0][0]), X(LAYOUT.portas[2][1]), X(LAYOUT.portas[3][0]), X(LAYOUT.portas[4][1])),
  };
  const mat = { body: bodyMaterial(U, F, tex, treeW, G0), leaf: foliageMaterial(U, F, tex.leaf, treeW), tower: towerMaterial(U, F), led: ledMaterial(U) };
  const mk = (geo, material, order = 0) => { const m = new THREE.Mesh(geo, material); m.frustumCulled = false; m.matrixAutoUpdate = false; m.renderOrder = order; return m; };
  const gBody = G.build(); gBody.applyMatrix4(F.matrix);
  const gLed = L.build(); gLed.applyMatrix4(F.matrix);
  const body = mk(gBody, mat.body), leafM = mk(leaves.build(F.matrix), mat.leaf), towersM = mk(TG.build(F.matrix), mat.tower), ledM = mk(gLed, mat.led);
  const group = new THREE.Group(); group.add(body, leafM, towersM, ledM);

  return {
    group, F, tree: treeW,
    // a cada vista: dentro do salão (teto fechado) nada daqui aparece; na ida para a vista de cima cada malha some quando já
    // não mostra nada (LEDs apagados e prédios afundados em 0,6; copa recolhida e corpo esmaecido no fundo no fim): no mapa,
    // nenhuma draw call. rua (0..1): quanto a câmera está na rua — os volumes altos (anexo, oitão) só existem para ela.
    apply({ inside = false, roofOpen = 0, cut = 0, rua = 1, top = 0 } = {}) {
      const through = !inside || roofOpen > 0.01, map = cut > 0.99;
      body.visible = !inside && !map; ledM.visible = !inside && cut < 0.6;
      leafM.visible = through && !map;
      towersM.visible = through && cut < 0.6;
      F.rua.value = rua; F.top.value = top;
    },
    dispose() { for (const t of Object.values(tex)) t.dispose(); for (const m of Object.values(mat)) m.dispose(); },
  };
}
