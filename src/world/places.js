// Os 86 lugares: base luminosa na cor da categoria (pegada real), móveis instanciados, estado (hover/seleção/filtro),
// âncoras de rótulo, ponto de vista do assento e volume de clique.
import * as THREE from 'three';
import { Geo, ccw, inset, pointInPoly, circlePoly, dedupe, centroid, ledColor, clamp, rgb } from './util.js';
import { LEATHER, LEATHER_GREEN } from './materials.js';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const UP = new THREE.Vector3(0, 1, 0);
export const BASE_H = 0.06;
// Vista 360° de um lugar: as mesas soltas (e o que está em cima delas, a base luminosa e o halo no piso) de OUTROS lugares
// a menos de HIDE_NEAR.r metros do olho e dentro do cone até o palco (ângulo que o palco ocupa visto do olho, com folga de
// `pad` e no máximo `half` para cada lado) somem, como o público colado na câmera (publico.js) e a mesa do próprio lugar.
// Mesa de lounge ou da suíte nunca some. Com 4 m, as mesas mais longe (a M88 vista do L34, a 4,15 m) ficam: elas mal
// tapam o palco e sumir com elas deixava um buraco no meio do quadro. Calculado uma vez por lugar (olho e palco são
// fixos) e lido no shader pelo canal alfa da textura de estado: nenhum custo por quadro.
const DEG = Math.PI / 180;
const HIDE_NEAR = { r: 4.0, half: 35 * DEG, pad: 2 * DEG };

// InstancedMesh com atributos por instância: aPlace (índice do lugar) e aLamp (luminária virtual xyz + intensidade).
// `max` é só a reserva inicial: se um mapa pedir mais, a reserva dobra (antes o excedente sumia calado — no Show 3
// faltavam 2 garrafas). A malha só é montada no finish(), já com o total certo.
class Inst {
  constructor(geo, mat, max, { color = false, reflect = false } = {}) {
    this.geo = geo; this.mat = mat; this.reflect = reflect; this.useColor = color; this.n = 0; this.max = 0;
    this.reserve(max);
  }
  reserve(max) {
    const grow = (A, k) => { const B = new Float32Array(max * k); if (A) B.set(A.subarray(0, this.n * k)); return B; };
    this.mtx = grow(this.mtx, 16); this.col = this.useColor ? grow(this.col, 3) : null;
    this.place = grow(this.place, 1); this.lamp = grow(this.lamp, 4); this.max = max;
  }
  add(m, placeIdx, lamp, col) {
    if (this.n >= this.max) this.reserve(Math.max(16, this.max * 2));
    const i = this.n++;
    m.toArray(this.mtx, i * 16); if (this.col) col.toArray(this.col, i * 3);
    this.place[i] = placeIdx; if (lamp) this.lamp.set(lamp, i * 4);
  }
  finish() {
    const n = Math.max(1, this.n), mesh = new THREE.InstancedMesh(this.geo, this.mat, n);
    mesh.instanceMatrix.array.set(this.mtx.subarray(0, n * 16)); mesh.count = this.n;
    if (this.col) mesh.instanceColor = new THREE.InstancedBufferAttribute(this.col.slice(0, n * 3), 3);
    mesh.frustumCulled = false; mesh.matrixAutoUpdate = false;
    if (this.reflect) mesh.layers.enable(1);
    this.geo.setAttribute('aPlace', new THREE.InstancedBufferAttribute(this.place.slice(0, n), 1));
    this.geo.setAttribute('aLamp', new THREE.InstancedBufferAttribute(this.lamp.slice(0, n * 4), 4));
    return mesh;
  }
}
const _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _m = new THREE.Matrix4();
const TRS = (x, y, z, sx, sy, sz, ry = 0) => _m.compose(_p.set(x, y, z), _q.setFromAxisAngle(UP, ry), _s.set(sx, sy, sz));
const yawOf = (dx, dz) => Math.atan2(-dz, dx); // rotação Y que leva o eixo X local à direção (dx,dz)

// Mesa alta dos vídeos da casa: tampo de madeira sobre estrutura de tubo quadrado preto (4 pés, quadro sob o tampo e
// travessa baixa), às vezes com uma lixeira preta cilíndrica embaixo. Todas as mesas vão para UMA malha (1 draw call),
// com o lugar e a luminária por vértice (aPlace/aLamp), lidos pelo mesmo remendo das peças instanciadas.
const TAB_H = 1.08, TOP_T = 0.035, TUBE = 0.028, RAIL_Y = 0.15;
const WOOD = [1, 1, 1], STEEL = rgb(0x1b1b1e), BIN_C = rgb(0x111113);
const BOX = new THREE.BoxGeometry(1, 1, 1);
const BIN = (() => {
  const G = new Geo();
  G.add(new THREE.CylinderGeometry(0.165, 0.15, 0.56, 14, 1, true), new THREE.Matrix4().makeTranslation(0, 0.28, 0));
  G.add(new THREE.CylinderGeometry(0.172, 0.172, 0.03, 14, 1, true), new THREE.Matrix4().makeTranslation(0, 0.56, 0)); // aro
  G.add(new THREE.CircleGeometry(0.16, 14).rotateX(-Math.PI / 2), new THREE.Matrix4().makeTranslation(0, 0.47, 0)); // saco (visto de cima)
  return G.build();
})();
class Tables {
  constructor() { this.G = new Geo(); this.meta = []; this.rnd = 0; this.pos = []; }
  // (x, y, z) = centro no piso (fora da base luminosa: a mesa encostada na parede pode passar da borda da base);
  // tampo a TAB_H acima da base. L = comprimento (eixo local x, girado de ry), W = largura
  add(x, y, z, L, W, ry, idx, lamp, bin = false) {
    const G = this.G, v0 = G.count, q = new THREE.Quaternion().setFromAxisAngle(UP, ry), o = new THREE.Vector3(x, y, z);
    const m = new THREE.Matrix4(), P = new THREE.Vector3(), S = new THREE.Vector3();
    const part = (lx, ly, lz, sx, sy, sz, col, geo = BOX) => { P.set(lx, ly, lz).applyQuaternion(q).add(o); G.add(geo, m.compose(P, q, S.set(sx, sy, sz)), col); };
    const yt = BASE_H + TAB_H;
    part(0, yt - TOP_T / 2, 0, L, TOP_T, W, WOOD);
    // UV do tampo na metade "madeira" da textura: veio ao longo do comprimento, trecho diferente em cada mesa
    const k = (this.rnd = (this.rnd * 0.618 + 0.37) % 1), su = Math.min(1, L / 1.5) * 0.9, sv = Math.min(1, W / 1.5) * 0.4;
    for (let i = v0; i < G.count; i++) { G.uv[i * 2] = k * (0.98 - su) + 0.01 + G.uv[i * 2] * su; G.uv[i * 2 + 1] = 0.03 + ((k * 7.3) % 1) * (0.44 - sv) + G.uv[i * 2 + 1] * sv; }
    const v1 = G.count, hx = L / 2 - 0.035, hz = W / 2 - 0.035, hl = yt - TOP_T;
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) part(a * hx, hl / 2, b * hz, TUBE, hl, TUBE, STEEL); // pés
    for (const y of [hl - 0.018, BASE_H + RAIL_Y]) { // quadro sob o tampo e travessa baixa
      for (const b of [-1, 1]) part(0, y, b * hz, 2 * hx, TUBE * 0.9, TUBE * 0.9, STEEL);
      for (const a of [-1, 1]) part(a * hx, y, 0, TUBE * 0.9, TUBE * 0.9, 2 * hz, STEEL);
    }
    if (bin) part(0, BASE_H, 0, 1, 1, 1, BIN_C, BIN);
    for (let i = v1; i < G.count; i++) { G.uv[i * 2] = 0.5; G.uv[i * 2 + 1] = 0.82; } // estrutura: metade branca da textura
    this.meta.push([v0, G.count, idx, lamp]);
    this.pos.push({ idx, x, y: yt + y, z, r: Math.hypot(L, W) / 2 }); // centro do tampo (para a vista 360°: hideNear)
  }
  build() {
    const g = this.G.build(), n = this.G.count, pl = new Float32Array(n), lp = new Float32Array(n * 4);
    for (const [a, b, idx, lamp] of this.meta) for (let i = a; i < b; i++) { pl[i] = idx; lp.set(lamp, i * 4); }
    g.setAttribute('aPlace', new THREE.BufferAttribute(pl, 1)); g.setAttribute('aLamp', new THREE.BufferAttribute(lp, 4));
    return g;
  }
}

// Sofá dos vídeos da casa: banco reto sem braços, todo canelado, suspenso em pés finos de tubo quadrado preto. Alturas a
// partir do tampo da base luminosa (o piso do lounge fica BASE_H abaixo): assento a 0,49 e encosto a 0,90 do piso.
const GOMO = 0.22, SOFA_D = 0.74, SOFA_T = 0.18; // largura do gomo, fundo do módulo (escala com o D do conjunto), espessura do encosto
const LEG_H = 0.19, LEG_W = 0.03, LEG_STEP = 2.4; // vão livre sob o assento, tubo do pé, trecho máximo sem um par de pés no meio
const SEAT_Y = 0.38, SEAT_CROWN = 0.05; // topo do bloco do assento e saliência dos meios-cilindros
const BACK_Y = 0.84, BACK_CROWN = 0.1, BACK_BULGE = 0.06; // topo do encosto, arredondado do topo do gomo e abaulado da frente

// Módulo canelado: um gomo do encosto + o gomo do assento à frente dele. x = largura (GOMO), y = 0 no tampo da base,
// +z = frente, fundo SOFA_D. Encosto: frente abaulada e topo arredondado (de costas, liso, com o topo recortado);
// assento: meio cilindro deitado no sentido frente-trás, o que deixa a borda da frente ondulada. Só as faces que
// aparecem (o fim do assento fica dentro do encosto). S = segmentos de cada arco: 46 triângulos com S = 5.
// As laterais vão numa peça à parte (tampas), uma por trecho: entre dois gomos vizinhos elas encostavam no plano das
// costas e da frente do assento do vizinho e brigavam com ele no depth (riscos pontilhados em cada junta).
function gomoGeo(S = 5) {
  let P = [], Nr = [];
  const hw = GOMO / 2, zR = -SOFA_D / 2, zF = SOFA_D / 2;
  const zB = zR + SOFA_T - BACK_BULGE, zS = zR + SOFA_T / 2, yB = LEG_H + 0.005; // frente lisa do encosto, fim do assento
  const th = Array.from({ length: S + 1 }, (_, i) => (Math.PI * i) / S), X = th.map((t) => hw * Math.cos(t)), sn = th.map(Math.sin), cs = th.map(Math.cos);
  const nrm = (x, y, z) => { const l = Math.hypot(x, y, z); return [x / l, y / l, z / l]; };
  const tri = (a, b, c, na, nb, nc) => { // vira o triângulo para a face olhar para o lado das normais
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const f = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    if (f[0] * (na[0] + nb[0] + nc[0]) + f[1] * (na[1] + nb[1] + nc[1]) + f[2] * (na[2] + nb[2] + nc[2]) < 0) { [b, c] = [c, b]; [nb, nc] = [nc, nb]; }
    P.push(...a, ...b, ...c); Nr.push(...na, ...nb, ...nc);
  };
  const quad = (a, b, c, d, na, nb = na, nc = nb, nd = na) => { tri(a, b, c, na, nb, nc); tri(a, c, d, na, nc, nd); };
  const fan = (pts, n) => { for (let k = 1; k + 1 < pts.length; k++) tri(pts[0], pts[k], pts[k + 1], n, n, n); };
  const yt = (i) => BACK_Y - BACK_CROWN + BACK_CROWN * sn[i], zf = (i) => zB + BACK_BULGE * sn[i], ys = (i) => SEAT_Y + SEAT_CROWN * sn[i];
  for (let i = 0; i < S; i++) {
    const j = i + 1;
    const nF = (k) => nrm(cs[k] / hw, 0, sn[k] / BACK_BULGE), nT = (k) => nrm(cs[k] / hw, sn[k] / BACK_CROWN, 0), nS = (k) => nrm(cs[k] / hw, sn[k] / SEAT_CROWN, 0);
    quad([X[i], SEAT_Y - 0.04, zf(i)], [X[j], SEAT_Y - 0.04, zf(j)], [X[j], yt(j), zf(j)], [X[i], yt(i), zf(i)], nF(i), nF(j), nF(j), nF(i)); // frente do encosto
    quad([X[i], yt(i), zR], [X[i], yt(i), zf(i)], [X[j], yt(j), zf(j)], [X[j], yt(j), zR], nT(i), nT(i), nT(j), nT(j)); // topo do encosto
    quad([X[i], ys(i), zS], [X[i], ys(i), zF], [X[j], ys(j), zF], [X[j], ys(j), zS], nS(i), nS(i), nS(j), nS(j)); // assento
  }
  fan([[hw, yB, zR], ...X.map((x, i) => [x, yt(i), zR]), [-hw, yB, zR]], [0, 0, -1]); // costas
  fan([[hw, LEG_H, zF], ...X.map((x, i) => [x, ys(i), zF]), [-hw, LEG_H, zF]], [0, 0, 1]); // frente do assento (ondulada)
  quad([hw, yB, zR], [-hw, yB, zR], [-hw, yB, zS], [hw, yB, zS], [0, -1, 0]); // fundo (aparece pelo vão)
  quad([hw, LEG_H, zS], [-hw, LEG_H, zS], [-hw, LEG_H, zF], [hw, LEG_H, zF], [0, -1, 0]);
  const geo = () => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(Nr, 3));
    return mergeVertices(g); // indexada: o gomo cai de 138 para 58 vértices (vai inteiro também para o reflexo do piso)
  };
  const gomo = geo(); P = []; Nr = [];
  // tampas: as duas laterais em ±GOMO/2; esticadas em x pelo comprimento do trecho, caem nas pontas do sofá (8 triângulos)
  for (const [s, i] of [[1, 0], [-1, S]]) {
    quad([s * hw, yB, zR], [s * hw, yB, zB], [s * hw, yt(i), zB], [s * hw, yt(i), zR], [s, 0, 0]);
    quad([s * hw, LEG_H, zS], [s * hw, LEG_H, zF], [s * hw, SEAT_Y, zF], [s * hw, SEAT_Y, zS], [s, 0, 0]);
  }
  return { gomo, tampas: geo() };
}

function geoms() {
  const g = {};
  ({ gomo: g.gomo, tampas: g.tampas } = gomoGeo());
  { // pé do sofá: tubo quadrado preto (unidade, base em y = 0)
    const G = new Geo(); G.add(BOX, new THREE.Matrix4().makeTranslation(0, 0.5, 0), STEEL); g.leg = G.build();
  }
  { // pedestal preto de separador (base redonda + haste + ponteira) e a barra que liga dois pedestais (unidade em x)
    const G = new Geo(), blk = rgb(0x17181b);
    G.add(new THREE.CylinderGeometry(0.15, 0.17, 0.03, 14), new THREE.Matrix4().makeTranslation(0, 0.015, 0), blk);
    G.add(new THREE.CylinderGeometry(0.024, 0.024, 0.93, 8, 1, true), new THREE.Matrix4().makeTranslation(0, 0.49, 0), blk);
    G.add(new THREE.CylinderGeometry(0.036, 0.036, 0.05, 8), new THREE.Matrix4().makeTranslation(0, 0.965, 0), blk);
    g.post = G.build();
    const B = new Geo();
    B.add(new THREE.CylinderGeometry(0.5, 0.5, 1, 6, 1, true).rotateZ(Math.PI / 2), null, blk);
    g.rail = B.build();
  }
  { // assento alto de balcão de bar
    const G = new Geo(); const leather = rgb(0x1a1310), brass = rgb(0x7d6a4c);
    G.add(new THREE.CylinderGeometry(0.175, 0.15, 0.075, 18), new THREE.Matrix4().makeTranslation(0, 0.745, 0), leather);
    G.add(new THREE.CylinderGeometry(0.024, 0.024, 0.7, 5, 1, true), new THREE.Matrix4().makeTranslation(0, 0.36, 0), brass);
    G.add(new THREE.CylinderGeometry(0.17, 0.2, 0.025, 14), new THREE.Matrix4().makeTranslation(0, 0.0125, 0), brass);
    G.add(new THREE.CylinderGeometry(0.135, 0.135, 0.016, 8, 1, true), new THREE.Matrix4().makeTranslation(0, 0.3, 0), brass);
    g.barStool = G.build();
  }
  { // balde de gelo com garrafas
    const G = new Geo(); const silver = rgb(0x9a9da3), green = rgb(0x06140c), gold = rgb(0x9c7a34);
    G.add(new THREE.CylinderGeometry(0.125, 0.09, 0.22, 14, 1, true), new THREE.Matrix4().makeTranslation(0, 0.11, 0), silver);
    G.add(new THREE.CylinderGeometry(0.09, 0.09, 0.012, 14), new THREE.Matrix4().makeTranslation(0, 0.012, 0), silver);
    G.add(new THREE.CylinderGeometry(0.105, 0.105, 0.01, 14), new THREE.Matrix4().makeTranslation(0, 0.18, 0), rgb(0xdfeaf2)); // gelo
    const bottle = (x, z, tilt, rot) => {
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(tilt, rot, 0, 'YXZ'));
      G.add(new THREE.CylinderGeometry(0.036, 0.038, 0.2, 8), new THREE.Matrix4().compose(new THREE.Vector3(x, 0.22, z), q, new THREE.Vector3(1, 1, 1)), green);
      const up = new THREE.Vector3(0, 0.15, 0).applyQuaternion(q);
      G.add(new THREE.CylinderGeometry(0.013, 0.034, 0.1, 8), new THREE.Matrix4().compose(new THREE.Vector3(x + up.x, 0.22 + up.y, z + up.z), q, new THREE.Vector3(1, 1, 1)), green);
      const cap = new THREE.Vector3(0, 0.225, 0).applyQuaternion(q);
      G.add(new THREE.CylinderGeometry(0.015, 0.015, 0.05, 8), new THREE.Matrix4().compose(new THREE.Vector3(x + cap.x, 0.22 + cap.y, z + cap.z), q, new THREE.Vector3(1, 1, 1)), gold);
    };
    bottle(0.03, 0.015, 0.13, 0.4); bottle(-0.035, -0.02, 0.11, 3.4);
    // duas taças ao lado
    for (const [x, z] of [[0.24, 0.1], [-0.22, 0.14], [0.2, -0.16]]) {
      G.add(new THREE.CylinderGeometry(0.036, 0.03, 0.1, 8, 1, true), new THREE.Matrix4().makeTranslation(x, 0.05, z), rgb(0xe8eef4));
    }
    g.bucket = G.build();
  }
  { // garrafa em pé com duas taças (mesas altas)
    const G = new Geo(); const glass = rgb(0x07130c), gold = rgb(0xa8843a);
    G.add(new THREE.CylinderGeometry(0.04, 0.042, 0.19, 10), new THREE.Matrix4().makeTranslation(0, 0.095, 0), glass);
    G.add(new THREE.CylinderGeometry(0.014, 0.04, 0.07, 10), new THREE.Matrix4().makeTranslation(0, 0.225, 0), glass);
    G.add(new THREE.CylinderGeometry(0.016, 0.016, 0.07, 8), new THREE.Matrix4().makeTranslation(0, 0.295, 0), gold);
    for (const [x, z] of [[0.15, 0.06], [0.1, -0.13]]) {
      G.add(new THREE.CylinderGeometry(0.03, 0.006, 0.07, 8, 1, true), new THREE.Matrix4().makeTranslation(x, 0.135, z), rgb(0xdfe6ee));
      G.add(new THREE.CylinderGeometry(0.004, 0.004, 0.1, 5), new THREE.Matrix4().makeTranslation(x, 0.05, z), rgb(0xdfe6ee));
      G.add(new THREE.CylinderGeometry(0.028, 0.028, 0.004, 8), new THREE.Matrix4().makeTranslation(x, 0.002, z), rgb(0xdfe6ee));
    }
    g.bottle = G.build();
  }
  g.lamp = new THREE.CylinderGeometry(0.055, 0.07, 0.19, 12).translate(0, 0.095, 0);
  return g;
}

// Cliente: o Lounge 10 e a suíte (o "camarote" de 20 pessoas no mezanino) têm um sofá só, reto, no fundo — não o U.
const ONE_SOFA = new Set(['L10', 'S1']);

export function buildPlaces(venue, arch, M, U) {
  const { LH, platAt, inside, G: AG } = arch;
  const N = venue.places.length, W = N + 1;
  const cats = venue.categories;
  const led = Object.fromEntries(Object.entries(cats).map(([k, c]) => [k, ledColor(c.color, k === 'lounge10' ? 0.62 : 0.56, 1.15)]));
  // couro dos sofás: verde-garrafa nos lounges do arco do camarote (L2–L9), caramelo no resto (L10 incluído). Na vista
  // de cima o shader troca o tom pela cor da categoria (materials.js), igual para os dois.
  const SOFA_C = LEATHER.clone().multiplyScalar(1.1), SOFA_GREEN = LEATHER_GREEN.clone();
  const sofaTone = (idx) => { const p = venue.places[idx]; return p.level === 'camarote' && p.id !== 'L10' ? SOFA_GREEN : SOFA_C; };
  const geo = geoms();
  const tables = new Tables();
  // reservas folgadas para o maior dos 4 mapas (o Standard 1 tem 930 gomos e 480 pés); se faltar, Inst amplia sozinho
  const I = {
    gomo: new Inst(geo.gomo, M.cushion, 1400, { color: true, reflect: true }),
    tampas: new Inst(geo.tampas, M.cushion, 240, { color: true, reflect: true }), // pontas de cada trecho de sofá
    leg: new Inst(geo.leg, M.stool, 700),
    post: new Inst(geo.post, M.stool, 420), rail: new Inst(geo.rail, M.stool, 420),
    barStool: new Inst(geo.barStool, M.stool, 80), // só nos balcões dos bares (hoje nenhum: pedido do cliente)
    bucket: new Inst(geo.bucket, M.bucket, 80),
    bottle: new Inst(geo.bottle, M.bucket, 100),
    lamp: new Inst(geo.lamp, M.lamp, 160, { color: true, reflect: true }),
  };
  const baseG = new Geo(true), skirtG = new Geo(true);
  const glows = []; // brilhos de vela em billboard: [x, y, z, tamanho, lugar]
  const places = [], byId = new Map();
  const LAMP_C = new THREE.Color(1.0, 0.56, 0.24).multiplyScalar(5.5), CANDLE_C = new THREE.Color(1.0, 0.6, 0.28).multiplyScalar(4.2);

  // Trecho de sofá: gomos de ~GOMO lado a lado (encosto + assento) sobre pés. along = direção do comprimento, back =
  // lado do encosto; D = fundo (o módulo estica no fundo, o encosto junto).
  const sofaSeg = (cx, cz, ax, az, bx, bz, len, D, y0, idx, lamp) => {
    const ry = yawOf(ax, az), C = sofaTone(idx), n = Math.max(2, Math.round(len / GOMO)), w = len / n, sd = (D - 0.02) / SOFA_D;
    const flip = (-az) * (-bx) + ax * (-bz) < 0 ? Math.PI : 0; // a frente do módulo (+z local) tem de olhar para a frente do sofá (−b)
    for (let i = 0; i < n; i++) {
      const t = -len / 2 + w * (i + 0.5);
      I.gomo.add(TRS(cx + ax * t, y0, cz + az * t, w / GOMO, 1, sd, ry + flip), idx, lamp, C);
    }
    I.tampas.add(TRS(cx, y0, cz, len / GOMO, 1, sd, ry + flip), idx, lamp, C);
    // pés quase nos cantos e, nos trechos compridos, um par a cada LEG_STEP (um par no meio até 4,8 m)
    const k = Math.max(1, Math.ceil(len / LEG_STEP)), lt = len / 2 - 0.05, lf = (D - 0.02) / 2 - 0.05;
    for (let j = 0; j <= k; j++) {
      const t = -lt + (2 * lt * j) / k;
      for (const s of [-1, 1]) I.leg.add(TRS(cx + ax * t + bx * lf * s, y0, cz + az * t + bz * lf * s, LEG_W, LEG_H + 0.01, LEG_W, ry), idx, lamp);
    }
  };
  // Separador de fila em volta do lounge (modelo do cliente): pedestais pretos ligados por barra. `path` = pontos da
  // planta; trechos colados em parede/desnível ou que repetem a cerca do vizinho são pulados.
  const fenceSegs = [], fencePosts = [];
  const fence = (path, h, idx, lamp) => {
    const post = (x, z) => { if (fencePosts.some((q) => Math.abs(q[2] - h) < 0.3 && Math.hypot(q[0] - x, q[1] - z) < 0.42)) return; fencePosts.push([x, z, h]); I.post.add(TRS(x, h, z, 1, 1, 1, 0), idx, lamp); };
    for (let i = 0; i + 1 < path.length; i++) {
      const a = path[i], b = path[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz); if (L < 0.5) continue;
      const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2, ux = dx / L, uz = dz / L;
      const open = (q) => inside(q[0], q[1]) && Math.abs(platAt(q[0], q[1]) - h) < 0.1;
      if (![[mx + uz * 0.55, mz - ux * 0.55], [mx - uz * 0.55, mz + ux * 0.55]].every(open)) continue; // parede ou borda de plataforma: já há guarda-corpo
      if (fenceSegs.some((q) => Math.abs(q.h - h) < 0.3 && Math.hypot(q.mx - mx, q.mz - mz) < 0.6 && Math.abs(q.ux * uz - q.uz * ux) < 0.25)) continue;
      fenceSegs.push({ mx, mz, ux, uz, h });
      const n = Math.max(1, Math.round(L / 1.9)), ry = yawOf(ux, uz);
      for (let k = 0; k <= n; k++) post(a[0] + dx * (k / n), a[1] + dz * (k / n));
      I.rail.add(TRS(mx, h + 0.93, mz, L, 0.05, 0.05, ry), idx, lamp);
    }
  };
  // Conjunto em U: f = direção da abertura (frente), S = largura, F = profundidade. Devolve onde senta o "olho".
  // single: um sofá só, reto, no fundo (sem os braços do U), com a mesa alta na frente dele — e duas mesas se for comprido.
  const sofaSet = (cx, cz, f, S, F, y0, idx, single = false) => {
    const s = [-f[1], f[0]], m = 0.13, D = clamp(0.36 * Math.min(S, F), 0.62, 0.84);
    if (S - 2 * m - 2 * D < 1.0) single = true; // estreito demais para o U: os braços se encostariam (sem vão nem mesa)
    const backF = -F / 2 + m + D / 2, armLen = single ? 0 : F - 2 * m - D - 0.18, armF = -F / 2 + m + D + armLen / 2, armS = S / 2 - m - D / 2;
    const innerW = S - 2 * m - 2 * D, innerF0 = -F / 2 + m + D, innerF1 = F / 2 - m;
    // mesa alta de madeira na boca do U, de frente para o sofá do fundo (como nos vídeos); sofá único: logo à frente dele
    const td = 0.7, tw = single ? 1.2 : Math.min(clamp(innerW - 0.6, 0.8, 1.4), armLen > 0.5 ? innerW - 0.15 : 9);
    const tf = single ? Math.max(innerF0 + td / 2, Math.min(innerF0 + 0.75 + td / 2, innerF1 - td / 2)) : Math.max((innerF0 + innerF1) / 2, innerF1 - td / 2 - 0.12);
    const offs = single && S > 4.5 ? [-S / 4, S / 4] : [0];
    const tx = cx + f[0] * tf, tz = cz + f[1] * tf;
    const lamp = [tx, y0 + 1.25, tz, 1.0];
    sofaSeg(cx + f[0] * backF, cz + f[1] * backF, s[0], s[1], -f[0], -f[1], S - 2 * m, D, y0, idx, lamp);
    if (armLen > 0.5) for (const sg of [-1, 1]) sofaSeg(cx + s[0] * armS * sg + f[0] * armF, cz + s[1] * armS * sg + f[1] * armF, f[0], f[1], s[0] * sg, s[1] * sg, armLen, D, y0, idx, lamp);
    const ry = yawOf(s[0], s[1]);
    for (const o of offs) {
      const ox = tx + s[0] * o, oz = tz + s[1] * o, lp = [ox, y0 + 1.25, oz, 1.0];
      tables.add(ox, y0 - BASE_H, oz, tw, td, ry, idx, lp);
      I.bucket.add(TRS(ox + s[0] * tw * 0.22, y0 + TAB_H, oz + s[1] * tw * 0.22, 1, 1, 1, ry + 0.6), idx, lp);
      I.lamp.add(TRS(ox - s[0] * tw * 0.3, y0 + TAB_H, oz - s[1] * tw * 0.3, 1, 1, 1, 0), idx, null, LAMP_C);
      glows.push([ox - s[0] * tw * 0.3, y0 + TAB_H + 0.12, oz - s[1] * tw * 0.3, 0.5, idx]);
    }
    const seats = [[cx + f[0] * (backF + 0.14), cz + f[1] * (backF + 0.14)]];
    if (armLen > 0.9) for (const sg of [-1, 1]) seats.push([cx + s[0] * (armS - 0.14) * sg + f[0] * armF, cz + s[1] * (armS - 0.14) * sg + f[1] * armF]);
    return { seats, table: [tx, tz] };
  };

  // parede do fumódromo no mezanino (arch.js, restrooms: faixa de 0,5 m junto à parede do fundo da saída norte)
  const solids = venue.exits.filter((e) => e.dir[0] === 0 && e.dir[1] === -1 && e.w > 7)
    .map((e) => ({ x0: e.x - e.w / 2, x1: e.x + e.w / 2, z0: e.z - e.d / 2 - 0.2, z1: e.z - e.d / 2 - 0.14 + 0.5, h: LH[e.level] ?? 0 }));
  const blocked = (x, z, h) => !inside(x, z) || Math.abs(platAt(x, z) - h) > 0.25 || solids.some((r) => x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1 && Math.abs(r.h - h) < 0.5);
  // parede (ou borda de plataforma com guarda-corpo) a até `reach` m do ponto: direção (dx,dz), distância e o giro que
  // deixa a mesa paralela a ela; null se não houver
  const wallNear = (x, z, h, reach) => {
    let best = null;
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2, dx = Math.cos(a), dz = Math.sin(a);
      for (let d = 0.3; d <= reach + 1e-6; d += 0.05) if (blocked(x + dx * d, z + dz * d, h)) { if (!best || d < best.d) best = { d, dx, dz }; break; }
    }
    if (best) best.ry = yawOf(best.dx, best.dz);
    return best;
  };
  // mesa solta: alinhada com a mesa vizinha mais próxima do mesmo nível (filas e arcos do mapa); senão, com o prédio
  const mesaAlign = (p) => {
    let q = null, dq = 3.2;
    for (const o of venue.places) {
      if (o === p || o.level !== p.level || (o.kind !== 'mesa4' && o.kind !== 'mesa6')) continue;
      const d = Math.hypot(o.x - p.x, o.z - p.z); if (d < dq) { dq = d; q = o; }
    }
    return q ? yawOf(q.x - p.x, q.z - p.z) : 0;
  };
  // entre os assentos possíveis, o mais recuado em relação ao palco (vista livre por cima da mesa)
  const farthest = (seats, f) => seats.reduce((a, b) => (b[0] * f[0] + b[1] * f[1] < a[0] * f[0] + a[1] * f[1] - 0.05 ? b : a));
  venue.places.forEach((p, idx) => {
    const poly = p.shape === 'circle' ? circlePoly(p.x, p.z, p.r, 30) : dedupe(ccw(p.poly));
    // altura local: a do nível, ou a do patamar da arquibancada do camarote em que o lugar está (x,z não mudam)
    const pc = p.shape === 'poly' ? centroid(poly) : [p.x, p.z], hp = platAt(pc[0], pc[1]);
    const h = hp > 0 && Math.abs(hp - (LH[p.level] ?? 0)) < 1.15 ? hp : (LH[p.level] ?? 0), y0 = h + BASE_H;
    const f = [Math.cos(p.face), Math.sin(p.face)];
    const isLounge = p.kind !== 'mesa4' && p.kind !== 'mesa6';
    const col = led[p.kind] || new THREE.Color(1, 1, 1);
    const [ccx, ccz] = pc;
    const rec = { id: p.id, idx, kind: p.kind, level: p.level, h, poly, cx: p.x, cz: p.z, f, isLounge, color: col, src: p };
    let eye = [p.x, p.z], top = 0.9;

    if (p.kind === 'mesa4') {
      top = 1.12;
      // mesa alta quadrada para ficar em pé (sem cadeiras): encostada na parede/guarda-corpo quando há um perto, senão
      // alinhada com as mesas vizinhas; quem olha fica de pé ao lado, do lado oposto ao palco
      const lamp = [p.x, y0 + 1.45, p.z, 0.75], w = wallNear(p.x, p.z, h, p.r + 0.35);
      const ry = w ? w.ry : mesaAlign(p); let x = p.x, z = p.z;
      if (w) { const sh = clamp(w.d - 0.35 - 0.03, 0, 0.34); x += w.dx * sh; z += w.dz * sh; } // encostada na parede (pode passar da base)
      tables.add(x, h, z, 0.7, 0.7, ry, idx, lamp, !!w || idx % 3 === 0);
      I.lamp.add(TRS(x, y0 + TAB_H, z, 0.5, 0.42, 0.5, 0), idx, null, CANDLE_C); glows.push([x, y0 + TAB_H + 0.06, z, 0.36, idx]);
      I.bottle.add(TRS(x + f[1] * 0.2, y0 + TAB_H, z - f[0] * 0.2, 1, 1, 1, 0.7), idx, lamp);
      eye = [p.x - f[0] * 1.0, p.z - f[1] * 1.0];
    } else if (p.kind === 'mesa6') {
      top = 1.12;
      const u = [Math.cos(p.rot), Math.sin(p.rot)];
      const lamp = [p.x, y0 + 1.45, p.z, 0.85];
      // mesa de 6: a mesma mesa alta, retangular (1,20 × 0,70), no sentido do retângulo do lugar no mapa
      tables.add(p.x, h, p.z, 1.2, 0.7, yawOf(u[0], u[1]), idx, lamp, !!wallNear(p.x, p.z, h, 1.05) || idx % 2 === 0);
      I.lamp.add(TRS(p.x, y0 + TAB_H, p.z, 0.5, 0.42, 0.5, 0), idx, null, CANDLE_C); glows.push([p.x, y0 + TAB_H + 0.06, p.z, 0.36, idx]);
      I.bottle.add(TRS(p.x + u[0] * 0.32, y0 + TAB_H, p.z + u[1] * 0.32, 1, 1, 1, 0.5), idx, lamp);
      const sgn = u[0] * f[0] + u[1] * f[1] > 0 ? -1 : 1; // em pé na cabeceira mais distante do palco
      eye = [p.x + u[0] * sgn * 1.3, p.z + u[1] * sgn * 1.3];
    } else if (p.shape === 'rect') {
      // lado aberto do U: lado comprido mais voltado ao palco (ou qualquer lado, se quase quadrado); bônus se dá para o vão (guarda-corpo)
      const u = [Math.cos(p.rot), Math.sin(p.rot)], v = [-u[1], u[0]];
      const sides = [{ n: u, S: p.d, F: p.w }, { n: [-u[0], -u[1]], S: p.d, F: p.w }, { n: v, S: p.w, F: p.d }, { n: [-v[0], -v[1]], S: p.w, F: p.d }];
      const aspect = Math.max(p.w, p.d) / Math.min(p.w, p.d);
      let best = null;
      for (const sd of sides) {
        if ((aspect > 1.6 || p.kind === 'sofa') && sd.S < sd.F) continue; // sofá (Standard 2 / Show 3): reto no lado comprido
        const qx = p.x + sd.n[0] * (sd.F / 2 + 0.7), qz = p.z + sd.n[1] * (sd.F / 2 + 0.7);
        let score = sd.n[0] * f[0] + sd.n[1] * f[1];
        if (inside(qx, qz) && platAt(qx, qz) < h - 0.1) score += 0.6;
        if (!inside(qx, qz)) score -= 1.5;
        if (!best || score > best.score) best = { ...sd, score };
      }
      // conjuntos grandes: limita o tamanho e encosta no fundo do lugar (sofá único: pode ser mais comprido)
      const one = ONE_SOFA.has(p.id) || p.kind === 'sofa', S = Math.min(best.S, one ? 6.4 : 5.4), F = Math.min(best.F, 3.3), shift = (best.F - F) / 2;
      const r = sofaSet(p.x - best.n[0] * shift, p.z - best.n[1] * shift, best.n, S, F, y0, idx, one);
      eye = farthest(r.seats, f);
      { // separador nos fundos e nas laterais; a frente (lado aberto do U) fica livre
        const nn = best.n, ss = [-nn[1], nn[0]], hs = best.S / 2 - 0.04, hf = best.F / 2 - 0.04;
        const P = (a, b) => [p.x + ss[0] * a * hs + nn[0] * b * hf, p.z + ss[1] * a * hs + nn[1] * b * hf];
        fence([P(-1, 0.55), P(-1, -1), P(1, -1), P(1, 0.55)], h, idx, [r.table[0], y0 + 0.78, r.table[1], 1.0]);
      }
    } else {
      // pegada poligonal (arcos do camarote, suíte): retângulos inscritos orientados para o palco
      const s = [-f[1], f[0]];
      let s0 = Infinity, s1 = -Infinity, f0 = Infinity, f1 = -Infinity;
      for (const q of poly) { const ds = (q[0] - ccx) * s[0] + (q[1] - ccz) * s[1], df = (q[0] - ccx) * f[0] + (q[1] - ccz) * f[1]; s0 = Math.min(s0, ds); s1 = Math.max(s1, ds); f0 = Math.min(f0, df); f1 = Math.max(f1, df); }
      const safe = inset(poly, 0.22);
      const fits = (cx, cz, S, F) => [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, -1], [0, 1]].every(([a, b]) => pointInPoly(cx + s[0] * a * S / 2 + f[0] * b * F / 2, cz + s[1] * a * S / 2 + f[1] * b * F / 2, safe));
      const place = (cx, cz, S, F) => {
        for (let k = 0; k < 14; k++) {
          // procura recuando para o fundo (longe do palco) e depois encolhendo
          for (const back of [0.9, 0.5, 0.15, -0.25]) {
            const px = cx - f[0] * back, pz = cz - f[1] * back;
            if (fits(px, pz, S, F)) return { x: px, z: pz, S, F };
          }
          S *= 0.92; F *= 0.94; if (S < 2.2 || F < 1.9) break;
        }
        return null;
      };
      const sets = [];
      if (p.kind === 'suite') {
        // eixo principal do polígono (PCA) e três conjuntos de sofá ao longo dele, cada um voltado para o lado do palco
        let sxx = 0, sxz = 0, szz = 0;
        for (const v of poly) { const dx = v[0] - ccx, dz = v[1] - ccz; sxx += dx * dx; sxz += dx * dz; szz += dz * dz; }
        const ang = 0.5 * Math.atan2(2 * sxz, sxx - szz), ax = [Math.cos(ang), Math.sin(ang)];
        let pf = [-ax[1], ax[0]]; if (pf[0] * f[0] + pf[1] * f[1] < 0) pf = [-pf[0], -pf[1]];
        let a0 = Infinity, a1 = -Infinity; for (const v of poly) { const t = (v[0] - ccx) * ax[0] + (v[1] - ccz) * ax[1]; a0 = Math.min(a0, t); a1 = Math.max(a1, t); }
        const stepT = Math.min(4.3, (a1 - a0) * 0.3), midT = (a0 + a1) / 2, one = ONE_SOFA.has(p.id);
        for (const t of one ? [midT] : [midT - stepT, midT, midT + stepT]) {
          let q0 = null, q1 = null;
          for (let q = -7; q <= 7; q += 0.1) { if (pointInPoly(ccx + ax[0] * t + pf[0] * q, ccz + ax[1] * t + pf[1] * q, safe)) { if (q0 === null) q0 = q; q1 = q; } }
          if (q0 === null || q1 - q0 < 2.2) continue;
          const fitsAx = (cx, cz, S, F) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].every(([a, b]) => pointInPoly(cx + ax[0] * a * S / 2 + pf[0] * b * F / 2, cz + ax[1] * a * S / 2 + pf[1] * b * F / 2, safe));
          if (one) {
            // sofá único: conjunto raso (sofá + mesa na frente) o mais encostado possível na parede do fundo (curva: recua
            // um pouco para as pontas não passarem da parede), com o sofá comprido (até ~5,3 m)
            const F = Math.min(2.1, q1 - q0 - 0.4);
            let got = null;
            for (const S of [5.6, 5.2, 4.8, 4.4, 4.0]) {
              for (let back = 0; back <= 1.0 && !got; back += 0.05) {
                const mid = q0 + F / 2 + 0.05 + back, cx = ccx + ax[0] * t + pf[0] * mid, cz = ccz + ax[1] * t + pf[1] * mid;
                if (mid + F / 2 <= q1 && fitsAx(cx, cz, S, F)) got = { x: cx, z: cz, S, F, f: pf };
              }
              if (got) break;
            }
            if (got) sets.push(got);
            continue;
          }
          const F = Math.min(2.7, q1 - q0 - 0.4), mid = (q0 + q1) / 2;
          const cx = ccx + ax[0] * t + pf[0] * mid, cz = ccz + ax[1] * t + pf[1] * mid;
          let S = Math.min(3.5, stepT - 0.5);
          for (let k = 0; k < 10; k++) {
            if (fitsAx(cx, cz, S, F)) { sets.push({ x: cx, z: cz, S, F, f: pf }); break; }
            S *= 0.92;
          }
        }
      }
      if (!sets.length) { const r = place(ccx, ccz, Math.min(4.6, (s1 - s0) * 0.72), Math.min(3.2, (f1 - f0) * 0.6)); if (r) sets.push(r); }
      let mainEye = null;
      sets.forEach((st, k) => { const r = sofaSet(st.x, st.z, st.f || f, st.S, st.F, y0, idx, ONE_SOFA.has(p.id)); if (k === Math.floor(sets.length / 2)) mainEye = farthest(r.seats, f); });
      eye = mainEye || [ccx, ccz];
      if (p.kind === 'suite') {
        // suíte fechada por vidro baixo (onde não encosta na parede externa)
        const gp = inset(poly, 0.07);
        for (let i = 0; i < gp.length; i++) {
          const a = gp[i], b = gp[(i + 1) % gp.length], mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2, L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.3) continue;
          const ox = (b[1] - a[1]) / L, oz = -(b[0] - a[0]) / L;
          if (!inside(mx + ox * 0.6, mz + oz * 0.6) || platAt(mx + ox * 0.6, mz + oz * 0.6) < h - 0.1) continue; // parede ou guarda-corpo já existente
          AG.glass.wall(a, b, h + 0.02, h + 1.12, false, [1, 1, 1]);
          const A = new THREE.Vector3(a[0], h + 1.14, a[1]), B = new THREE.Vector3(b[0], h + 1.14, b[1]), d = B.clone().sub(A), len = d.length();
          AG.metal.add(new THREE.BoxGeometry(1, 1, 1), new THREE.Matrix4().compose(A.add(B).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), d.normalize()), new THREE.Vector3(len, 0.04, 0.04)), rgb(0xb08a4a));
        }
      }
    }

    // ---- base luminosa (pegada real): tampo tingido + filete de LED + lateral acesa
    const inner = inset(poly, p.kind === 'suite' ? 0.14 : 0.1), ctint = [col.r * 0.09 + 0.008, col.g * 0.09 + 0.008, col.b * 0.09 + 0.008];
    baseG.ex = [idx, isLounge ? 3 : 0]; baseG.flat(inner, y0, true, ctint); // 3 = tapete (lounges)
    baseG.ex = [idx, 1];
    for (let i = 0; i < poly.length; i++) {
      const j = (i + 1) % poly.length;
      baseG.quad([poly[i][0], y0 + 0.002, poly[i][1]], [inner[i][0], y0 + 0.002, inner[i][1]], [inner[j][0], y0 + 0.002, inner[j][1]], [poly[j][0], y0 + 0.002, poly[j][1]], [0, 0, 0]);
      baseG.wall(poly[i], poly[j], h, y0 + 0.002, false, [0, 0, 0]);
    }
    // ---- halo no piso em volta da base (aditivo, acompanha o estado do lugar)
    const outer = inset(poly, -0.75);
    for (let i = 0; i < poly.length; i++) {
      const j = (i + 1) % poly.length;
      const ok = (q) => inside(q[0], q[1]) && Math.abs(platAt(q[0], q[1]) - h) < 0.05;
      const oi = ok(outer[i]) ? outer[i] : poly[i], oj = ok(outer[j]) ? outer[j] : poly[j];
      const y = h + 0.012;
      const P = (q, t) => { skirtG.ex = [idx, t]; return [q[0], y, q[1]]; };
      // dois triângulos com t por vértice (0 na base, 1 fora)
      skirtG.ex = [idx, 0]; const a = [poly[i][0], y, poly[i][1]], b = [poly[j][0], y, poly[j][1]];
      const c = [oj[0], y, oj[1]], d = [oi[0], y, oi[1]];
      const push = (v, t) => { skirtG.ex = [idx, t]; skirtG._v(v[0], v[1], v[2], 0, 1, 0); };
      push(a, 0); push(b, 0); push(c, 1); push(a, 0); push(c, 1); push(d, 1);
      void P;
    }

    rec.top = h + top; rec.anchor = new THREE.Vector3(p.x, h + top + 0.42, p.z);
    rec.eye = new THREE.Vector3(eye[0], h + (isLounge ? 1.25 : 1.65), eye[1]); // lounge: sentado; mesa: em pé ao lado
    rec.pickPoly = inset(poly, -0.22); rec.pickTop = h + top + 0.12;
    places.push(rec); byId.set(p.id, rec);
  });

  // mesas de outros lugares que tapariam o pé do palco na vista 360° de cada lugar (ver HIDE_NEAR)
  {
    const sx = venue.stage.focus[0], sz = venue.stage.focus[1], H = HIDE_NEAR;
    for (const r of places) {
      const E = r.eye; let dx = sx - E.x, dz = sz - E.z; const L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L;
      const ang = (x, z) => Math.atan2((x - E.x) * dz - (z - E.z) * dx, (x - E.x) * dx + (z - E.z) * dz); // sinal: lado do eixo olho→palco (só o intervalo importa)
      let a0 = 0, a1 = 0; for (const [x, z] of venue.stage.poly) { const a = ang(x, z); a0 = Math.min(a0, a); a1 = Math.max(a1, a); }
      a0 = Math.max(a0 - H.pad, -H.half); a1 = Math.min(a1 + H.pad, H.half);
      r.hideNear = new Set();
      for (const t of tables.pos) {
        // só mesas soltas (mesa4/mesa6): a mesa de um lounge ou da suíte nunca some (sobraria um U de sofás sem mesa)
        if (t.idx === r.idx || places[t.idx].isLounge) continue;
        const vx = t.x - E.x, vz = t.z - E.z, along = vx * dx + vz * dz;
        if (along <= 0.2 || Math.hypot(vx, t.y - E.y, vz) > H.r) continue;
        const a = ang(t.x, t.z), w = Math.atan(t.r * 0.8 / along); // largura angular da mesa (vista de quina)
        if (a + w > a0 && a - w < a1) r.hideNear.add(t.idx);
      }
    }
  }

  // assentos dos balcões dos bares (índice neutro N)
  for (const s of arch.barStools) I.barStool.add(TRS(s.x, s.h, s.z, 1, 1, 1, 0), N, [s.lx, s.h + 2.0, s.lz, 1.1]);

  // ---- textura de estado: linha 0 = [realce, apagado, próprio, mesa escondida na vista do lugar]; linha 1 = cor do LED (linear)
  const data = new Uint8Array(W * 2 * 4);
  places.forEach((r) => { const o = (W + r.idx) * 4; data[o] = Math.round(clamp(r.color.r, 0, 1) * 255); data[o + 1] = Math.round(clamp(r.color.g, 0, 1) * 255); data[o + 2] = Math.round(clamp(r.color.b, 0, 1) * 255); data[o + 3] = 255; });
  { const o = (W + N) * 4; data[o] = 255; data[o + 1] = 150; data[o + 2] = 70; data[o + 3] = 255; }
  const stateTex = new THREE.DataTexture(data, W, 2, THREE.RGBAFormat, THREE.UnsignedByteType);
  stateTex.minFilter = stateTex.magFilter = THREE.NearestFilter; stateTex.needsUpdate = true;
  U.state.value = stateTex; U.stateW.value = W;

  const group = new THREE.Group();
  for (const k in I) group.add(I[k].finish());
  const tab = new THREE.Mesh(tables.build(), M.table); tab.frustumCulled = false; tab.matrixAutoUpdate = false; tab.layers.enable(1); group.add(tab);
  const base = new THREE.Mesh(baseG.build(), M.base); base.frustumCulled = false; base.matrixAutoUpdate = false; base.layers.enable(1); group.add(base);
  const skirtGeo = skirtG.build();
  const skirt = new THREE.Mesh(skirtGeo, new THREE.ShaderMaterial({
    uniforms: { uState: U.state, uStateW: U.stateW, uMapMix: U.mapMix, uDay: U.day },
    vertexShader: `uniform sampler2D uState; uniform float uStateW; attribute vec2 aExtra; varying vec3 vC; varying float vT; varying vec2 vS;
      void main(){ vec4 st = texture2D(uState, vec2((aExtra.x + 0.5) / uStateW, 0.25)); vC = texture2D(uState, vec2((aExtra.x + 0.5) / uStateW, 0.75)).rgb;
        vT = aExtra.y; vS = st.rg; gl_Position = projectionMatrix * modelViewMatrix * vec4(position * (1.0 - step(0.5, st.a)), 1.0); }`, // some com a mesa escondida
    fragmentShader: `varying vec3 vC; varying float vT; varying vec2 vS; uniform float uMapMix; uniform float uDay;
      void main(){ float a = pow(clamp(1.0 - vT, 1e-4, 1.0), 2.6); gl_FragColor = vec4(vC * a * (0.2 + 0.9 * vS.x + 0.16 * uMapMix) * (1.0 - 0.92 * vS.y) * (1.0 - 0.75 * uDay), 1.0); }`,
    blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
  }));
  skirt.frustumCulled = false; skirt.matrixAutoUpdate = false; skirt.renderOrder = 2; group.add(skirt);

  // ---- brilhos de vela: um quad instanciado sempre de frente para a câmera (aditivo, sem custo de luz)
  {
    const n = glows.length, q = new THREE.InstancedBufferGeometry(), A = new Float32Array(n * 4), B = new Float32Array(n);
    glows.forEach((g, i) => { A.set([g[0], g[1], g[2], g[3]], i * 4); B[i] = g[4]; });
    q.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); q.setIndex([0, 1, 2, 0, 2, 3]);
    q.setAttribute('aGlow', new THREE.InstancedBufferAttribute(A, 4)); q.setAttribute('aPlace', new THREE.InstancedBufferAttribute(B, 1)); q.instanceCount = n;
    const gm = new THREE.Mesh(q, new THREE.ShaderMaterial({
      uniforms: { uState: U.state, uStateW: U.stateW, uMapMix: U.mapMix, uTime: U.time },
      vertexShader: `uniform sampler2D uState; uniform float uStateW; uniform float uTime; attribute vec4 aGlow; attribute float aPlace; varying vec2 vQ; varying float vK;
        void main(){ vec4 st = texture2D(uState, vec2((aPlace + 0.5) / uStateW, 0.25));
          float fl = 0.9 + 0.1 * sin(uTime * 5.3 + aPlace * 2.4) * sin(uTime * 3.1 + aPlace);
          vK = (1.0 - 0.9 * st.g) * (1.0 - step(0.5, max(st.b, st.a))) * fl; vQ = position.xy;
          vec4 mv = viewMatrix * vec4(aGlow.xyz, 1.0); mv.xy += position.xy * aGlow.w; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `varying vec2 vQ; varying float vK; uniform float uMapMix;
        void main(){ float r = length(vQ); float a = exp(-r * r * 7.0) * 0.6 + exp(-r * r * 60.0) * 1.6; a *= smoothstep(1.0, 0.7, r);
          gl_FragColor = vec4(vec3(1.0, 0.56, 0.24) * a * vK * (1.0 - 0.55 * uMapMix), 1.0); }`,
      blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
    }));
    gm.frustumCulled = false; gm.matrixAutoUpdate = false; gm.renderOrder = 9; group.add(gm);
  }

  // ---- cortina de luz (hover / selecionado)
  const haloMat = (k, white) => new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(1, 1, 1) }, uK: { value: k }, uTime: U.time, uAmt: { value: 0 }, uMapMix: U.mapMix, uWhite: { value: white } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying vec2 vUv; uniform vec3 uColor; uniform float uK; uniform float uTime; uniform float uAmt; uniform float uMapMix; uniform float uWhite;
      void main(){ float a = pow(clamp(1.0 - vUv.y, 1e-4, 1.0), 2.4); float p = 0.82 + 0.18 * sin(uTime * 2.2 - vUv.y * 7.0);
        vec3 c = mix(uColor, vec3(dot(uColor, vec3(0.4)) + 0.25), uWhite);
        gl_FragColor = vec4(c * a * p * uK * uAmt * (2.6 - 0.5 * uMapMix), 1.0); }`,
    blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, side: THREE.DoubleSide,
  });
  const haloGeoCache = new Map();
  const haloGeo = (r, hgt) => {
    const key = r.id + hgt; if (haloGeoCache.has(key)) return haloGeoCache.get(key);
    const g = new Geo(), pl = inset(r.poly, -0.03), po = inset(r.poly, -(0.34 + hgt * 0.3)), y = r.h + 0.035;
    for (let i = 0; i < pl.length; i++) {
      const j = (i + 1) % pl.length;
      g.wall(pl[i], pl[j], r.h + 0.02, r.h + hgt, false, [1, 1, 1], 0, 1, 0, 1);
      // anel plano no piso: na vista de cima a cortina fica de perfil, quem marca o lugar é este anel
      g.quad([pl[i][0], y, pl[i][1]], [pl[j][0], y, pl[j][1]], [po[j][0], y, po[j][1]], [po[i][0], y, po[i][1]], [1, 1, 1], [[0, 0], [1, 0], [1, 1], [0, 1]]);
    }
    const bg = g.build(); haloGeoCache.set(key, bg); return bg;
  };
  const mkHalo = (k, hgt, white) => { const m = new THREE.Mesh(new THREE.BufferGeometry(), haloMat(k, white)); m.visible = false; m.frustumCulled = false; m.renderOrder = 7; m.userData = { hgt, id: null }; group.add(m); return m; };
  const haloHover = mkHalo(0.9, 0.9, 0.2), haloSel = mkHalo(1.7, 1.5, 0.5);
  const emptyGeo = new THREE.BufferGeometry();

  // ---- estado
  const st = { hover: null, selected: null, filter: null, level: null, own: null };
  const hi = new Float32Array(N), dim = new Float32Array(N);
  let dirty = true;
  const setHalo = (mesh, id) => {
    const r = id ? byId.get(id) : null;
    if (mesh.userData.id === (r ? r.id : null)) return;
    mesh.userData.id = r ? r.id : null; mesh.material.uniforms.uAmt.value = 0;
    if (r) { mesh.geometry = haloGeo(r, mesh.userData.hgt); mesh.material.uniforms.uColor.value.copy(r.color); mesh.visible = true; } else { mesh.geometry = emptyGeo; mesh.visible = false; }
  };
  function update(dt) {
    let changed = dirty; dirty = false;
    const ownRec = st.own ? byId.get(st.own) : null;
    const k = 1 - Math.exp(-dt * 11);
    for (const r of places) {
      const i = r.idx;
      const gh = r.id === st.selected ? 1 : r.id === st.hover ? 0.55 : 0;
      let gd = st.filter && !st.filter.has(r.id) ? 1 : 0;
      if (st.level && r.level !== st.level) gd = Math.max(gd, 0.72);
      if (r.id === st.selected) gd = 0;
      if (Math.abs(hi[i] - gh) > 0.002) { hi[i] += (gh - hi[i]) * k; changed = true; } else hi[i] = gh;
      if (Math.abs(dim[i] - gd) > 0.002) { dim[i] += (gd - dim[i]) * k; changed = true; } else dim[i] = gd;
      const o = i * 4; data[o] = Math.round(hi[i] * 255); data[o + 1] = Math.round(dim[i] * 255); data[o + 2] = r.id === st.own ? 255 : 0;
      data[o + 3] = ownRec && ownRec.hideNear.has(i) ? 255 : 0;
    }
    if (changed) stateTex.needsUpdate = true;
    for (const h of [haloHover, haloSel]) { const u = h.material.uniforms.uAmt; if (h.visible && u.value < 1) u.value = Math.min(1, u.value + dt * 5); }
  }
  let overridden = false;
  const api = {
    group, places, byId, update,
    // estado temporário e neutro (miniaturas): sem realce/filtro; só o foco de nível e o "próprio lugar" pedidos. null restaura.
    override(o) {
      overridden = !!o;
      const own = byId.get(o ? o.own : st.own);
      for (const r of places) {
        const k = r.idx * 4;
        if (o) { data[k] = 0; data[k + 1] = o.level && r.level !== o.level ? Math.round(0.72 * 255) : 0; data[k + 2] = r.id === o.own ? 255 : 0; }
        else { data[k] = Math.round(hi[r.idx] * 255); data[k + 1] = Math.round(dim[r.idx] * 255); data[k + 2] = r.id === st.own ? 255 : 0; }
        data[k + 3] = own && own.hideNear.has(r.idx) ? 255 : 0;
      }
      stateTex.needsUpdate = true;
    },
    setHover(id) { st.hover = byId.has(id) ? id : null; setHalo(haloHover, st.hover && st.hover !== st.selected ? st.hover : null); dirty = true; },
    setSelected(id) { st.selected = byId.has(id) ? id : null; setHalo(haloSel, st.selected); setHalo(haloHover, st.hover && st.hover !== st.selected ? st.hover : null); dirty = true; },
    setFilter(ids) { st.filter = ids && typeof ids.has === 'function' ? ids : (Array.isArray(ids) ? new Set(ids) : null); dirty = true; },
    setLevel(level) { if (st.level !== level) { st.level = level; dirty = true; } },
    setOwn(id) { if (st.own !== id) { st.own = id; dirty = true; } haloSel.material.uniforms.uK.value = id ? 0 : 1.7; haloHover.material.uniforms.uK.value = id ? 0 : 0.9; },
    // id do lugar atingido pelo raio (origem o, direção d) ou null: testa a pegada alargada em 3 alturas
    pick(o, d) {
      let best = null, bt = Infinity;
      for (const r of places) {
        for (const y of [r.pickTop, (r.pickTop + r.h) / 2, r.h + 0.03]) {
          if (Math.abs(d.y) < 1e-5) continue;
          const t = (y - o.y) / d.y; if (t <= 0 || t >= bt) continue;
          if (pointInPoly(o.x + d.x * t, o.z + d.z * t, r.pickPoly)) { bt = t; best = r.id; }
        }
      }
      return best;
    },
    state: st,
  };
  return api;
}
